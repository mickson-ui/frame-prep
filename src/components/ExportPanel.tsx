import type { OutputSize } from '../lib/crop';
import { formatBytes } from '../lib/render';
import type { EncodeEntry, ExportSettings } from '../types';

const PRESETS = [1200, 1600, 2000, 2400];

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

  return (
    <section className="panel-section export" aria-labelledby="export-title">
      <h2 className="section-title" id="export-title">
        Export WebP
      </h2>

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
          <div className="chips" role="group" aria-label="Max width presets">
            {PRESETS.map((w) => (
              <button
                key={w}
                type="button"
                className={`chip${settings.maxWidth === w ? ' is-on' : ''}`}
                aria-pressed={settings.maxWidth === w}
                onClick={() => onSettings({ ...settings, maxWidth: w })}
              >
                {w}
              </button>
            ))}
          </div>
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
                {entry.encoder === 'native' ? "Encoded by this browser's WebP encoder" : 'Encoded by the built-in WebP encoder'}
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
        Download WebP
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
