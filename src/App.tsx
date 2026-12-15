import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CropControls } from './components/CropControls';
import { CropStage } from './components/CropStage';
import { ExportPanel } from './components/ExportPanel';
import { ImageStrip, type StripInfo } from './components/ImageStrip';
import { PreviewStage } from './components/PreviewStage';
import { cropRect, DEFAULT_CROP, outputSize, type CropState, type OutputSize, type Rect } from './lib/crop';
import { ACCEPT_ATTR, decodeFile } from './lib/load';
import { buildExportNames, zipName } from './lib/names';
import { WebPUnsupportedError, downloadBlob, encodeImage, formatBytes, renderForFormat } from './lib/render';
import { DEFAULT_PRESET, FORMATS, applyPreset, presetById } from './lib/presets';
import { createZip } from './lib/zip';
import { PREVIEW_LAYOUTS, type PreviewMode } from './lib/display';
import type { EncodeEntry, ExportSettings, Item, ViewMode } from './types';

let seq = 0;
const uid = () => `img-${Date.now().toString(36)}-${(seq++).toString(36)}`;

interface Job {
  id: string;
  rect: Rect;
  out: OutputSize;
  key: string;
}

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
  const [settings, setSettings] = useState<ExportSettings>(() => applyPreset(DEFAULT_PRESET));
  /** Set only when neither the browser nor the bundled encoder can produce WebP. */
  const [encoderError, setEncoderError] = useState<string | null>(null);
  const [encoded, setEncoded] = useState<Record<string, EncodeEntry>>({});
  const [dragging, setDragging] = useState(false);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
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

  const setCrop = useCallback((id: string, crop: CropState) => {
    setItems((prev) => prev.map((p) => (p.id === id ? { ...p, crop } : p)));
  }, []);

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
        .map((i) => {
          const rect = cropRect(i.crop, i.width, i.height);
          const out = outputSize(rect, settings.maxWidth);
          const key = `${rect.x},${rect.y},${rect.w},${rect.h}|${out.w}x${out.h}|q${settings.quality.toFixed(2)}|${settings.format}`;
          return { id: i.id, rect, out, key };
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
            return { id: i.id, name: i.name, aspect: i.crop.aspect, w: j.out.w, h: j.out.h };
          }),
        FORMATS[settings.format].ext,
      ),
    [items, jobs, settings.format],
  );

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
          const canvas = renderForFormat(item.bitmap, job.rect, job.out.w, job.out.h, settings.format);
          const { blob, encoder } = await encodeImage(canvas, settings.format, settings.quality);
          canvas.width = canvas.height = 0;
          if (!itemsRef.current.some((i) => i.id === job.id)) continue;
          putEncoded(job.id, { key: job.key, status: 'ok', blob, url: URL.createObjectURL(blob), encoder });
          setEncoderError(null);
        } catch (err) {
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
    return () => clearTimeout(timer);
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

  const batch = useMemo(() => {
    let enc = 0;
    let failed = 0;
    let total = 0;
    for (const j of jobs) {
      const e = encoded[j.id];
      if (!e || e.key !== j.key) continue;
      if (e.status === 'ok') {
        enc++;
        total += e.blob.size;
      } else failed++;
    }
    return { ready: jobs.length, encoded: enc, failed, totalBytes: total };
  }, [jobs, encoded]);

  const stripInfo: Record<string, StripInfo> = {};
  for (const j of jobs) {
    const e = entryFor(j);
    stripInfo[j.id] = {
      crop: `${j.rect.x},${j.rect.y},${j.rect.w},${j.rect.h}`,
      out: `${j.out.w}×${j.out.h}`,
      size: e?.status === 'ok' ? formatBytes(e.blob.size) : undefined,
      encodeError: e?.status === 'error',
    };
  }

  const downloadOne = () => {
    if (!activeJob || activeEntry?.status !== 'ok') return;
    downloadBlob(activeEntry.blob, names.get(activeJob.id)!);
  };

  const downloadZip = async () => {
    setZipBusy(true);
    setZipError(null);
    try {
      const entries = [];
      for (const j of jobs) {
        const e = entryFor(j);
        if (e?.status !== 'ok') continue;
        entries.push({ name: names.get(j.id)!, data: new Uint8Array(await e.blob.arrayBuffer()) });
      }
      if (!entries.length) throw new Error('Nothing to export yet.');
      downloadBlob(createZip(entries), zipName(entries.length, presetById(settings.preset).label));
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'Could not build the ZIP.');
    } finally {
      setZipBusy(false);
    }
  };

  // ---------- Render ----------
  const openPicker = () => fileInput.current?.click();

  let stageBody: React.ReactNode;
  if (!active) {
    stageBody = (
      <div className="dropzone">
        <div className="dropzone-inner">
          <p className="dropzone-title">Drop Figma screenshots here</p>
          <p className="muted">PNG, JPG or WebP · several at once is fine</p>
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
      <CropStage item={active as Item & { bitmap: ImageBitmap }} onChange={(c) => setCrop(active.id, c)} />
    );
  } else {
    stageBody = (
      <PreviewStage
        mode={view}
        bitmap={active.bitmap!}
        rect={activeJob!.rect}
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
        <h1 className="brand">Frame Prep</h1>
        <span className="topbar-note muted small">Local only · nothing is uploaded</span>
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
        <CropControls item={active} onChange={(c) => active && setCrop(active.id, c)} />
        <ExportPanel
          settings={settings}
          onSettings={setSettings}
          encoderError={encoderError}
          active={
            active && activeJob
              ? { name: active.name, filename: names.get(active.id) ?? '', out: activeJob.out, entry: activeEntry }
              : null
          }
          batch={batch}
          busy={zipBusy}
          zipError={zipError}
          onDownloadOne={downloadOne}
          onDownloadZip={downloadZip}
        />
      </div>

      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div>Drop to add images</div>
        </div>
      )}
    </div>
  );
}
