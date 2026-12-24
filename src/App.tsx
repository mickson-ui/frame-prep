import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CropControls } from './components/CropControls';
import { CropStage } from './components/CropStage';
import { ExportPanel } from './components/ExportPanel';
import { ImageStrip, type StripInfo } from './components/ImageStrip';
import { PreviewStage } from './components/PreviewStage';
import { cropRect, DEFAULT_CROP, exactOutput, exactSourceRect, normalizeCrop, outputSize, REEL_CROP, type CropState, type OutputSize, type Rect } from './lib/crop';
import { ACCEPT_ATTR, decodeFile } from './lib/load';
import { buildExportNames, zipName } from './lib/names';
import { WebPUnsupportedError, downloadBlob, encodeImage, formatBytes, renderForFormat } from './lib/render';
import { CUSTOM_DEFAULT, FORMATS, REEL, presetById } from './lib/presets';
import { loadExportSettings, saveExportSettings } from './lib/exportSettings';
import { aspectTag } from './lib/names';
import { UpscaleDialog, type ConsentRequest } from './components/UpscaleDialog';
import { createZip, zipByteLength } from './lib/zip';
import { planZipNames, type ZipNaming } from './lib/zipNames';
import { PREVIEW_LAYOUTS, type PreviewMode } from './lib/display';
import type { EncodeEntry, ExportSettings, Item, ViewMode } from './types';

let seq = 0;
const uid = () => `img-${Date.now().toString(36)}-${(seq++).toString(36)}`;

interface Job {
  id: string;
  /** Integer crop rect in source pixels (what the editor shows). */
  rect: Rect;
  /** Area actually drawn: equals `rect`, or for Reel Cover the exact-9:16 trim of it. */
  src: Rect;
  out: OutputSize;
  key: string;
  /** Filename tag: the aspect (16x9…) or 'reel'. */
  tag: string;
  /** Enlargement factor when the output is bigger than the crop (Reel Cover only). */
  upscale: number | null;
}

export interface BatchSummary {
  ready: number;
  loading: boolean;
  encoded: number;
  included: number;
  skipped: { id: string; filename: string }[];
  zipBytes: number;
  failed: number;
  totalBytes: number;
  originalBytes: number;
  bigger: string[];
  failures: { name: string; message: string }[];
  needsConsent: number;
  /** Set when "Use a prefix" input is invalid. Blocks the ZIP only. */
  namingError: string | null;
  /** Downloaded archive name in prefix mode (default mode keeps its usual name). */
  archiveName: string | null;
  /** The ZIP's entries in batch order, with the exact names that will be written. */
  zipEntries: { id: string; name: string; source: string; needsConsent: boolean }[];
}

const customCropFor = (item: Item, size: { w: number; h: number }) =>
  normalizeCrop({ ...(item.customCrop ?? DEFAULT_CROP), customRatio: size.w / size.h }, item.width || 1, item.height || 1);

const enlargementAllowed = (item: Item, job: Job) =>
  job.tag === 'custom' ? item.approvedCustomJob === job.key : item.allowUpscale;

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'crop', label: 'Crop' },
  { id: 'phone', label: 'Phone preview' },
  { id: 'desktop', label: 'Desktop preview' },
];

export default function App() {
  const [items, setItems] = useState<Item[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('crop');
  // Preview-only, per mode, kept for the session. Never part of the export key.
  const [displayWidths, setDisplayWidths] = useState<Record<PreviewMode, number>>({
    phone: PREVIEW_LAYOUTS.phone.defaultWidth,
    desktop: PREVIEW_LAYOUTS.desktop.defaultWidth,
  });
  const [settings, setSettings] = useState<ExportSettings>(loadExportSettings);
  useEffect(() => saveExportSettings(settings), [settings]);
  /** Set only when neither the browser nor the bundled encoder can produce WebP. */
  const [encoderError, setEncoderError] = useState<string | null>(null);
  const [encoded, setEncoded] = useState<Record<string, EncodeEntry>>({});
  const [dragging, setDragging] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [skipLarger, setSkipLarger] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  // ZIP naming is per session: never saved. Single downloads always keep their own names.
  const [zipNamingMode, setZipNamingMode] = useState<ZipNaming['mode']>('original');
  const [prefixInput, setPrefixInput] = useState('');
  /** Says which files the last ZIP left out after the enlargement prompt. */
  const [zipNote, setZipNote] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const encodedRef = useRef(encoded);

  const putEncoded = useCallback((id: string, entry: EncodeEntry) => {
    const prev = encodedRef.current[id];
    if (prev?.status === 'ok') URL.revokeObjectURL(prev.url);
    encodedRef.current = { ...encodedRef.current, [id]: entry };
    setEncoded(encodedRef.current);
  }, []);

  // ---------- Adding / removing ----------
  const addFiles = useCallback((files: File[]) => {
    if (!files.length) return;
    const fresh: Item[] = files.map((file) => ({
      id: uid(),
      file,
      name: file.name,
      bytes: file.size,
      url: null,
      status: 'loading',
      width: 0,
      height: 0,
      crop: { ...DEFAULT_CROP },
      reelCrop: { ...REEL_CROP },
      allowUpscale: false,
    }));
    setItems((prev) => [...prev, ...fresh]);
    setActiveId((prev) => prev ?? fresh[0].id);
    // Each file is decoded independently: one bad file never blocks the rest.
    for (const it of fresh) {
      decodeFile(it.file).then(
        ({ bitmap, width, height }) => {
          const url = URL.createObjectURL(it.file);
          setItems((prev) => prev.map((p) => (p.id === it.id ? { ...p, status: 'ready', bitmap, width, height, url } : p)));
        },
        (err: unknown) => {
          const message = err instanceof Error ? err.message : 'Could not read this file.';
          setItems((prev) => prev.map((p) => (p.id === it.id ? { ...p, status: 'error', error: message } : p)));
        },
      );
    }
  }, []);

  const removeItem = useCallback(
    (id: string) => {
      const list = itemsRef.current;
      const idx = list.findIndex((i) => i.id === id);
      const it = list[idx];
      if (!it) return;
      if (it.url) URL.revokeObjectURL(it.url);
      it.bitmap?.close();
      const enc = encodedRef.current[id];
      if (enc?.status === 'ok') URL.revokeObjectURL(enc.url);
      const { [id]: _gone, ...rest } = encodedRef.current;
      encodedRef.current = rest;
      setEncoded(rest);
      const next = list.filter((i) => i.id !== id);
      setItems(next);
      if (activeId === id) setActiveId(next[Math.min(idx, next.length - 1)]?.id ?? null);
    },
    [activeId],
  );

  const reelMode = settings.preset === 'reel';
  const customSize = settings.preset === 'custom' ? settings.customSize ?? CUSTOM_DEFAULT : null;
  const cropFor = (i: Item) => customSize ? customCropFor(i, customSize) : reelMode ? i.reelCrop : i.crop;
  // In Reel Cover mode the editor works on the separate reelCrop, so the regular crop is never touched.
  // Changing a Reel crop withdraws any earlier consent to enlarge it.
  const setCrop = useCallback(
    (id: string, crop: CropState) => {
      setItems((prev) =>
        prev.map((p) => (p.id !== id ? p : reelMode ? { ...p, reelCrop: crop, allowUpscale: false } : customSize ? { ...p, customCrop: crop, approvedCustomJob: undefined } : { ...p, crop })),
      );
    },
    [reelMode, customSize],
  );


  // Drop anywhere in the window.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      addFiles(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [addFiles]);

  // ---------- Derived export jobs ----------
  const jobs: Job[] = useMemo(
    () =>
      items
        .filter((i) => i.status === 'ready')
        .map((i): Job => {
          const tail = `|q${settings.format === 'png' ? '-' : settings.quality.toFixed(2)}|${settings.format}`;
          if (settings.preset === 'custom') {
            const { w, h } = settings.customSize ?? CUSTOM_DEFAULT;
            const rect = cropRect(customCropFor(i, { w, h }), i.width, i.height);
            const out = exactOutput(rect, w, h);
            const key = `custom|${rect.x},${rect.y},${rect.w},${rect.h}|${w}x${h}${tail}`;
            return { id: i.id, rect, src: rect, out, key, tag: 'custom', upscale: out.upscale ?? null };
          }
          if (settings.preset === 'reel') {
            const rect = cropRect(i.reelCrop, i.width, i.height);
            const { w, h } = REEL.exact!;
            const src = exactSourceRect(rect, w, h);
            const out = exactOutput(rect, w, h);
            const key = `reel|${src.x.toFixed(3)},${src.y.toFixed(3)},${src.w.toFixed(3)},${src.h.toFixed(3)}|${w}x${h}${tail}`;
            return { id: i.id, rect, src, out, key, tag: 'reel', upscale: out.upscale ?? null };
          }
          const rect = cropRect(i.crop, i.width, i.height);
          const out = outputSize(rect, settings.maxWidth);
          const key = `${rect.x},${rect.y},${rect.w},${rect.h}|${out.w}x${out.h}${tail}`;
          return { id: i.id, rect, src: rect, out, key, tag: aspectTag(i.crop.aspect), upscale: null };
        }),
    [items, settings],
  );

  const names = useMemo(
    () =>
      buildExportNames(
        items
          .filter((i) => i.status === 'ready')
          .map((i) => {
            const j = jobs.find((x) => x.id === i.id)!;
            return { id: i.id, name: i.name, tag: j.tag, w: j.out.w, h: j.out.h };
          }),
        FORMATS[settings.format].ext,
      ),
    [items, jobs, settings.format],
  );

  const setAllowUpscale = (ids: string[], allow: boolean) => {
    const keys = new Map(jobs.filter((j) => j.tag === 'custom').map((j) => [j.id, j.key]));
    setItems((prev) => prev.map((p) => !ids.includes(p.id) ? p : keys.has(p.id)
      ? { ...p, approvedCustomJob: allow ? keys.get(p.id) : undefined }
      : { ...p, allowUpscale: allow }));
  };

  // ---------- Background encoding (active image first) ----------
  const generation = useRef(0);
  const jobsSignature = jobs.map((j) => `${j.id}:${j.key}`).join(';') + `|${activeId}`;
  useEffect(() => {
    const my = ++generation.current;
    const timer = setTimeout(async () => {
      const ordered = [...jobs].sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId));
      for (const job of ordered) {
        if (generation.current !== my) return;
        if (encodedRef.current[job.id]?.key === job.key) continue;
        const item = itemsRef.current.find((i) => i.id === job.id);
        if (!item?.bitmap) continue;
        try {
          const canvas = renderForFormat(item.bitmap, job.src, job.out.w, job.out.h, settings.format);
          const { blob, encoder } = await encodeImage(canvas, settings.format, settings.quality)
            .finally(() => { canvas.width = canvas.height = 0; });
          // A newer batch may have finished while this encoder was pending.
          if (generation.current !== my) return;
          if (!itemsRef.current.some((i) => i.id === job.id)) continue;
          putEncoded(job.id, { key: job.key, status: 'ok', blob, url: URL.createObjectURL(blob), encoder });
          setEncoderError(null);
        } catch (err) {
          if (generation.current !== my) return;
          if (!itemsRef.current.some((i) => i.id === job.id)) continue;
          if (err instanceof WebPUnsupportedError) setEncoderError(err.message);
          putEncoded(job.id, {
            key: job.key,
            status: 'error',
            message: err instanceof Error ? err.message : 'Encoding failed.',
          });
        }
        await new Promise((r) => setTimeout(r, 0));
      }
    }, 200);
    return () => {
      generation.current++;
      clearTimeout(timer);
    };
    // jobsSignature captures everything relevant in jobs/activeId/settings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsSignature, putEncoded]);

  const entryFor = (job: Job | undefined): EncodeEntry | null => {
    if (!job) return null;
    const e = encoded[job.id];
    return e && e.key === job.key ? e : null;
  };

  // ---------- Active selection ----------
  const active = items.find((i) => i.id === activeId) ?? null;
  const activeJob = jobs.find((j) => j.id === activeId);
  const activeEntry = entryFor(activeJob);

  // The totals, filename preview, consent dialog and downloaded archive all use these same entries and names.
  const { batch, zipItems } = useMemo(() => {
    const batch: BatchSummary = {
      ready: jobs.length, loading: items.some((it) => it.status === 'loading'), encoded: 0,
      included: 0, skipped: [], zipBytes: 0, failed: 0, totalBytes: 0,
      originalBytes: 0, bigger: [], failures: [], needsConsent: 0, namingError: null, archiveName: null, zipEntries: [],
    };
    const byId = new Map(items.map((item) => [item.id, item]));
    const zipItems: { job: Job; item: Item; name: string; blob: Blob }[] = [];
    for (const job of jobs) {
      const item = byId.get(job.id)!;
      const e = encoded[job.id];
      if (!e || e.key !== job.key) continue;
      if (e.status === 'error') {
        batch.failed++;
        batch.failures.push({ name: item.name, message: e.message });
        continue;
      }
      batch.encoded++;
      const name = names.get(job.id)!;
      if (e.blob.size > item.bytes) {
        if (skipLarger) {
          batch.skipped.push({ id: job.id, filename: name });
          continue;
        }
        batch.bigger.push(item.name);
      }
      zipItems.push({ job, item, name, blob: e.blob });
      batch.totalBytes += e.blob.size;
      batch.originalBytes += item.bytes;
      if (job.upscale && !enlargementAllowed(item, job)) batch.needsConsent++;
    }
    batch.included = zipItems.length;
    // Failed and skipped exports are already out, so prefix numbering has no gaps.
    const naming: ZipNaming = zipNamingMode === 'prefix' ? { mode: 'prefix', input: prefixInput } : { mode: 'original' };
    const plan = planZipNames(zipItems.map(({ job, name }) => ({ id: job.id, defaultName: name })), naming, FORMATS[settings.format].ext);
    if (!plan.ok) {
      batch.namingError = plan.error;
      return { batch, zipItems: [] };
    }
    const named = zipItems.map((z) => ({ ...z, name: plan.names.get(z.job.id)! }));
    batch.archiveName = plan.archiveName;
    batch.zipEntries = named.map(({ job, item, name }) => ({
      id: job.id, name, source: item.name, needsConsent: !!job.upscale && !enlargementAllowed(item, job),
    }));
    if (named.length) batch.zipBytes = zipByteLength(named.map(({ name, blob }) => ({ name, bytes: blob.size })));
    return { batch, zipItems: named };
  }, [jobs, encoded, items, names, skipLarger, zipNamingMode, prefixInput, settings.format]);

  const stripInfo: Record<string, StripInfo> = {};
  for (const j of jobs) {
    const e = entryFor(j);
    stripInfo[j.id] = {
      crop: `${j.rect.x},${j.rect.y},${j.rect.w},${j.rect.h}`,
      out: `${j.out.w}×${j.out.h}`,
      size: e?.status === 'ok' ? formatBytes(e.blob.size) : undefined,
      bytes: e?.status === 'ok' ? e.blob.size : undefined,
      encodeError: e?.status === 'error',
      label: j.tag === 'reel' ? 'Reel' : undefined,
      upscale: j.upscale,
    };
  }

  const [consent, setConsent] = useState<ConsentRequest | null>(null);
  const needsConsent = (j: Job) => !!j.upscale && !enlargementAllowed(items.find((i) => i.id === j.id)!, j);

  const saveOne = (job: Job) => {
    const e = entryFor(job);
    if (e?.status === 'ok') downloadBlob(e.blob, names.get(job.id)!);
  };

  const downloadOne = () => {
    if (!activeJob || activeEntry?.status !== 'ok') return;
    if (needsConsent(activeJob)) {
      setConsent({ kind: 'one', images: [{ id: activeJob.id, name: active!.name, rect: activeJob.rect, factor: activeJob.upscale! }] });
      return;
    }
    saveOne(activeJob);
  };

  const buildZip = async (skip: Set<string>) => {
    if (zipBusy) return;
    setZipBusy(true);
    setZipError(null);
    setZipNote(null);
    try {
      // Uses the encoded blobs as they are: renaming never re-encodes.
      const entries = [];
      const left: string[] = [];
      for (const { job, name, blob } of zipItems) {
        if (skip.has(job.id)) {
          left.push(name);
          continue;
        }
        entries.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      if (!entries.length) throw new Error('Nothing to export yet.');
      // createZip also rejects unsafe or case-colliding entry names before writing anything.
      downloadBlob(createZip(entries), batch.archiveName ?? zipName(entries.length, presetById(settings.preset).label));
      if (left.length) {
        setZipNote(
          `This ZIP left out ${left.length === 1 ? '1 file' : `${left.length} files`} that would need enlarging: ${left.join(', ')}.` +
            (zipNamingMode === 'prefix' ? ' The other files kept the names shown in the preview.' : ''),
        );
      }
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'Could not build the ZIP.');
    } finally {
      setZipBusy(false);
    }
  };

  const downloadZip = () => {
    if (zipBusy || batch.loading || batch.namingError || batch.encoded + batch.failed !== batch.ready || !zipItems.length) return;
    const pending = zipItems.filter(({ job, item }) => job.upscale && !enlargementAllowed(item, job));
    if (pending.length) {
      const kept = zipItems.filter((z) => !pending.includes(z));
      setConsent({
        kind: 'zip',
        images: pending.map(({ job, item, name }) => ({ id: job.id, name: item.name, rect: job.rect, factor: job.upscale!, zipName: name })),
        others: kept.length,
        prefixed: zipNamingMode === 'prefix',
        skipBytes: kept.length ? zipByteLength(kept.map(({ name, blob }) => ({ name, bytes: blob.size }))) : 0,
      });
      return;
    }
    void buildZip(new Set());
  };

  const resolveConsent = (choice: 'enlarge' | 'skip' | 'choose' | 'cancel') => {
    const req = consent;
    setConsent(null);
    if (!req) return;
    // Return focus to the button that opened the prompt (except "Choose another image", which moves to the list).
    if (choice !== 'choose') {
      const opener = req.kind === 'one' ? 'download-one' : 'download-zip';
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid=${opener}]`)?.focus());
    }
    const ids = req.images.map((i) => i.id);
    if (choice === 'enlarge') {
      setAllowUpscale(ids, true);
      if (req.kind === 'one') saveOne(jobs.find((j) => j.id === ids[0])!);
      else void buildZip(new Set());
    } else if (choice === 'skip' && req.kind === 'zip') {
      void buildZip(new Set(ids));
    } else if (choice === 'choose') {
      // Pick a different image: go to the first one that needs no enlarging, else just the list.
      const alt = jobs.find((j) => !j.upscale && j.id !== ids[0]);
      if (alt) setActiveId(alt.id);
      requestAnimationFrame(() =>
        (document.querySelector<HTMLElement>('.strip-item.is-active .strip-select') ?? document.querySelector<HTMLElement>('.strip-select'))?.focus(),
      );
    }
  };

  // ---------- Render ----------
  const openPicker = () => fileInput.current?.click();

  let stageBody: React.ReactNode;
  if (!active) {
    stageBody = (
      <div className="dropzone">
        <div className="dropzone-inner">
          <p className="dropzone-title">Drop images here</p>
          <p className="muted">Screenshots, photos or covers · PNG, JPG or WebP · several at once is fine</p>
          <button type="button" className="btn btn-primary" onClick={openPicker}>
            Choose files
          </button>
        </div>
      </div>
    );
  } else if (active.status === 'loading') {
    stageBody = <div className="stage-msg muted">Reading {active.name}…</div>;
  } else if (active.status === 'error') {
    stageBody = (
      <div className="stage-msg">
        <p className="error-text">
          <strong>{active.name}</strong> couldn't be opened.
        </p>
        <p className="muted">{active.error}</p>
        <p className="muted small">Other images in the batch are unaffected.</p>
      </div>
    );
  } else if (view === 'crop') {
    stageBody = (
      <CropStage
        item={{ ...active, crop: cropFor(active) } as Item & { bitmap: ImageBitmap }}
        onChange={(c) => setCrop(active.id, c)}
      />
    );
  } else {
    stageBody = (
      <PreviewStage
        mode={view}
        bitmap={active.bitmap!}
        rect={activeJob!.src}
        out={activeJob!.out}
        encodedUrl={activeEntry?.status === 'ok' ? activeEntry.url : null}
        displayWidth={displayWidths[view]}
        onDisplayWidth={(w) => setDisplayWidths((prev) => ({ ...prev, [view]: w }))}
        format={settings.format}
      />
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <h1 className="brand">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}frameprep-logo.svg`} alt="Frame Prep" width={28} height={28} />
        </h1>
        <span className="topbar-note muted small">Local only · nothing is uploaded</span>
        <a className="maker small" href="https://bymiksik.com" target="_blank" rel="noopener noreferrer">by miksík</a>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          hidden
          data-testid="file-input"
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
      </header>

      <ImageStrip
        items={items}
        activeId={activeId}
        info={stripInfo}
        onSelect={setActiveId}
        onRemove={removeItem}
        onAdd={openPicker}
      />

      <main className="stage" aria-label="Canvas">
        <div className="stage-toolbar">
          <div className="segmented segmented-tabs" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                className={view === v.id ? 'is-on' : ''}
                aria-pressed={view === v.id}
                onClick={() => setView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
          {active && <span className="stage-file small muted" title={active.name}>{active.name}</span>}
        </div>
        <div className="stage-body">{stageBody}</div>
      </main>

      <div className="side">
        <CropControls
          item={active ? { ...active, crop: cropFor(active) } : null}
          reel={reelMode}
          custom={customSize ?? undefined}
          onChange={(c) => active && setCrop(active.id, c)}
        />
        <ExportPanel
          settings={settings}
          onSettings={setSettings}
          encoderError={settings.format === 'webp' ? encoderError : null}
          active={
            active && activeJob
              ? {
                  name: active.name,
                  filename: names.get(active.id) ?? '',
                  out: activeJob.out,
                  entry: activeEntry,
                  original: { w: active.width, h: active.height, bytes: active.bytes },
                  crop: activeJob.rect,
                  upscale: activeJob.upscale,
                  allowUpscale: enlargementAllowed(active, activeJob),
                }
              : null
          }
          onAllowUpscale={(allow) => active && setAllowUpscale([active.id], allow)}
          batch={batch}
          skipLarger={skipLarger}
          onSkipLarger={setSkipLarger}
          zipNamingMode={zipNamingMode}
          onZipNamingMode={setZipNamingMode}
          prefixInput={prefixInput}
          onPrefixInput={setPrefixInput}
          zipNote={zipNote}
          busy={zipBusy}
          zipError={zipError}
          onDownloadOne={downloadOne}
          onDownloadZip={downloadZip}
        />
      </div>

      {consent && <UpscaleDialog request={consent} target={customSize ?? REEL.exact!} custom={!!customSize} onResolve={resolveConsent} />}

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div>Drop to add images</div>
        </div>
      )}
    </div>
  );
}
