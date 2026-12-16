import { useState } from 'react';
import type { OutputSize, Rect } from '../lib/crop';
import { formatBytes, sizeChange } from '../lib/render';
import type { BatchSummary } from '../App';
import { MAX_EXPORT_WIDTH, MIN_EXPORT_WIDTH, parseExactSize, parseExportWidth } from '../lib/exportSettings';
import { CUSTOM_DEFAULT, FORMATS, PRESETS, applyPreset, isEdited, presetById } from '../lib/presets';
import type { EncodeEntry, ExportSettings } from '../types';
import { PREFIX_MAX_LENGTH, type ZipNaming } from '../lib/zipNames';

const WIDTH_CHOICES = [
  { label: 'Small', width: 800 },
  { label: 'Medium', width: 1200 },
  { label: 'Large', width: 1600 },
  { label: 'Extra large', width: 1920 },
];

interface Props {
  settings: ExportSettings;
  onSettings: (s: ExportSettings) => void;
  /** Neither the browser nor the bundled encoder could produce WebP. */
  encoderError: string | null;
  active: {
    name: string;
    filename: string;
    out: OutputSize;
    entry: EncodeEntry | null;
    original: { w: number; h: number; bytes: number };
    crop: Rect;
    upscale: number | null;
    allowUpscale: boolean;
  } | null;
  onAllowUpscale: (allow: boolean) => void;
  batch: BatchSummary;
  skipLarger: boolean;
  onSkipLarger: (skip: boolean) => void;
  zipNamingMode: ZipNaming['mode'];
  onZipNamingMode: (mode: ZipNaming['mode']) => void;
  prefixInput: string;
  onPrefixInput: (value: string) => void;
  zipNote: string | null;
  busy: boolean;
  zipError: string | null;
  onDownloadOne: () => void;
  onDownloadZip: () => void;
}

export function ExportPanel(p: Props) {
  const { settings, onSettings, active, batch } = p;
  const [sizeDraft, setSizeDraft] = useState<{ w: string; h: string } | null>(null);
  const [widthDraft, setWidthDraft] = useState<string | null>(null);
  const [editingCustom, setEditingCustom] = useState<boolean | null>(null);
  const savedIsCustom = !WIDTH_CHOICES.some(({ width }) => width === settings.maxWidth);
  const showCustom = editingCustom ?? savedIsCustom;
  const draftWidth = widthDraft === null ? null : parseExportWidth(widthDraft);
  const invalidWidth = widthDraft !== null && draftWidth === null;
  const commitWidth = () => {
    if (draftWidth === null) return;
    if (draftWidth !== settings.maxWidth) onSettings({ ...settings, maxWidth: draftWidth });
    setWidthDraft(null);
  };
  const selectPreset = (id: ExportSettings['preset']) => {
    setSizeDraft(null);
    setWidthDraft(null);
    setEditingCustom(false);
    onSettings(applyPreset(id));
  };
  const entry = active?.entry ?? null;
  const activeReady = !!entry && entry.status === 'ok';
  const settled = !batch.loading && batch.encoded + batch.failed === batch.ready;
  const canZip = settled && batch.included > 0 && !batch.namingError;
  const prefixMode = p.zipNamingMode === 'prefix';
  const fmt = FORMATS[settings.format];
  const preset = presetById(settings.preset);
  const edited = isEdited(settings);
  const exact = preset.exact;
  const custom = settings.preset === 'custom';
  const size = settings.customSize ?? CUSTOM_DEFAULT;
  const sizeInputs = sizeDraft ?? { w: String(size.w), h: String(size.h) };
  const draftSize = parseExactSize(sizeInputs.w, sizeInputs.h);
  const invalidSize = sizeDraft !== null && !draftSize;
  const change = active && activeReady ? sizeChange(active.original.bytes, entry.blob.size) : null;
  const saved = batch.originalBytes - batch.totalBytes;

  return (
    <section className="panel-section export" aria-labelledby="export-title">
      <h2 className="section-title" id="export-title">
        Export
      </h2>

      <div className="presets" role="group" aria-label="Export preset" data-testid="presets">
        {PRESETS.map((pr) => (
          <button
            key={pr.id}
            type="button"
            className={`preset${settings.preset === pr.id ? ' is-on' : ''}`}
            aria-pressed={settings.preset === pr.id}
            onClick={() => selectPreset(pr.id)}
            data-testid={`preset-${pr.id}`}
          >
            <span className="preset-name">{pr.label}</span>
            <span className="preset-spec">{pr.summary}</span>
          </button>
        ))}
      </div>
      <p className="small muted preset-note" data-testid="preset-note">
        {edited ? (
          <>
            {preset.label} preset, adjusted below.{' '}
            <button type="button" className="link-btn" onClick={() => selectPreset(preset.id)}>
              Reset to {preset.label}
            </button>
          </>
        ) : (
          <>
            {custom ? 'Custom size uses a separate crop for each image.' : exact
              ? 'Reel Cover uses its own 9:16 crop for each image. Your other crops are kept.'
              : 'Presets change format, size and quality only. Your crops stay as they are.'}
          </>
        )}
      </p>

      {p.encoderError && (
        <div className="alert" role="alert" data-testid="webp-unsupported">
          {p.encoderError} Frame Prep won't save a different format under a .webp name. Reload the page to try
          again.
        </div>
      )}

      {exact ? (
        <>
          <div className="field">
            <span className="label">Size</span>
            <p className="mono locked-size" data-testid="locked-size">
              {exact.w.toLocaleString('en-US')} × {exact.h.toLocaleString('en-US')} px <span className="muted">· locked</span>
            </p>
          </div>
        </>
      ) : custom ? (
        <form className="field" onSubmit={(e) => {
          e.preventDefault();
          if (!draftSize) return;
          onSettings({ ...settings, customSize: draftSize });
          setSizeDraft(null);
        }}>
          <div className="field-row">
            {(['w', 'h'] as const).map((dimension) => (
              <div className="field" key={dimension}>
                <label className="label" htmlFor={`exact-${dimension}`}>{dimension === 'w' ? 'Width (px)' : 'Height (px)'}</label>
                <input
                  id={`exact-${dimension}`}
                  className="input mono exact-input"
                  inputMode="numeric"
                  value={sizeInputs[dimension]}
                  aria-invalid={invalidSize || undefined}
                  aria-describedby="exact-help"
                  onChange={(e) => setSizeDraft({ ...sizeInputs, [dimension]: e.currentTarget.value })}
                />
              </div>
            ))}
          </div>
          <p className={`small ${invalidSize ? 'error-text' : 'muted'}`} id="exact-help" role="status">
            {invalidSize ? 'Use whole numbers from 16 to 8,000 px, with at most 16 million pixels total.' : 'The crop fills these dimensions without stretching.'}
            {' '}Applied: {size.w.toLocaleString('en-US')} × {size.h.toLocaleString('en-US')} px.
          </p>
          <button type="submit" className="btn btn-block" disabled={!draftSize || sizeDraft === null}>
            Apply size
          </button>
          {sizeDraft !== null && <button type="button" className="link-btn" onClick={() => setSizeDraft(null)}>Discard size edits</button>}
        </form>
      ) : (
        <div className="field">
          <span className="label" id="width-choices-label">Image width</span>
          <div className="width-choices" role="group" aria-labelledby="width-choices-label">
            {WIDTH_CHOICES.map(({ label, width }) => {
              const selected = !showCustom && width === settings.maxWidth;
              return (
                <button
                  key={width}
                  type="button"
                  className={`preset width-choice${selected ? ' is-on' : ''}`}
                  aria-pressed={selected}
                  data-testid={`width-${width}`}
                  onClick={() => {
                    setWidthDraft(null);
                    setEditingCustom(false);
                    if (width !== settings.maxWidth) onSettings({ ...settings, maxWidth: width });
                  }}
                >
                  <span className="preset-name">{label}</span>
                  <span className="preset-spec">{width.toLocaleString('en-US')} px</span>
                </button>
              );
            })}
          </div>
          <p className="small muted width-note">Smaller images aren’t enlarged.</p>
          <button
            type="button"
            className={`preset width-custom${showCustom || savedIsCustom ? ' is-on' : ''}`}
            aria-expanded={showCustom}
            aria-controls="custom-width-panel"
            onClick={() => {
              if (showCustom) setWidthDraft(null);
              setEditingCustom(!showCustom);
            }}
            data-testid="width-custom"
          >
            Custom width{savedIsCustom ? ` · ${settings.maxWidth.toLocaleString('en-US')} px` : ''}
          </button>
          <div id="custom-width-panel" hidden={!showCustom}>
            <label className="label" htmlFor="max-width">Max width (px)</label>
            <div className="maxw-row">
              <input
                id="max-width"
                className="input mono"
                type="number"
                inputMode="numeric"
                min={MIN_EXPORT_WIDTH}
                max={MAX_EXPORT_WIDTH}
                step={1}
                value={widthDraft ?? settings.maxWidth}
                aria-invalid={invalidWidth || undefined}
                aria-describedby={invalidWidth ? 'width-error' : 'width-help'}
                onChange={(e) => setWidthDraft(e.currentTarget.value)}
                onBlur={commitWidth}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitWidth();
                  } else if (e.key === 'Escape' && widthDraft !== null) {
                    e.preventDefault();
                    setWidthDraft(null);
                  }
                }}
              />
            </div>
            {invalidWidth ? (
              <p className="small error-text" id="width-error" role="status">
                Enter a whole number from 16 to 8,000 px. Exports still use {settings.maxWidth.toLocaleString('en-US')} px.
              </p>
            ) : (
              <p className="small muted" id="width-help">Press Enter or leave the field to apply.</p>
            )}
          </div>
        </div>
      )}

      <div className="field">
        <span className="label" id="format-label">
          Format
        </span>
        <div className="segmented" role="group" aria-labelledby="format-label">
          {(preset.formats ?? [preset.format]).map((f) => (
            <button
              key={f}
              type="button"
              className={settings.format === f ? 'is-on' : ''}
              aria-pressed={settings.format === f}
              onClick={() => onSettings({ ...settings, format: f })}
              data-testid={`format-${f}`}
            >
              {FORMATS[f].label}
            </button>
          ))}
        </div>
      </div>
      {settings.format === 'png' ? (
        <p className="small muted" data-testid="png-note">PNG keeps transparency and uses lossless compression. Files can be larger.</p>
      ) : (
      <div className="field">
        <label className="label" htmlFor="quality">
          Quality <span className="mono muted">{Math.round(settings.quality * 100)}</span>
        </label>
        <input
          id="quality"
          type="range"
          min={30}
          max={100}
          step={1}
          value={Math.round(settings.quality * 100)}
          onChange={(e) => onSettings({ ...settings, quality: Number(e.target.value) / 100 })}
        />
      </div>
      )}

      <div className="result" aria-live="polite" data-testid="active-result">
        {active ? (
          <>
            <dl className="result-table">
              <dt>Original</dt>
              <dd className="mono" data-testid="orig-dims">
                {active.original.w} × {active.original.h}
              </dd>
              <dd className="mono" data-testid="orig-size">
                {formatBytes(active.original.bytes)}
              </dd>
              <dt>Export</dt>
              <dd className="mono result-dims" data-testid="out-dims">
                {active.out.w} × {active.out.h}
              </dd>
              <dd className="mono result-size" data-testid="out-size" data-bytes={activeReady ? entry.blob.size : ''}>
                {entry == null ? 'Encoding…' : entry.status === 'ok' ? formatBytes(entry.blob.size) : '—'}
              </dd>
            </dl>
            {change && (
              <p className={`small ${change.bigger ? 'warn-text' : 'muted'}`} data-testid="out-change" data-bigger={change.bigger}>
                {change.bigger ? `This file is ${change.text} than the original.` : `${change.text[0].toUpperCase()}${change.text.slice(1)} than the original.`}
              </p>
            )}
            <p className="small muted mono result-name" data-testid="out-name">
              {active.filename}
            </p>
            {activeReady && (
              <p className="small muted" data-testid="out-encoder" data-encoder={entry.encoder}>
                {entry.encoder === 'native' ? `Encoded by this browser's ${fmt.label} encoder` : `Encoded by the built-in ${fmt.label} encoder`}
              </p>
            )}
            {active.out.limitedBy === 'source' && (
              <p className="small muted" data-testid="native-width-note">
                {active.crop.w === settings.maxWidth
                  ? 'Already at the target width.'
                  : 'Crop is narrower than max width, exported at its native size.'}
              </p>
            )}
            {active.upscale && (
              <div className="upscale-box" data-testid="upscale-warning">
                <p className="small warn-text">
                  Crop is {Math.round(active.crop.w)} × {Math.round(active.crop.h)} px, so it will be enlarged {active.upscale.toFixed(2)}× to{' '}
                  {active.out.w.toLocaleString('en-US')} × {active.out.h.toLocaleString('en-US')} and may look soft.
                </p>
                <label className="check small">
                  <input
                    type="checkbox"
                    checked={active.allowUpscale}
                    onChange={(e) => p.onAllowUpscale(e.target.checked)}
                    data-testid="allow-upscale"
                  />
                  Allow enlarging this image
                </label>
              </div>
            )}
            {entry?.status === 'error' && (
              <p className="small error-text" role="alert" data-testid="encode-error">
                {entry.message}
              </p>
            )}
          </>
        ) : (
          <p className="small muted">Select an image to see its export.</p>
        )}
      </div>

      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={!activeReady || (custom && sizeDraft !== null)}
        onClick={p.onDownloadOne}
        data-testid="download-one"
      >
        Download {fmt.label}
      </button>
      <label className="check small zip-option">
        <input
          type="checkbox"
          checked={p.skipLarger}
          disabled={p.busy}
          onChange={(e) => p.onSkipLarger(e.target.checked)}
          aria-describedby="zip-option-hint"
          data-testid="skip-larger"
        />
        Skip larger exports in ZIP
      </label>
      <p className="muted small" id="zip-option-hint">
        Leaves out exports bigger than their originals. Single downloads aren’t affected.
      </p>
      <fieldset className="zip-naming" disabled={p.busy} data-testid="zip-naming">
        <legend className="label">Filenames in ZIP</legend>
        <div className="segmented" role="radiogroup" aria-label="Filenames in ZIP">
          {([['original', 'Keep original names'], ['prefix', 'Use a prefix']] as const).map(([mode, label]) => (
            <label key={mode} className={p.zipNamingMode === mode ? 'is-on' : ''}>
              <input
                type="radio"
                name="zip-naming"
                value={mode}
                checked={p.zipNamingMode === mode}
                onChange={() => p.onZipNamingMode(mode)}
                data-testid={`zip-naming-${mode}`}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
        {prefixMode && (
          <div className="field zip-prefix-field">
            <label className="label" htmlFor="zip-prefix">Prefix</label>
            <input
              id="zip-prefix"
              className="input mono zip-prefix-input"
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={p.prefixInput}
              aria-invalid={batch.namingError ? true : undefined}
              aria-describedby="zip-prefix-msg"
              onChange={(e) => p.onPrefixInput(e.currentTarget.value)}
              data-testid="zip-prefix"
            />
            <p
              id="zip-prefix-msg"
              className={`small ${batch.namingError ? 'error-text' : 'muted'}`}
              aria-live="polite"
              data-testid="zip-prefix-msg"
            >
              {batch.namingError
                ? `${batch.namingError} The ZIP can’t be downloaded until this is fixed. Single downloads still work.`
                : `Files are numbered in ZIP order, like ${(p.prefixInput.trim() || 'name').replace(/ +/g, '-')}-01.${fmt.ext}. Letters A–Z, numbers, spaces, hyphens and underscores, up to ${PREFIX_MAX_LENGTH} characters. Single downloads keep their own names.`}
            </p>
            {!batch.namingError && (
              <div className="zip-preview" data-testid="zip-preview">
                <p className="small" data-testid="zip-archive-name">ZIP name: <strong>{batch.archiveName}</strong></p>
                {!settled ? (
                  <p className="small muted">Names appear when encoding finishes.</p>
                ) : batch.zipEntries.length ? (
                  <ol className="zip-preview-list" tabIndex={0} aria-label="ZIP filenames, in order">
                    {batch.zipEntries.map((e) => (
                      <li key={e.id} data-testid="zip-preview-item" data-name={e.name}>
                        <span className="mono">{e.name}</span>
                        <span className="muted"> from {e.source}{e.needsConsent ? ' · needs your OK to enlarge' : ''}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="small muted">No files will be in the ZIP.</p>
                )}
              </div>
            )}
          </div>
        )}
      </fieldset>
      <button
        type="button"
        className="btn btn-block"
        // Not disabled while busy, so focus can return here after the prompt; clicks are ignored meanwhile.
        disabled={!canZip || (custom && sizeDraft !== null)}
        aria-disabled={p.busy || undefined}
        onClick={p.onDownloadZip}
        data-testid="download-zip"
        data-zip-bytes={canZip ? batch.zipBytes : undefined}
      >
        {batch.loading
          ? 'Reading images…'
          : batch.namingError
            ? 'Fix the prefix to download ZIP'
            : !settled
            ? `Encoding ${batch.encoded + batch.failed} of ${batch.ready}…`
            : canZip
              ? `${batch.skipped.length ? 'Download ZIP' : 'Download all as ZIP'} · ${batch.included} file${batch.included === 1 ? '' : 's'} · ${formatBytes(batch.zipBytes)}`
              : batch.skipped.length
                ? 'No files to include in ZIP'
                : 'Download all as ZIP'}
      </button>
      {batch.encoded > 0 && (
        <div className="batch-summary small" data-testid="batch-summary" aria-live="polite">
          {batch.included > 0 && (
            <>
              <p>
                <span className="mono" data-testid="batch-original" data-bytes={batch.originalBytes}>
                  {formatBytes(batch.originalBytes)}
                </span>{' '}
                originals →{' '}
                <span className="mono" data-testid="batch-export" data-bytes={batch.totalBytes}>
                  {formatBytes(batch.totalBytes)}
                </span>{' '}
                exported ({batch.included} file{batch.included === 1 ? '' : 's'})
              </p>
              <p className={saved >= 0 ? '' : 'warn-text'} data-testid="batch-saving">
                {saved >= 0
                  ? `Saved ${formatBytes(saved)} (${sizeChange(batch.originalBytes, batch.totalBytes).text}).`
                  : `Exports are ${formatBytes(-saved)} bigger than the originals (${sizeChange(batch.originalBytes, batch.totalBytes).text}).`}
              </p>
            </>
          )}
          {batch.skipped.length > 0 && (
            <div className="warn-text" data-testid="batch-skipped">
              <p>
                {batch.skipped.length} {batch.skipped.length === 1 ? 'export left out' : 'exports left out'} of the ZIP:
              </p>
              <ul>
                {batch.skipped.map(({ id, filename }) => <li key={id}>{filename}</li>)}
              </ul>
              {batch.included === 0 && settled && (
                <p>Turn off “Skip larger exports in ZIP” or change your export settings to include files.</p>
              )}
            </div>
          )}
          {batch.bigger.length > 0 && (
            <p className="warn-text" data-testid="batch-bigger">
              {batch.bigger.length} file{batch.bigger.length === 1 ? '' : 's'} got bigger than the original:{' '}
              {batch.bigger.join(', ')}.
            </p>
          )}
          {batch.needsConsent > 0 && (
            <p className="warn-text" data-testid="batch-consent">
              {batch.needsConsent} image{batch.needsConsent === 1 ? '' : 's'} would be enlarged. You'll be asked before
              they're saved.
            </p>
          )}
        </div>
      )}
      {batch.failures.length > 0 && (
        <div className="small error-text" role="alert" data-testid="batch-failures">
          <p>
            {batch.failures.length} image{batch.failures.length === 1 ? '' : 's'} failed to encode and will be left out:
          </p>
          <ul>
            {batch.failures.map((f) => (
              <li key={f.name}>
                <strong>{f.name}</strong>: {f.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.zipNote && (
        <p className="small warn-text zip-note" role="status" data-testid="zip-note">
          {p.zipNote}
        </p>
      )}
      {p.zipError && (
        <p className="small error-text" role="alert">
          {p.zipError}
        </p>
      )}
      <p className="small muted local-note">Export settings are remembered in this browser when storage is available. Images and crops clear on reload. Files are never uploaded or changed.</p>
    </section>
  );
}
