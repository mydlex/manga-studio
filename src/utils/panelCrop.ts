import type { ImageItem, Panel } from '../types';
import { BBox, getPanelBBox } from './geometry';

export interface VisibleCropInfo {
  /** True when the image is clipped to a panel and a noticeable portion is cropped off. */
  isCropped: boolean;
  /** Page-space rectangle of the visible portion (with tiny bleed clamped to image bounds). */
  visibleRect: BBox;
  /** Estimated percentage (1..100) of the full image area visible inside the panel. */
  visiblePercent: number;
  /** Panel name if clipped to a panel. */
  panelName: string | null;
}

/**
 * Computes the axis-aligned page-space bounding box of an ImageItem (accounting for rotation).
 */
export function getImageItemBBox(item: ImageItem): BBox {
  const hw = item.width / 2;
  const hh = item.height / 2;
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const corners = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of corners) {
    const wx = item.x + c.x * cos - c.y * sin;
    const wy = item.y + c.x * sin + c.y * cos;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/**
 * Determines the visible page-space region of an ImageItem clipped to its Panel.
 * Adds a tiny 2% safety bleed inside the image bounds so angled/border edges never show white seams.
 */
export function computeVisibleCrop(item: ImageItem, panel: Panel | null): VisibleCropInfo {
  const itemBB = getImageItemBBox(item);
  if (!item.clipToPanel || !panel) {
    return {
      isCropped: false,
      visibleRect: itemBB,
      visiblePercent: 100,
      panelName: panel?.name || null,
    };
  }

  const panelBB = getPanelBBox(panel);
  if (panelBB.width < 5 || panelBB.height < 5) {
    return {
      isCropped: false,
      visibleRect: itemBB,
      visiblePercent: 100,
      panelName: panel.name,
    };
  }

  // Raw intersection (no bleed) for accurate visible % calculation
  const rawMinX = Math.max(panelBB.minX, itemBB.minX);
  const rawMinY = Math.max(panelBB.minY, itemBB.minY);
  const rawMaxX = Math.min(panelBB.maxX, itemBB.maxX);
  const rawMaxY = Math.min(panelBB.maxY, itemBB.maxY);

  if (rawMaxX - rawMinX < 10 || rawMaxY - rawMinY < 10) {
    // Image does not meaningfully overlap its panel
    return {
      isCropped: false,
      visibleRect: itemBB,
      visiblePercent: 100,
      panelName: panel.name,
    };
  }

  const rawVisArea = (rawMaxX - rawMinX) * (rawMaxY - rawMinY);
  const itemArea = Math.max(1, item.width * item.height);
  const visiblePercent = Math.max(1, Math.min(100, Math.round((rawVisArea / itemArea) * 100)));

  // Small 2% bleed around panel bbox, clamped strictly inside itemBB so we never add empty padding
  const bleedX = Math.max(4, panelBB.width * 0.02);
  const bleedY = Math.max(4, panelBB.height * 0.02);

  const minX = Math.max(panelBB.minX - bleedX, itemBB.minX);
  const minY = Math.max(panelBB.minY - bleedY, itemBB.minY);
  const maxX = Math.min(panelBB.maxX + bleedX, itemBB.maxX);
  const maxY = Math.min(panelBB.maxY + bleedY, itemBB.maxY);

  const visibleRect: BBox = {
    minX,
    minY,
    maxX,
    maxY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };

  // Only treat as cropped if at least ~6% of the image area lies outside the panel
  const isCropped = visiblePercent <= 94;

  return {
    isCropped,
    visibleRect: isCropped ? visibleRect : itemBB,
    visiblePercent,
    panelName: panel.name,
  };
}

/**
 * Computes replacement item transform so a generated image (with arbitrary snapped aspect ratio)
 * cleanly covers the visibleRect with zero distortion and zero white gaps.
 */
export function computeCoverFitTransform(
  visibleRect: BBox,
  naturalWidth: number,
  naturalHeight: number
): Pick<ImageItem, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'flipX' | 'flipY'> {
  const genAspect = Math.max(1, naturalWidth) / Math.max(1, naturalHeight);
  const rectAspect = visibleRect.width / Math.max(1, visibleRect.height);

  let finalW = visibleRect.width;
  let finalH = visibleRect.height;

  if (genAspect > rectAspect) {
    finalH = visibleRect.height;
    finalW = finalH * genAspect;
  } else {
    finalW = visibleRect.width;
    finalH = finalW / genAspect;
  }

  return {
    x: Math.round(visibleRect.cx),
    y: Math.round(visibleRect.cy),
    width: Math.max(20, Math.round(finalW)),
    height: Math.max(20, Math.round(finalH)),
    rotation: 0,
    flipX: false,
    flipY: false,
  };
}

const imageLoadCache = new Map<string, Promise<HTMLImageElement>>();

function loadCachedImage(srcUrl: string): Promise<HTMLImageElement> {
  const existing = imageLoadCache.get(srcUrl);
  if (existing) return existing;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => {
      imageLoadCache.delete(srcUrl);
      reject(new Error(`Failed to load image: ${srcUrl}`));
    };
    el.src = srcUrl;
  });
  imageLoadCache.set(srcUrl, p);
  return p;
}

/**
 * Renders the exact visible cropped portion of an ImageItem inside its Panel to a data URL.
 * Applies the item's exact SVG translate/rotate/flip/scale transform so what you see on the page
 * is 100% what gets sent to the AI restyler.
 */
export async function renderVisibleCropDataUrl(
  item: ImageItem,
  panel: Panel | null,
  maxSide = 1536,
  quality = 0.93
): Promise<{ dataUrl: string; width: number; height: number; cropInfo: VisibleCropInfo }> {
  const cropInfo = computeVisibleCrop(item, panel);
  if (!cropInfo.isCropped) {
    return {
      dataUrl: item.assetUrl,
      width: item.naturalWidth || Math.round(item.width),
      height: item.naturalHeight || Math.round(item.height),
      cropInfo,
    };
  }

  const img = await loadCachedImage(item.assetUrl);
  const vr = cropInfo.visibleRect;

  // Estimate native pixel density of the cropped region so we keep maximum crisp detail without wasting size
  const pxPerUnitX = (img.naturalWidth || 1024) / Math.max(1, item.width);
  const pxPerUnitY = (img.naturalHeight || 1024) / Math.max(1, item.height);
  const nativeCropW = vr.width * pxPerUnitX;
  const nativeCropH = vr.height * pxPerUnitY;

  // For full AI sends (maxSide >= 512), keep at least 768px on long side so AI sees clear details;
  // for thumbnails (maxSide < 512), clamp strictly to maxSide.
  const desiredMax =
    maxSide >= 512
      ? Math.min(maxSide, Math.max(768, Math.round(Math.max(nativeCropW, nativeCropH))))
      : maxSide;

  const scale = desiredMax / Math.max(1, Math.max(vr.width, vr.height));
  const outW = Math.max(32, Math.round(vr.width * scale));
  const outH = Math.max(32, Math.round(vr.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  ctx.fillStyle = panel?.fill || '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  ctx.save();
  ctx.scale(outW / vr.width, outH / vr.height);
  ctx.translate(-vr.minX, -vr.minY);
  ctx.translate(item.x, item.y);
  if (item.rotation) ctx.rotate((item.rotation * Math.PI) / 180);
  if (item.flipX || item.flipY) ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -item.width / 2, -item.height / 2, item.width, item.height);
  ctx.restore();

  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    width: outW,
    height: outH,
    cropInfo,
  };
}
