'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { MediaAsset } from '@/data/year-one';
import styles from './YearOne.module.css';

export interface LightboxItem extends MediaAsset {
  badge?: string;
}

type Point = { x: number; y: number };
type View = { x: number; y: number; scale: number };
const INITIAL_VIEW: View = { x: 0, y: 0, scale: 1 };

export function EvidenceLightbox({
  item,
  onClose,
}: {
  item: LightboxItem;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointersRef = useRef(new Map<number, Point>());
  const dragOriginRef = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [view, setView] = useState<View>(INITIAL_VIEW);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    setView(INITIAL_VIEW);

    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => {
      dialog.removeEventListener('cancel', handleCancel);
      if (dialog.open) dialog.close();
    };
  }, [item.src, onClose]);

  const clampScale = (s: number) => Math.min(4, Math.max(1, Number(s.toFixed(2))));

  const zoomBy = (delta: number) => {
    setView((prev) => {
      const nextScale = clampScale(prev.scale + delta);
      if (nextScale === 1) return INITIAL_VIEW;
      return { ...prev, scale: nextScale };
    });
  };

  const resetZoom = () => setView(INITIAL_VIEW);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (view.scale <= 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragOriginRef.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current || view.scale <= 1) return;
    const dx = e.clientX - dragOriginRef.current.x;
    const dy = e.clientY - dragOriginRef.current.y;
    const maxPan = 420 * (view.scale - 1);
    setView((prev) => ({
      ...prev,
      x: Math.max(-maxPan, Math.min(maxPan, dragOriginRef.current!.vx + dx)),
      y: Math.max(-maxPan, Math.min(maxPan, dragOriginRef.current!.vy + dy)),
    }));
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    dragOriginRef.current = null;
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.lightbox}
      aria-label={item.caption}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <div className={styles.lightboxPanel}>
        <div className={styles.lightboxBar}>
          <div className={styles.lightboxMetaTop}>
            {item.badge && <span className={styles.lightboxBadge}>{item.badge}</span>}
            <span className={styles.lightboxDate}>{item.date}</span>
          </div>
          <div className={styles.lightboxControls}>
            <button
              type="button"
              onClick={() => zoomBy(-0.5)}
              disabled={view.scale <= 1}
              aria-label="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className={styles.zoomResetBtn}
              onClick={resetZoom}
              disabled={view.scale === 1}
              aria-label="Reset zoom"
            >
              {Math.round(view.scale * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomBy(0.5)}
              disabled={view.scale >= 4}
              aria-label="Zoom in"
            >
              +
            </button>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={onClose}
              aria-label="Close image viewer"
            >
              ✕
            </button>
          </div>
        </div>

        <figure className={styles.lightboxFigure}>
          <div
            className={styles.lightboxViewport}
            data-zoomed={view.scale > 1 ? 'true' : 'false'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={() => (view.scale > 1 ? resetZoom() : zoomBy(1))}
            onWheel={(e) => {
              if (!e.ctrlKey && Math.abs(e.deltaY) < 4) return;
              e.preventDefault();
              zoomBy(e.deltaY < 0 ? 0.35 : -0.35);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.src}
              width={item.width}
              height={item.height}
              alt={item.alt}
              draggable={false}
              style={{
                transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
              }}
            />
          </div>
          <figcaption className={styles.lightboxCaption}>
            <p className={styles.lightboxCaptionText}>{item.caption}</p>
          </figcaption>
        </figure>
      </div>
    </dialog>
  );
}
