import type { OutputSize } from '../lib/crop';
import { formatBytes } from '../lib/render';
import { FORMATS, PRESETS, applyPreset, isEdited, presetById } from '../lib/presets';
import type { EncodeEntry, ExportSettings } from '../types';

interface Props {
  settings: ExportSettings;
  onSettings: (s: ExportSettings) => void;
  /** Neither the browser nor the bundled encoder could produce WebP. */
  encoderError: string | null;
  active: { name: string; filename: string; out: OutputSize; entry: EncodeEntry | null } | null;
  batch: { ready: number; encoded: number; failed: number; totalBytes: number };
  busy: boolean;
  zipError: string | null;
  onDownloadOne: () => void;
  onDownloadZip: () => void;
}

export function ExportPanel(p: Props) {
  const { settings, onSettings, active, batch } = p;
  const entry = active?.entry ?? null;
  const activeReady = !!entry && entry.status === 'ok';
  const allEncoded = batch.ready > 0 && batch.encoded + batch.failed === batch.ready && batch.encoded > 0;
  const fmt = FORMATS[settings.format];
  const preset = presetById(settings.preset);
  const edited = isEdited(settings);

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
            onClick={() => onSettings(applyPreset(pr.id))}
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
            <button type="button" className="link-btn" onClick={() => onSettings(applyPreset(preset.id))}>
              Reset to {preset.label}
            </button>
          </>
        ) : (
          <>Presets change format, size and quality only. Your crops stay as they are.</>
        )}
      </p>

      {p.encoderError && (
        <div className="alert" role="alert" data-testid="webp-unsupported">
          {p.encoderError} Frame Prep won't save a different format under a .webp name. Reload the page to try
          again.
        </div>
      )}

      <div className="field">
        <label className="label" htmlFor="max-width">
          Max width <span className="muted">(px, never upscales)</span>
        </label>
        <div className="maxw-row">
          <input
            id="max-width"
            className="input mono"
            type="number"
            inputMode="numeric"
            min={16}
            max={8000}
            step={1}
            value={settings.maxWidth}
            onChange={(e) => {
              const v = Math.round(Number(e.target.value));
              if (Number.isFinite(v) && v >= 1) onSettings({ ...settings, maxWidth: Math.min(8000, v) });
            }}
          />
        </div>
      </div>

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

      <div className="result" aria-live="polite" data-testid="active-result">
        {active ? (
          <>
            <div className="result-row">
              <span className="mono result-dims" data-testid="out-dims">
                {active.out.w} × {active.out.h}
              </span>
              <span className="mono result-size" data-testid="out-size" data-bytes={activeReady ? entry.blob.size : ''}>
                {entry == null
                  ? 'Encoding…'
                  : entry.status === 'ok'
                    ? formatBytes(entry.blob.size)
                    : '—'}
              </span>
            </div>
            <p className="small muted mono result-name" data-testid="out-name">
              {active.filename}
            </p>
            {activeReady && (
              <p className="small muted" data-testid="out-encoder" data-encoder={entry.encoder}>
                {entry.encoder === 'native' ? `Encoded by this browser's ${fmt.label} encoder` : `Encoded by the built-in ${fmt.label} encoder`}
              </p>
            )}
            {active.out.limitedBy === 'source' && (
              <p className="small muted">Crop is narrower than max width, exported at its native size.</p>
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
        disabled={!activeReady}
        onClick={p.onDownloadOne}
        data-testid="download-one"
      >
        Download {fmt.label}
      </button>
      <button
        type="button"
        className="btn btn-block"
        disabled={!allEncoded || p.busy}
        onClick={p.onDownloadZip}
        data-testid="download-zip"
      >
        {batch.ready === 0
          ? 'Download all as ZIP'
          : allEncoded
            ? `Download all as ZIP · ${batch.encoded} file${batch.encoded === 1 ? '' : 's'} · ${formatBytes(batch.totalBytes)}`
            : `Encoding ${batch.encoded + batch.failed} of ${batch.ready}…`}
      </button>
      {batch.failed > 0 && (
        <p className="small error-text">
          {batch.failed} image{batch.failed === 1 ? '' : 's'} failed to encode and will be left out.
        </p>
      )}
      {p.zipError && (
        <p className="small error-text" role="alert">
          {p.zipError}
        </p>
      )}
      <p className="small muted local-note">Everything runs in this tab. Files are never uploaded and originals are never changed.</p>
    </section>
  );
}
