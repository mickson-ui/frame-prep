import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { OutputSize, Rect } from '../lib/crop';
import {
  clampDisplayWidth,
  maxDisplayWidth,
  MIN_DISPLAY_WIDTH,
  PREVIEW_LAYOUTS,
  sharpnessMessage,
  type PreviewMode,
} from '../lib/display';
import { renderForFormat, type Format } from '../lib/render';

/**
 * Case-study page mockups. They display the SAME crop rect as the editor and
 * export; when the encoded file is ready, the preview shows that exact file.
 * The display width is preview-only: it never feeds into the crop or export.
 */
interface Props {
  mode: PreviewMode;
  bitmap: ImageBitmap;
  rect: Rect;
  out: OutputSize;
  /** Object URL of the encoded file, when it matches current settings. */
  encodedUrl: string | null;
  displayWidth: number;
  onDisplayWidth: (w: number) => void;
  /** Export format, so the live render matches it (JPG is flattened onto white). */
  format: Format;
}

function FallbackCanvas({ bitmap, rect, cssW, format }: { bitmap: ImageBitmap; rect: Rect; cssW: number; format: Format }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.min(rect.w, Math.round(cssW * dpr)));
    const h = Math.max(1, Math.round((rect.h * w) / rect.w));
    const c = renderForFormat(bitmap, rect, w, h, format);
    c.style.width = '100%';
    c.style.height = 'auto';
    c.style.display = 'block';
    host.replaceChildren(c);
  }, [bitmap, rect.x, rect.y, rect.w, rect.h, cssW, format]);
  return <div ref={ref} />;
}

function WidthControl({ mode, value, onChange }: { mode: PreviewMode; value: number; onChange: (w: number) => void }) {
  const L = PREVIEW_LAYOUTS[mode];
  const max = maxDisplayWidth(mode);
  // Draft text only while editing, so typing "3" on the way to "350" isn't
  // clamped mid-entry. Otherwise the box shows the committed value directly
  // (no effect-based sync that could overwrite fresh input).
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    onChange(clampDisplayWidth(mode, Number(draft)));
    setDraft(null);
  };
  const id = `display-width-${mode}`;
  return (
    <div className="display-width" data-testid="display-width-control">
      <label className="label" htmlFor={id}>
        Image display width <span className="muted">(preview only)</span>
      </label>
      <div className="display-width-row">
        <input
          id={id}
          className="input mono"
          type="number"
          inputMode="numeric"
          min={MIN_DISPLAY_WIDTH}
          max={max}
          step={1}
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
          data-testid="display-width-input"
        />
        <span className="muted small">px</span>
        <input
          type="range"
          aria-label="Image display width slider"
          min={MIN_DISPLAY_WIDTH}
          max={max}
          step={1}
          value={value}
          onChange={(e) => onChange(clampDisplayWidth(mode, Number(e.target.value)))}
        />
        <div className="chips" role="group" aria-label="Display width presets">
          {L.presets.map((w) => (
            <button
              key={w}
              type="button"
              className={`chip${value === w ? ' is-on' : ''}`}
              aria-pressed={value === w}
              onClick={() => onChange(w)}
            >
              {w}
              {w === L.defaultWidth ? ' (default)' : ''}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PreviewStage({ mode, bitmap, rect, out, encodedUrl, displayWidth, onDisplayWidth, format }: Props) {
  const L = PREVIEW_LAYOUTS[mode];
  const hostRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(0);
  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = avail ? Math.min(1, (avail - 32) / L.viewport) : 0;
  const imageH = (displayWidth * rect.h) / rect.w;
  const msg = sharpnessMessage(out.w, displayWidth);

  return (
    <div className="preview" ref={hostRef} data-testid={`preview-${mode}`}>
      <div className="preview-controls">
        <p className="preview-meta">
          <strong>{L.label}</strong> · {L.viewport.toLocaleString('en-US')} px viewport
          {scale < 1 && scale > 0 ? ` · page shown at ${Math.round(scale * 100)}%` : ''}
        </p>
        <WidthControl key={mode} mode={mode} value={displayWidth} onChange={onDisplayWidth} />
        <p className={`sharpness ${msg.soft ? 'warn' : 'muted'}`} data-testid="sharpness" aria-live="polite">
          {msg.text}
        </p>
      </div>
      {scale > 0 && (
        <div className="preview-scaler" style={{ width: L.viewport * scale }}>
          <div
            className={`mock-page mock-${mode}`}
            style={{ width: L.viewport, transform: `scale(${scale})`, transformOrigin: 'top left', padding: `0 ${L.gutter}px` }}
          >
            <div className="mock-nav">
              <span className="mock-logo" />
              <span className="mock-links">
                <i />
                <i />
                <i />
              </span>
            </div>
            <p className="mock-eyebrow">Case study</p>
            <h1 className="mock-title">Project name</h1>
            <p className="mock-body">
              Context paragraph. This is where your case-study text sits around the image, so you can judge scale,
              legibility and breathing room before exporting.
            </p>
            {/* Narrower-than-column images are centred, as phone shots usually are in case studies. */}
            <figure className="mock-figure" style={{ width: displayWidth }} data-testid="preview-figure">
              <div className="mock-img" style={{ height: imageH }}>
                {encodedUrl ? (
                  <img src={encodedUrl} alt="Exported crop preview" width={displayWidth} height={imageH} data-testid="preview-img" />
                ) : (
                  <FallbackCanvas bitmap={bitmap} rect={rect} cssW={displayWidth * scale} format={format} />
                )}
              </div>
              <figcaption>Caption · the decision this frame shows</figcaption>
            </figure>
            <p className="mock-body">Follow-up paragraph. What changed, why it mattered, and what happened next.</p>
            <p className="mock-body short">More case-study copy continues below.</p>
          </div>
        </div>
      )}
      {!encodedUrl && <p className="muted small">Showing live render; switches to the encoded file once it's ready.</p>}
    </div>
  );
}
