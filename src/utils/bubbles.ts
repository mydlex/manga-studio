import type { BubbleItem, BubbleStyle, Point } from '../types';

export interface BubbleGeometry {
  bodyPath: string;
  innerPath?: string; // for double-box
  tailPath?: string;
  thoughtDots?: Array<{ cx: number; cy: number; r: number }>;
  strokeDasharray?: string;
}

function ovalPath(rx: number, ry: number): string {
  return `M ${-rx} 0 A ${rx} ${ry} 0 1 0 ${rx} 0 A ${rx} ${ry} 0 1 0 ${-rx} 0 Z`;
}

function roundedEllipseRectPath(rx: number, ry: number, roundPct: number): string {
  const f = Math.max(0, Math.min(1, roundPct / 100));
  if (f <= 0.005) {
    return `M ${-rx} ${-ry} L ${rx} ${-ry} L ${rx} ${ry} L ${-rx} ${ry} Z`;
  }
  if (f >= 0.995) {
    return ovalPath(rx, ry);
  }
  const crx = rx * f;
  const cry = ry * f;
  return [
    `M ${(-rx + crx).toFixed(1)} ${(-ry).toFixed(1)}`,
    `L ${(rx - crx).toFixed(1)} ${(-ry).toFixed(1)}`,
    `A ${crx.toFixed(1)} ${cry.toFixed(1)} 0 0 1 ${rx.toFixed(1)} ${(-ry + cry).toFixed(1)}`,
    `L ${rx.toFixed(1)} ${(ry - cry).toFixed(1)}`,
    `A ${crx.toFixed(1)} ${cry.toFixed(1)} 0 0 1 ${(rx - crx).toFixed(1)} ${ry.toFixed(1)}`,
    `L ${(-rx + crx).toFixed(1)} ${ry.toFixed(1)}`,
    `A ${crx.toFixed(1)} ${cry.toFixed(1)} 0 0 1 ${(-rx).toFixed(1)} ${(ry - cry).toFixed(1)}`,
    `L ${(-rx).toFixed(1)} ${(-ry + cry).toFixed(1)}`,
    `A ${crx.toFixed(1)} ${cry.toFixed(1)} 0 0 1 ${(-rx + crx).toFixed(1)} ${(-ry).toFixed(1)}`,
    'Z',
  ].join(' ');
}

function cloudPath(rx: number, ry: number): string {
  const bumps = 12;
  const pts: Point[] = [];
  for (let i = 0; i < bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    pts.push({ x: Math.cos(a) * rx * 0.9, y: Math.sin(a) * ry * 0.9 });
  }
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < bumps; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % bumps];
    const midAngle = ((i + 0.5) / bumps) * Math.PI * 2;
    const bulge = i % 2 === 0 ? 1.24 : 1.15;
    const cx = Math.cos(midAngle) * rx * bulge;
    const cy = Math.sin(midAngle) * ry * bulge;
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d + ' Z';
}

function spikyPath(rx: number, ry: number, spikes: number, innerRatio: number): string {
  const total = spikes * 2;
  const pts: string[] = [];
  for (let i = 0; i < total; i++) {
    const angle = (i / total) * Math.PI * 2;
    const isOuter = i % 2 === 0;
    // Slight deterministic variation so scream bubbles feel hand-drawn
    const jitter = isOuter ? 1 + 0.08 * Math.sin(i * 2.7) : innerRatio + 0.04 * Math.cos(i * 1.9);
    const x = Math.cos(angle) * rx * jitter;
    const y = Math.sin(angle) * ry * jitter;
    pts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join(' ') + ' Z';
}

export function getDefaultTailControl(rx: number, ry: number, tip: Point): Point {
  const dist = Math.hypot(tip.x, tip.y);
  if (dist < 10) return { x: tip.x * 0.5, y: tip.y * 0.5 };
  const ux = tip.x / dist;
  const uy = tip.y / dist;
  const bx = ux * rx * 0.55;
  const by = uy * ry * 0.55;
  return {
    x: Math.round((bx + tip.x) * 0.5),
    y: Math.round((by + tip.y) * 0.5),
  };
}

function pointerTailPath(
  rx: number,
  ry: number,
  tip: Point,
  tailWidth: number,
  control?: Point
): string {
  const dist = Math.hypot(tip.x, tip.y);
  if (dist < 10) return '';
  const ux = tip.x / dist;
  const uy = tip.y / dist;
  // Base anchored inside the bubble rim so two-pass stroke/fill merges seamlessly
  const baseScale = 0.52;
  const bx = ux * rx * baseScale;
  const by = uy * ry * baseScale;
  const ctrl = control || { x: (bx + tip.x) * 0.5, y: (by + tip.y) * 0.5 };

  // Base perpendicular direction faces toward the control point so curved tails don't pinch!
  const bdx = ctrl.x - bx;
  const bdy = ctrl.y - by;
  const bLen = Math.hypot(bdx, bdy);
  const bUx = bLen > 5 ? bdx / bLen : ux;
  const bUy = bLen > 5 ? bdy / bLen : uy;
  const px = -bUy;
  const py = bUx;

  const halfW = Math.max(12, tailWidth / 2);
  const b1x = bx + px * halfW;
  const b1y = by + py * halfW;
  const b2x = bx - px * halfW;
  const b2y = by - py * halfW;

  // Offset control points slightly on each side of the centerline for smooth tapering thickness
  const midOff = halfW * 0.42;
  const c1x = ctrl.x + px * midOff;
  const c1y = ctrl.y + py * midOff;
  const c2x = ctrl.x - px * midOff;
  const c2y = ctrl.y - py * midOff;

  return [
    `M ${b1x.toFixed(1)} ${b1y.toFixed(1)}`,
    `Q ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${tip.x.toFixed(1)} ${tip.y.toFixed(1)}`,
    `Q ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${b2x.toFixed(1)} ${b2y.toFixed(1)}`,
    'Z',
  ].join(' ');
}

function buildThoughtDots(
  rx: number,
  ry: number,
  tip: Point,
  control?: Point
): Array<{ cx: number; cy: number; r: number }> {
  const angle = Math.atan2(tip.y, tip.x);
  const startX = Math.cos(angle) * rx * 0.95;
  const startY = Math.sin(angle) * ry * 0.95;
  const ctrl = control || { x: (startX + tip.x) * 0.5, y: (startY + tip.y) * 0.5 };
  const dots: Array<{ cx: number; cy: number; r: number }> = [];
  const fracs = [0.22, 0.58, 0.92];
  const radii = [22, 15, 9];
  for (let i = 0; i < fracs.length; i++) {
    const t = fracs[i];
    const mt = 1 - t;
    dots.push({
      cx: mt * mt * startX + 2 * mt * t * ctrl.x + t * t * tip.x,
      cy: mt * mt * startY + 2 * mt * t * ctrl.y + t * t * tip.y,
      r: radii[i],
    });
  }
  return dots;
}

export function getBubbleGeometry(item: BubbleItem): BubbleGeometry {
  const rx = Math.max(30, item.width / 2);
  const ry = Math.max(25, item.height / 2);
  let bodyPath = ovalPath(rx, ry);
  let innerPath: string | undefined;
  let strokeDasharray: string | undefined;

  switch (item.style) {
    case 'dialogue': {
      const round = item.cornerRadius ?? 100;
      bodyPath = roundedEllipseRectPath(rx, ry, round);
      break;
    }
    case 'whisper': {
      const round = item.cornerRadius ?? 100;
      bodyPath = roundedEllipseRectPath(rx, ry, round);
      strokeDasharray = '18 12';
      break;
    }
    case 'thought':
      bodyPath = cloudPath(rx, ry);
      break;
    case 'narration': {
      const round = item.cornerRadius ?? 6;
      bodyPath = roundedEllipseRectPath(rx, ry, round);
      break;
    }
    case 'double-box': {
      const round = item.cornerRadius ?? 0;
      bodyPath = roundedEllipseRectPath(rx, ry, round);
      innerPath = roundedEllipseRectPath(Math.max(10, rx - 16), Math.max(10, ry - 16), round);
      break;
    }
    case 'scream':
      bodyPath = spikyPath(rx, ry, 14, 0.78);
      break;
    case 'burst':
      bodyPath = spikyPath(rx, ry, 24, 0.72);
      break;
  }

  let tailPath: string | undefined;
  let thoughtDots: Array<{ cx: number; cy: number; r: number }> | undefined;

  if (item.hasTail) {
    if (item.style === 'thought') {
      thoughtDots = buildThoughtDots(rx, ry, item.tailTip, item.tailControl);
    } else {
      tailPath = pointerTailPath(rx, ry, item.tailTip, item.tailWidth, item.tailControl);
    }
  }

  return { bodyPath, innerPath, tailPath, thoughtDots, strokeDasharray };
}

export const BUBBLE_PRESETS: Array<{
  style: BubbleStyle;
  label: string;
  defaultHasTail: boolean;
  defaultText: string;
  defaultWidth: number;
  defaultHeight: number;
  defaultFontSize: number;
  defaultWeight: 'normal' | 'bold';
}> = [
  {
    style: 'dialogue',
    label: 'Dialogue',
    defaultHasTail: true,
    defaultText: 'Hello there!',
    defaultWidth: 420,
    defaultHeight: 260,
    defaultFontSize: 42,
    defaultWeight: 'normal',
  },
  {
    style: 'thought',
    label: 'Monologue / Thought',
    defaultHasTail: true,
    defaultText: 'Wait a second...',
    defaultWidth: 450,
    defaultHeight: 290,
    defaultFontSize: 40,
    defaultWeight: 'normal',
  },
  {
    style: 'narration',
    label: 'Narration Box',
    defaultHasTail: false,
    defaultText: 'Later that evening...',
    defaultWidth: 480,
    defaultHeight: 180,
    defaultFontSize: 38,
    defaultWeight: 'normal',
  },
  {
    style: 'double-box',
    label: 'Double Narration',
    defaultHasTail: false,
    defaultText: 'CHAPTER 1',
    defaultWidth: 460,
    defaultHeight: 190,
    defaultFontSize: 40,
    defaultWeight: 'bold',
  },
  {
    style: 'scream',
    label: 'Screaming',
    defaultHasTail: true,
    defaultText: 'WHAT?!',
    defaultWidth: 480,
    defaultHeight: 320,
    defaultFontSize: 56,
    defaultWeight: 'bold',
  },
  {
    style: 'whisper',
    label: 'Whisper',
    defaultHasTail: true,
    defaultText: 'psst... over here...',
    defaultWidth: 400,
    defaultHeight: 240,
    defaultFontSize: 36,
    defaultWeight: 'normal',
  },
  {
    style: 'burst',
    label: 'Shock Burst',
    defaultHasTail: false,
    defaultText: 'NO WAY!!',
    defaultWidth: 500,
    defaultHeight: 340,
    defaultFontSize: 54,
    defaultWeight: 'bold',
  },
];

let measureCanvas: HTMLCanvasElement | null = null;

function measureTextWidth(
  text: string,
  fontSize: number,
  fontFamily: string,
  fontWeight: string,
  fontStyle: string
): number {
  if (typeof document === 'undefined') {
    return text.length * fontSize * 0.56;
  }
  if (!measureCanvas) {
    measureCanvas = document.createElement('canvas');
  }
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return text.length * fontSize * 0.56;
  ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px "${fontFamily}", sans-serif`;
  return ctx.measureText(text).width;
}

/**
 * Word-wraps text cleanly for pure SVG <tspan> rendering (no foreignObject issues).
 */
export function wrapTextLines(
  text: string,
  maxWidth: number,
  fontSize: number,
  fontFamily: string,
  fontWeight: string,
  fontStyle: string
): string[] {
  const safeMax = Math.max(fontSize * 2, maxWidth);
  const paragraphs = (text || '').split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      const w = measureTextWidth(candidate, fontSize, fontFamily, fontWeight, fontStyle);
      if (w <= safeMax) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  return lines;
}
