import { ASPECTS, DEFAULT_CROP, maxZoom, normalizeCrop, panRange, REEL_CROP, type Aspect, type CropState } from '../lib/crop';
import type { Item } from '../types';

interface Props {
  item: Item | null;
  onChange: (crop: CropState) => void;
  /** Reel Cover: aspect is locked to 9:16 and the crop always fills the frame. */
  reel?: boolean;
  custom?: { w: number; h: number };
}

export function CropControls({ item, onChange, reel = false, custom }: Props) {
  const ready = item?.status === 'ready';
  const crop = item?.crop ?? DEFAULT_CROP;
  const w = item?.width || 1;
  const h = item?.height || 1;
  const zMax = ready ? maxZoom(crop.aspect, w, h, crop.customRatio) : 1;
  const range = panRange(crop, w, h);
  const set = (c: CropState) => onChange(normalizeCrop(c, w, h));

  const toPct = (v: number, lo: number, hi: number) => (hi - lo > 1e-6 ? Math.round(((v - lo) / (hi - lo)) * 100) : 50);
  const fromPct = (p: number, lo: number, hi: number) => lo + (p / 100) * (hi - lo);

  return (
    <section className="panel-section" aria-labelledby="crop-title">
      <h2 className="section-title" id="crop-title">
        {reel ? 'Reel Cover crop' : custom ? 'Custom-size crop' : 'Crop'}
      </h2>
      {reel ? (
        <p className="small muted reel-note" data-testid="reel-note">
          9:16, filling 1,080 × 1,920 without stretching. Drag the frame or use the sliders to move the focal point. This
          crop is separate: your other crops are kept.
        </p>
      ) : custom ? (
        <p className="small muted reel-note">
          Fills {custom.w.toLocaleString('en-US')} × {custom.h.toLocaleString('en-US')} px without stretching. Adjust this crop without changing your other crops.
        </p>
      ) : (
      <fieldset className="aspect-group" disabled={!ready}>
        <legend className="label">Aspect ratio</legend>
        <div className="segmented" role="radiogroup" aria-label="Aspect ratio">
          {ASPECTS.map((a) => (
            <label key={a.id} className={crop.aspect === a.id ? 'is-on' : ''}>
              <input
                type="radio"
                name="aspect"
                value={a.id}
                checked={crop.aspect === a.id}
                onChange={() => set({ ...crop, aspect: a.id as Aspect })}
              />
              <span>{a.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      )}

      <div className="field">
        <label className="label" htmlFor="zoom">
          Zoom <span className="mono muted">{Math.round(crop.zoom * 100)}%</span>
        </label>
        <input
          id="zoom"
          type="range"
          min={0}
          max={1000}
          step={1}
          disabled={!ready || zMax <= 1}
          // Log scale so small zooms are controllable.
          value={zMax > 1 ? Math.round((Math.log(crop.zoom) / Math.log(zMax)) * 1000) : 0}
          aria-valuetext={`${Math.round(crop.zoom * 100)} percent`}
          onChange={(e) => set({ ...crop, zoom: Math.exp((Number(e.target.value) / 1000) * Math.log(zMax)) })}
        />
      </div>

      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="pos-x">
            {reel ? 'Focal point ↔' : 'Horizontal'}
          </label>
          <input
            id="pos-x"
            type="range"
            min={0}
            max={100}
            disabled={!ready || !range.canX}
            value={toPct(crop.cx, range.minX, range.maxX)}
            aria-valuetext={range.canX ? `${toPct(crop.cx, range.minX, range.maxX)} percent from left` : 'No horizontal room'}
            onChange={(e) => set({ ...crop, cx: fromPct(Number(e.target.value), range.minX, range.maxX) })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="pos-y">
            {reel ? 'Focal point ↕' : 'Vertical'}
          </label>
          <input
            id="pos-y"
            type="range"
            min={0}
            max={100}
            disabled={!ready || !range.canY}
            value={toPct(crop.cy, range.minY, range.maxY)}
            aria-valuetext={range.canY ? `${toPct(crop.cy, range.minY, range.maxY)} percent from top` : 'No vertical room'}
            onChange={(e) => set({ ...crop, cy: fromPct(Number(e.target.value), range.minY, range.maxY) })}
          />
        </div>
      </div>

      <button type="button" className="btn btn-block" disabled={!ready} onClick={() => set(reel ? REEL_CROP : { ...DEFAULT_CROP, customRatio: crop.customRatio })}>
        Reset crop
      </button>
    </section>
  );
}
