import { ASPECTS } from '../lib/crop';
import { formatBytes, sizeChange } from '../lib/render';
import type { Item } from '../types';

export interface StripInfo {
  crop?: string;
  out?: string;
  size?: string;
  /** Real encoded bytes, for the size change against the original file. */
  bytes?: number;
  encodeError?: boolean;
  /** Overrides the aspect label (e.g. "Reel"). */
  label?: string;
  /** Enlargement factor, when the export is bigger than the crop. */
  upscale?: number | null;
}

interface Props {
  items: Item[];
  activeId: string | null;
  info: Record<string, StripInfo>;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
}

export function ImageStrip({ items, activeId, info, onSelect, onRemove, onAdd }: Props) {
  const ok = items.filter((i) => i.status === 'ready').length;
  const bad = items.filter((i) => i.status === 'error').length;
  return (
    <nav className="strip" aria-label="Images in batch">
      <div className="strip-head">
        <h2 className="section-title">
          Images <span className="muted">{items.length ? `${ok}${bad ? ` · ${bad} failed` : ''}` : ''}</span>
        </h2>
        <button type="button" className="btn btn-small" onClick={onAdd}>
          + Add
        </button>
      </div>
      {items.length === 0 ? (
        <p className="muted small strip-empty">No images yet.</p>
      ) : (
        <ul className="strip-list">
          {items.map((it, idx) => {
            const active = it.id === activeId;
            const inf = info[it.id] ?? {};
            const aspect = inf.label ?? ASPECTS.find((a) => a.id === it.crop.aspect)?.label;
            const change = inf.bytes != null ? sizeChange(it.bytes, inf.bytes) : null;
            return (
              <li
                key={it.id}
                className={`strip-item${active ? ' is-active' : ''}${it.status === 'error' ? ' is-error' : ''}`}
                data-testid="strip-item"
                data-name={it.name}
                data-status={it.status}
                data-crop={inf.crop ?? ''}
                data-out={inf.out ?? ''}
              >
                <button
                  type="button"
                  className="strip-select"
                  aria-current={active ? 'true' : undefined}
                  aria-label={`${idx + 1}. ${it.name}${it.status === 'error' ? ' (failed)' : ''}`}
                  onClick={() => onSelect(it.id)}
                >
                  <span className="thumb">
                    {it.status === 'error' ? (
                      <span className="thumb-x" aria-hidden="true">
                        !
                      </span>
                    ) : it.url ? (
                      <img src={it.url} alt="" loading="lazy" />
                    ) : null}
                  </span>
                  <span className="strip-meta">
                    <span className="strip-name" title={it.name}>
                      {it.name}
                    </span>
                    {it.status === 'ready' && (
                      <>
                        <span className="mono small muted">
                          {it.width} × {it.height} · {formatBytes(it.bytes)}
                        </span>
                        <span className="mono small">
                          {aspect}
                          {inf.out ? ` → ${inf.out}` : ''}
                        </span>
                        <span className={`mono small ${inf.encodeError ? 'error-text' : 'muted'}`} data-testid="strip-size">
                          {inf.encodeError ? 'Encode failed' : (inf.size ?? 'Encoding…')}
                          {change && (
                            <span className={change.bigger ? ' warn-text' : ''}> · {change.text}</span>
                          )}
                        </span>
                        {inf.upscale ? (
                          <span className="small warn-text" data-testid="strip-upscale">
                            Enlarged {inf.upscale.toFixed(2)}×
                          </span>
                        ) : null}
                      </>
                    )}
                    {it.status === 'loading' && <span className="small muted">Reading…</span>}
                    {it.status === 'error' && (
                      <span className="small error-text" data-testid="item-error">
                        {it.error}
                      </span>
                    )}
                    {it.status !== 'ready' && <span className="small muted">{formatBytes(it.bytes)}</span>}
                  </span>
                </button>
                <button type="button" className="strip-remove" aria-label={`Remove ${it.name}`} onClick={() => onRemove(it.id)}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
