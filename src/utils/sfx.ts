import type { Point, SfxItem, SfxStylePreset } from '../types';

export interface PlacedGlyph {
  index: number;
  char: string;
  x: number;
  y: number;
  angleDeg: number;
  fontSize: number;
}

function cubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  return {
    x: mt2 * mt * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t2 * t * p3.x,
    y: mt2 * mt * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t2 * t * p3.y,
  };
}

function cubicBezierTangent(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const mt = 1 - t;
  return {
    x: 3 * mt * mt * (p1.x - p0.x) + 6 * mt * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x),
    y: 3 * mt * mt * (p1.y - p0.y) + 6 * mt * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y),
  };
}

export function getSfxCurveSvgPath(points: [Point, Point, Point, Point]): string {
  const [p0, p1, p2, p3] = points;
  return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;
}

function getRampFactor(item: SfxItem, normIndex: number): number {
  const s = Math.max(0.25, item.rampStrength);
  switch (item.sizeRamp) {
    case 'small-to-large':
      return 1 / Math.sqrt(s) + (Math.sqrt(s) - 1 / Math.sqrt(s)) * normIndex;
    case 'large-to-small':
      return Math.sqrt(s) - (Math.sqrt(s) - 1 / Math.sqrt(s)) * normIndex;
    case 'arch': {
      const bell = Math.sin(normIndex * Math.PI);
      return 0.75 + bell * (s - 0.5) * 0.75;
    }
    case 'valley': {
      const dip = Math.sin(normIndex * Math.PI);
      return 1.25 - dip * Math.min(0.6, (s - 0.5) * 0.45);
    }
    case 'uniform':
    default:
      return 1;
  }
}

export function layoutSfxGlyphs(item: SfxItem): PlacedGlyph[] {
  const chars = Array.from(item.text || '');
  if (chars.length === 0) return [];

  const [p0, p1, p2, p3] = item.curvePoints;
  const SAMPLES = 200;
  const table: Array<{ t: number; s: number; pt: Point }> = [];
  let accum = 0;
  let prev = p0;
  table.push({ t: 0, s: 0, pt: p0 });
  for (let i = 1; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const pt = cubicBezier(p0, p1, p2, p3, t);
    accum += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    table.push({ t, s: accum, pt });
    prev = pt;
  }
  const totalLen = Math.max(1, accum);

  const sampleAtArcLen = (targetS: number): { pt: Point; angleDeg: number } => {
    const clamped = Math.max(0, Math.min(totalLen, targetS));
    let lo = 0;
    let hi = table.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (table[mid].s < clamped) lo = mid + 1;
      else hi = mid;
    }
    const idx = Math.max(1, lo);
    const a = table[idx - 1];
    const b = table[idx];
    const span = Math.max(1e-6, b.s - a.s);
    const frac = (clamped - a.s) / span;
    const t = a.t + (b.t - a.t) * frac;
    const pt = cubicBezier(p0, p1, p2, p3, t);
    const tan = cubicBezierTangent(p0, p1, p2, p3, t);
    const angleDeg = (Math.atan2(tan.y, tan.x) * 180) / Math.PI;
    return { pt, angleDeg };
  };

  // Precompute font size per character so spacing adapts naturally to ramped sizes
  const sizes = chars.map((ch, i) => {
    const norm = chars.length === 1 ? 0.5 : i / (chars.length - 1);
    const ramp = getRampFactor(item, norm);
    const override = item.charOverrides?.[i];
    const scale = override?.scale ?? 1;
    const spaceShrink = ch === ' ' ? 0.55 : 1;
    return {
      fontSize: Math.max(18, item.baseFontSize * ramp * scale),
      weight: Math.max(18, item.baseFontSize * ramp * scale) * spaceShrink,
    };
  });

  const positionsS: number[] = [];

  if (chars.length === 1) {
    positionsS.push(totalLen * 0.5);
  } else if (item.spacingMode === 'auto') {
    // Auto-fill along curve length (with small padding at ends) adjusted by manualSpacing tweak
    const totalWeight = sizes.reduce((sum, x) => sum + x.weight, 0);
    const pad = Math.min(totalLen * 0.08, sizes[0].fontSize * 0.45);
    const usable = Math.max(10, totalLen - pad * 2);
    const spreadFactor = Math.max(0.25, 1 + item.manualSpacing * 0.6);
    const centerS = totalLen / 2;

    let running = 0;
    for (let i = 0; i < chars.length; i++) {
      const centerWeight = running + sizes[i].weight * 0.5;
      running += sizes[i].weight;
      const frac = centerWeight / totalWeight; // 0..1
      const rawS = pad + frac * usable;
      positionsS.push(centerS + (rawS - centerS) * spreadFactor);
    }
  } else {
    // Manual fixed advance based on glyph size + manualSpacing
    const stepMultiplier = Math.max(0.35, 0.78 + item.manualSpacing * 0.55);
    const advances = sizes.map((x) => x.fontSize * stepMultiplier);
    const totalRun = advances.reduce((a, b) => a + b, 0);
    let cursor = Math.max(0, (totalLen - totalRun) / 2);
    for (let i = 0; i < chars.length; i++) {
      positionsS.push(cursor + advances[i] * 0.5);
      cursor += advances[i];
    }
  }

  return chars.map((ch, i) => {
    const { pt, angleDeg } = sampleAtArcLen(positionsS[i]);
    const override = item.charOverrides?.[i];
    const baseAngle = item.followCurveRotation ? angleDeg : 0;
    const rad = ((baseAngle - 90) * Math.PI) / 180;
    const dy = override?.dy ?? 0;
    return {
      index: i,
      char: ch,
      x: pt.x + Math.cos(rad) * dy,
      y: pt.y + Math.sin(rad) * dy,
      angleDeg: baseAngle + (override?.rotation ?? 0),
      fontSize: sizes[i].fontSize,
    };
  });
}

export const SFX_STYLE_PRESETS: Array<{
  id: SfxStylePreset;
  label: string;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  outerStrokeColor: string;
  outerStrokeWidth: number;
  skewX: number;
}> = [
  {
    id: 'white-black-outline',
    label: 'White + Black Outline',
    fillColor: '#ffffff',
    strokeColor: '#111111',
    strokeWidth: 20,
    outerStrokeColor: '#111111',
    outerStrokeWidth: 0,
    skewX: -6,
  },
  {
    id: 'black-white-outline',
    label: 'Black + White Outline',
    fillColor: '#111111',
    strokeColor: '#ffffff',
    strokeWidth: 22,
    outerStrokeColor: '#111111',
    outerStrokeWidth: 0,
    skewX: -6,
  },
  {
    id: 'double-outline',
    label: 'Double Outline',
    fillColor: '#111111',
    strokeColor: '#ffffff',
    strokeWidth: 20,
    outerStrokeColor: '#111111',
    outerStrokeWidth: 34,
    skewX: -8,
  },
  {
    id: 'solid-black',
    label: 'Solid Black',
    fillColor: '#111111',
    strokeColor: '#111111',
    strokeWidth: 0,
    outerStrokeColor: '#111111',
    outerStrokeWidth: 0,
    skewX: 0,
  },
  {
    id: 'slant-impact',
    label: 'Slant Impact',
    fillColor: '#ffffff',
    strokeColor: '#111111',
    strokeWidth: 26,
    outerStrokeColor: '#ffffff',
    outerStrokeWidth: 38,
    skewX: -18,
  },
];
