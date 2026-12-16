import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { Rect } from '../lib/crop';
import { formatBytes } from '../lib/render';

export interface ConsentImage {
  id: string;
  name: string;
  rect: Rect;
  factor: number;
  /** The name this file has in the ZIP preview. */
  zipName?: string;
}

export type ConsentRequest =
  | { kind: 'one'; images: [ConsentImage] }
  | { kind: 'zip'; images: ConsentImage[]; others: number; prefixed: boolean; skipBytes: number };

interface Props {
  request: ConsentRequest;
  target: { w: number; h: number };
  custom?: boolean;
  onResolve: (choice: 'enlarge' | 'skip' | 'choose' | 'cancel') => void;
}

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * Explicit opt-in before any Reel Cover export that would enlarge a crop.
 * Nothing is saved unless "Enlarge…" is chosen. Opens with focus on Cancel, so
 * Enter alone never approves; Esc cancels; Tab stays inside the dialog.
 */
export function UpscaleDialog({ request, target, custom, onResolve }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // showModal() focuses the first button (Enlarge); move to the safe default.
    cancelRef.current?.focus();
  }, []);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onResolve('cancel');
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
    if (!items.length) return;
    // WebKit can skip dialog buttons during sequential navigation, depending on
    // keyboard-access preferences. Cycle the visible choices inside the modal.
    const at = items.findIndex((button) => button === document.activeElement);
    const next = at < 0 ? (e.shiftKey ? items.length - 1 : 0)
      : (at + (e.shiftKey ? -1 : 1) + items.length) % items.length;
    e.preventDefault();
    items[next].focus();
  };
  const n = request.images.length;
  const one = request.kind === 'one';
  const title = one ? `Enlarge ${request.images[0].name}?` : `${n} image${n === 1 ? '' : 's'} would be enlarged`;

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="upscale-title"
      data-testid="upscale-dialog"
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        onResolve('cancel');
      }}
    >
      <h2 id="upscale-title" className="dialog-title">
        {title}
      </h2>
      <p>
        {custom ? 'Your chosen size is' : 'Reel Cover is exactly'} {fmt(target.w)} × {fmt(target.h)} px. {one ? 'This crop is' : 'These crops are'} smaller, so
        Frame Prep would have to enlarge {one ? 'it' : 'them'}. Enlarged images look soft.
      </p>
      <ul className="dialog-list" data-testid="upscale-list">
        {request.images.map((im) => (
          <li key={im.id}>
            <span className="dialog-name">{im.name}</span>
            {!one && request.prefixed && im.zipName && (
              <span className="mono small" data-testid="upscale-zip-name">In ZIP as {im.zipName}</span>
            )}
            <span className="mono small">
              {fmt(Math.round(im.rect.w))} × {fmt(Math.round(im.rect.h))} → {fmt(target.w)} × {fmt(target.h)} · {im.factor.toFixed(2)}× larger
            </span>
          </li>
        ))}
      </ul>
      {!one && request.others > 0 && (
        <p className="small muted" data-testid="upscale-skip-note">
          Leaving {n === 1 ? 'it' : 'them'} out downloads {request.others} file{request.others === 1 ? '' : 's'} ({formatBytes(request.skipBytes)}).
          {request.prefixed && ' The other files keep the names shown in the preview, so some numbers may be missing.'}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-primary" onClick={() => onResolve('enlarge')} data-testid="upscale-enlarge">
          {one ? 'Enlarge and download' : `Enlarge ${n === 1 ? 'it' : `all ${n}`} and download ZIP`}
        </button>
        {!one && request.others > 0 && (
          <button type="button" className="btn" onClick={() => onResolve('skip')} data-testid="upscale-skip" data-zip-bytes={request.skipBytes}>
            Leave {n === 1 ? 'it' : 'them'} out ({request.others} other{request.others === 1 ? '' : 's'} in ZIP)
          </button>
        )}
        {one && (
          <button type="button" className="btn" onClick={() => onResolve('choose')} data-testid="upscale-choose">
            Choose another image
          </button>
        )}
        <button type="button" className="btn" ref={cancelRef} onClick={() => onResolve('cancel')} data-testid="upscale-cancel">
          Cancel
        </button>
      </div>
    </dialog>
  );
}
