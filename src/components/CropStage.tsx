import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cropRect, normalizeCrop, DEFAULT_CROP, type CropState } from '../lib/crop';
import type { Item } from '../types';

const PAD = 28;
const ACCENT = '#ff6a2b';

interface Props {
  item: Item & { bitmap: ImageBitmap };
  onChange: (crop: CropState) => void;
}

function useElementSize(ref: React.RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      setSize({ w: Math.floor(r.width), h: Math.floor(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

let checker: CanvasPattern | null = null;
function checkerPattern(ctx: CanvasRenderingContext2D) {
  if (checker) return checker;
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3a3a3a';
  g.fillRect(0, 0, 16, 16);
  g.fillStyle = '#4a4a4a';
  g.fillRect(0, 0, 8, 8);
  g.fillRect(8, 8, 8, 8);
  checker = ctx.createPattern(c, 'repeat');
  return checker;
}

export function CropStage({ item, onChange }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(wrapRef);
  const { width: iw, height: ih, crop, bitmap } = item;
  const rect = cropRect(crop, iw, ih);

  const scale = size.w && size.h ? Math.min((size.w - PAD * 2) / iw, (size.h - PAD * 2) / ih, 4) : 0;
  const ox = Math.round((size.w - iw * scale) / 2);
  const oy = Math.round((size.h - ih * scale) / 2);

  // Keep latest values for event handlers attached once.
  const live = useRef({ crop, iw, ih, scale, onChange });
  live.current = { crop, iw, ih, scale, onChange };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !scale) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.imageSmoothingQuality = 'high';

    const dw = iw * scale;
    const dh = ih * scale;
    ctx.fillStyle = checkerPattern(ctx)!;
    ctx.fillRect(ox, oy, dw, dh);
    ctx.drawImage(bitmap, ox, oy, dw, dh);

    const rx = ox + rect.x * scale;
    const ry = oy + rect.y * scale;
    const rw = rect.w * scale;
    const rh = rect.h * scale;

    // Dim everything that will be cut.
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, dw, dh);
    ctx.rect(rx, ry, rw, rh);
    ctx.fillStyle = 'rgba(16,16,16,0.68)';
    ctx.fill('evenodd');
    ctx.restore();

    // Image extent (helps with transparent edges).
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 0.5, oy - 0.5, dw + 1, dh + 1);

    // Thirds guides inside the crop.
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    for (let i = 1; i < 3; i++) {
      ctx.moveTo(rx + (rw * i) / 3, ry);
      ctx.lineTo(rx + (rw * i) / 3, ry + rh);
      ctx.moveTo(rx, ry + (rh * i) / 3);
      ctx.lineTo(rx + rw, ry + (rh * i) / 3);
    }
    ctx.stroke();

    // Boundary: dark halo + accent line so it reads on any screenshot colour.
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 4;
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    // Corner brackets.
    const L = Math.min(22, rw / 3, rh / 3);
    ctx.lineWidth = 4;
    ctx.lineCap = 'square';
    ctx.beginPath();
    for (const [x, y, sx, sy] of [
      [rx, ry, 1, 1],
      [rx + rw, ry, -1, 1],
      [rx + rw, ry + rh, -1, -1],
      [rx, ry + rh, 1, -1],
    ]) {
      ctx.moveTo(x, y + sy * L);
      ctx.lineTo(x, y);
      ctx.lineTo(x + sx * L, y);
    }
    ctx.stroke();
  }, [size.w, size.h, scale, ox, oy, iw, ih, bitmap, rect.x, rect.y, rect.w, rect.h]);

  // Pointer drag: moves the crop frame across the image.
  const drag = useRef<{ id: number; px: number; py: number; cx: number; cy: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, px: e.clientX, py: e.clientY, cx: crop.cx, cy: crop.cy };
    wrapRef.current?.focus({ preventScroll: true });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !scale) return;
    // Start from the clamped centre so a drag never "sticks" at an edge.
    const base = normalizeCrop({ ...crop, cx: d.cx, cy: d.cy }, iw, ih);
    const dx = (e.clientX - d.px) / scale / iw;
    const dy = (e.clientY - d.py) / scale / ih;
    onChange(normalizeCrop({ ...crop, cx: base.cx + dx, cy: base.cy + dy }, iw, ih));
  };
  const endDrag = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  // Wheel zoom (non-passive so the page doesn't scroll).
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { crop, iw, ih, onChange } = live.current;
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      onChange(normalizeCrop({ ...crop, zoom: crop.zoom * factor }, iw, ih));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    let next: CropState | null = null;
    switch (e.key) {
      case 'ArrowLeft':
        next = { ...crop, cx: crop.cx - step };
        break;
      case 'ArrowRight':
        next = { ...crop, cx: crop.cx + step };
        break;
      case 'ArrowUp':
        next = { ...crop, cy: crop.cy - step };
        break;
      case 'ArrowDown':
        next = { ...crop, cy: crop.cy + step };
        break;
      case '+':
      case '=':
        next = { ...crop, zoom: crop.zoom * 1.1 };
        break;
      case '-':
      case '_':
        next = { ...crop, zoom: crop.zoom / 1.1 };
        break;
      case '0':
        next = { ...DEFAULT_CROP, aspect: crop.aspect, customRatio: crop.customRatio };
        break;
    }
    if (next) {
      e.preventDefault();
      onChange(normalizeCrop(next, iw, ih));
    }
  };

  return (
    <div className="stage-crop">
      <div
        ref={wrapRef}
        className="stage-canvas-wrap"
        tabIndex={0}
        role="application"
        aria-roledescription="crop area"
        aria-label={`Crop of ${item.name}: ${Math.round(rect.w)} by ${Math.round(rect.h)} pixels at ${Math.round(rect.x)}, ${Math.round(rect.y)}. Arrow keys move, Shift for larger steps, plus and minus zoom, 0 resets.`}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown + - 0"
        data-testid="crop-stage"
        data-crop={`${rect.x},${rect.y},${rect.w},${rect.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        <canvas ref={canvasRef} style={{ width: size.w, height: size.h }} aria-hidden="true" />
      </div>
      <p className="stage-status" aria-live="polite">
        <span className="mono">
          Crop {rect.w} × {rect.h}
        </span>
        <span className="muted mono">
          {' '}
          from ({rect.x}, {rect.y}) of {iw} × {ih}
        </span>
        <span className="muted hint-desktop"> · Drag to move · Scroll to zoom · Arrows / + − / 0 when focused</span>
      </p>
    </div>
  );
}
