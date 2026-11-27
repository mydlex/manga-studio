import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  Panel,
  Point,
  ProjectSettings,
  UNITS_PER_MM,
  uid,
} from '../types';

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export function getPanelBBox(panel: Panel): BBox {
  if (panel.shape === 'ellipse' && panel.ellipse) {
    const { cx, cy, rx, ry } = panel.ellipse;
    return {
      minX: cx - rx,
      minY: cy - ry,
      maxX: cx + rx,
      maxY: cy + ry,
      width: rx * 2,
      height: ry * 2,
      cx,
      cy,
    };
  }
  const pts = panel.points || [];
  if (pts.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

export function polygonArea(points: Point[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i].x * points[j].y - points[j].x * points[i].y;
  }
  return Math.abs(area) / 2;
}

export function pointInPolygon(pt: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPanel(pt: Point, panel: Panel): boolean {
  if (panel.shape === 'ellipse' && panel.ellipse) {
    const { cx, cy, rx, ry } = panel.ellipse;
    if (rx <= 0 || ry <= 0) return false;
    const dx = (pt.x - cx) / rx;
    const dy = (pt.y - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }
  if (panel.points && panel.points.length >= 3) {
    return pointInPolygon(pt, panel.points);
  }
  return false;
}

export function findPanelAtPoint(pt: Point, panels: Panel[]): Panel | null {
  // Check top-most panel first
  for (let i = panels.length - 1; i >= 0; i--) {
    if (pointInPanel(pt, panels[i])) return panels[i];
  }
  return null;
}

export function panelToSvgPath(panel: Panel): string {
  if (panel.shape === 'ellipse' && panel.ellipse) {
    const { cx, cy, rx, ry } = panel.ellipse;
    return `M ${cx - rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx + rx} ${cy} A ${rx} ${ry} 0 1 0 ${cx - rx} ${cy} Z`;
  }
  const pts = panel.points || [];
  if (pts.length === 0) return '';
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') + ' Z';
}

/**
 * Clips a polygon against the half-plane: dot(P - origin, normal) >= 0
 */
function clipPolygonHalfPlane(polygon: Point[], origin: Point, normal: Point): Point[] {
  if (polygon.length < 3) return [];
  const out: Point[] = [];
  const signedDist = (p: Point) => (p.x - origin.x) * normal.x + (p.y - origin.y) * normal.y;

  for (let i = 0; i < polygon.length; i++) {
    const curr = polygon[i];
    const prev = polygon[(i + polygon.length - 1) % polygon.length];
    const dCurr = signedDist(curr);
    const dPrev = signedDist(prev);
    const currIn = dCurr >= -1e-6;
    const prevIn = dPrev >= -1e-6;

    if (currIn !== prevIn) {
      const t = dPrev / (dPrev - dCurr);
      out.push({
        x: prev.x + t * (curr.x - prev.x),
        y: prev.y + t * (curr.y - prev.y),
      });
    }
    if (currIn) {
      out.push(curr);
    }
  }
  return cleanPolygon(out);
}

function cleanPolygon(pts: Point[]): Point[] {
  const cleaned: Point[] = [];
  for (const p of pts) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.5) {
      cleaned.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    }
  }
  if (
    cleaned.length > 1 &&
    Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x, cleaned[0].y - cleaned[cleaned.length - 1].y) <= 0.5
  ) {
    cleaned.pop();
  }
  return cleaned;
}

function segmentsIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const d1 = cross(a1, a2, b1);
  const d2 = cross(a1, a2, b2);
  const d3 = cross(b1, b2, a1);
  const d4 = cross(b1, b2, a2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function cutSegmentTouchesPolygon(a: Point, b: Point, poly: Point[]): boolean {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return true;
  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i];
    const p2 = poly[(i + 1) % poly.length];
    if (segmentsIntersect(a, b, p1, p2)) return true;
  }
  return false;
}

export function nextPanelName(existingPanels: Panel[]): string {
  const used = new Set(existingPanels.map((p) => p.name.trim()));
  let n = 1;
  while (used.has(`Panel ${n}`)) n++;
  return `Panel ${n}`;
}

export function buildCustomGridPanels(
  rows: number,
  cols: number,
  settings: ProjectSettings
): Panel[] {
  const rCount = Math.max(1, Math.min(10, Math.round(rows)));
  const cCount = Math.max(1, Math.min(8, Math.round(cols)));
  const m = settings.marginMm * UNITS_PER_MM;
  const g = settings.defaultGutterMm * UNITS_PER_MM;
  const st = settings.defaultPanelStrokeMm * UNITS_PER_MM;
  const w = (PAGE_WIDTH - 2 * m - (cCount - 1) * g) / cCount;
  const h = (PAGE_HEIGHT - 2 * m - (rCount - 1) * g) / rCount;
  const out: Panel[] = [];
  let idx = 1;
  for (let r = 0; r < rCount; r++) {
    for (let c = 0; c < cCount; c++) {
      const x1 = m + c * (w + g);
      const y1 = m + r * (h + g);
      out.push(makeRectPanel(`Panel ${idx++}`, x1, y1, x1 + w, y1 + h, st));
    }
  }
  return out;
}

/**
 * Slices a polygon panel along segment A->B with a parallel gutter gap.
 * Returns [panelA, panelB] if the cut divides the panel into two valid pieces, else null.
 */
export function splitPolygonPanel(
  panel: Panel,
  cutStart: Point,
  cutEnd: Point,
  gutterUnits: number,
  newPanelName?: string
): [Panel, Panel] | null {
  if (panel.shape !== 'polygon' || !panel.points || panel.points.length < 3) return null;

  const dx = cutEnd.x - cutStart.x;
  const dy = cutEnd.y - cutStart.y;
  const len = Math.hypot(dx, dy);
  if (len < 15) return null;

  // Ensure the finite cut stroke actually intersects or enters this panel
  if (!cutSegmentTouchesPolygon(cutStart, cutEnd, panel.points)) return null;

  // Unit normal perpendicular to cut line
  const nx = -dy / len;
  const ny = dx / len;
  const halfGap = gutterUnits / 2;

  const originA: Point = { x: cutStart.x + nx * halfGap, y: cutStart.y + ny * halfGap };
  const originB: Point = { x: cutStart.x - nx * halfGap, y: cutStart.y - ny * halfGap };

  const polyA = clipPolygonHalfPlane(panel.points, originA, { x: nx, y: ny });
  const polyB = clipPolygonHalfPlane(panel.points, originB, { x: -nx, y: -ny });

  // Require both sides to have meaningful area (> ~15mm x 15mm)
  if (polyA.length < 3 || polyB.length < 3) return null;
  if (polygonArea(polyA) < 4000 || polygonArea(polyB) < 4000) return null;

  const panelA: Panel = {
    ...panel,
    id: panel.id, // keep original id on piece A so clipped items remain attached
    points: polyA,
  };
  const panelB: Panel = {
    ...panel,
    id: uid('panel'),
    name: newPanelName || `${panel.name} B`,
    points: polyB,
  };
  return [panelA, panelB];
}

export interface PageLayoutPreset {
  id: string;
  name: string;
  description: string;
  build: (settings: ProjectSettings) => Panel[];
}

function makeRectPanel(
  name: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeWidth: number
): Panel {
  return {
    id: uid('panel'),
    name,
    shape: 'polygon',
    points: [
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
    ],
    fill: '#ffffff',
    stroke: '#111111',
    strokeWidth,
    showBorder: true,
  };
}

export const PAGE_LAYOUT_PRESETS: PageLayoutPreset[] = [
  {
    id: 'single',
    name: '1 Full Frame',
    description: 'Single frame ready for knife slicing',
    build: (s) => {
      const m = s.marginMm * UNITS_PER_MM;
      const st = s.defaultPanelStrokeMm * UNITS_PER_MM;
      return [makeRectPanel('Panel 1', m, m, PAGE_WIDTH - m, PAGE_HEIGHT - m, st)];
    },
  },
  {
    id: 'two-rows',
    name: '2 Horizontal',
    description: 'Top & bottom split',
    build: (s) => {
      const m = s.marginMm * UNITS_PER_MM;
      const g = s.defaultGutterMm * UNITS_PER_MM;
      const st = s.defaultPanelStrokeMm * UNITS_PER_MM;
      const midY = PAGE_HEIGHT / 2;
      return [
        makeRectPanel('Panel 1', m, m, PAGE_WIDTH - m, midY - g / 2, st),
        makeRectPanel('Panel 2', m, midY + g / 2, PAGE_WIDTH - m, PAGE_HEIGHT - m, st),
      ];
    },
  },
  {
    id: 'three-tiers',
    name: '3 Tiers',
    description: '3 classic horizontal manga rows',
    build: (s) => {
      const m = s.marginMm * UNITS_PER_MM;
      const g = s.defaultGutterMm * UNITS_PER_MM;
      const st = s.defaultPanelStrokeMm * UNITS_PER_MM;
      const h = (PAGE_HEIGHT - 2 * m - 2 * g) / 3;
      return [0, 1, 2].map((i) =>
        makeRectPanel(`Panel ${i + 1}`, m, m + i * (h + g), PAGE_WIDTH - m, m + i * (h + g) + h, st)
      );
    },
  },
  {
    id: 'grid-2x2',
    name: '4 Grid (2×2)',
    description: 'Balanced 2 by 2 grid',
    build: (s) => {
      const m = s.marginMm * UNITS_PER_MM;
      const g = s.defaultGutterMm * UNITS_PER_MM;
      const st = s.defaultPanelStrokeMm * UNITS_PER_MM;
      const w = (PAGE_WIDTH - 2 * m - g) / 2;
      const h = (PAGE_HEIGHT - 2 * m - g) / 2;
      return [
        makeRectPanel('Panel 1', m, m, m + w, m + h, st),
        makeRectPanel('Panel 2', m + w + g, m, PAGE_WIDTH - m, m + h, st),
        makeRectPanel('Panel 3', m, m + h + g, m + w, PAGE_HEIGHT - m, st),
        makeRectPanel('Panel 4', m + w + g, m + h + g, PAGE_WIDTH - m, PAGE_HEIGHT - m, st),
      ];
    },
  },
  {
    id: 'manga-5-dynamic',
    name: '5 Manga Action',
    description: 'Wide top, split mid, angled bottom',
    build: (s) => {
      const m = s.marginMm * UNITS_PER_MM;
      const g = s.defaultGutterMm * UNITS_PER_MM;
      const st = s.defaultPanelStrokeMm * UNITS_PER_MM;
      const innerW = PAGE_WIDTH - 2 * m;
      const innerH = PAGE_HEIGHT - 2 * m;
      const r1End = m + innerH * 0.3;
      const r2Start = r1End + g;
      const r2End = m + innerH * 0.64;
      const r3Start = r2End + g;
      const midX = m + innerW * 0.56;
      const slantTop = m + innerW * 0.48;
      const slantBot = m + innerW * 0.38;
      return [
        makeRectPanel('Panel 1', m, m, PAGE_WIDTH - m, r1End, st),
        makeRectPanel('Panel 2', m, r2Start, midX - g / 2, r2End, st),
        makeRectPanel('Panel 3', midX + g / 2, r2Start, PAGE_WIDTH - m, r2End, st),
        {
          id: uid('panel'),
          name: 'Panel 4',
          shape: 'polygon',
          points: [
            { x: m, y: r3Start },
            { x: slantTop - g / 2, y: r3Start },
            { x: slantBot - g / 2, y: PAGE_HEIGHT - m },
            { x: m, y: PAGE_HEIGHT - m },
          ],
          fill: '#ffffff',
          stroke: '#111111',
          strokeWidth: st,
          showBorder: true,
        },
        {
          id: uid('panel'),
          name: 'Panel 5',
          shape: 'polygon',
          points: [
            { x: slantTop + g / 2, y: r3Start },
            { x: PAGE_WIDTH - m, y: r3Start },
            { x: PAGE_WIDTH - m, y: PAGE_HEIGHT - m },
            { x: slantBot + g / 2, y: PAGE_HEIGHT - m },
          ],
          fill: '#ffffff',
          stroke: '#111111',
          strokeWidth: st,
          showBorder: true,
        },
      ];
    },
  },
  {
    id: 'grid-3x2',
    name: '6 Classic (3×2)',
    description: '3 rows × 2 columns',
    build: (s) => {
      const m = s.marginMm * UNITS_PER_MM;
      const g = s.defaultGutterMm * UNITS_PER_MM;
      const st = s.defaultPanelStrokeMm * UNITS_PER_MM;
      const w = (PAGE_WIDTH - 2 * m - g) / 2;
      const h = (PAGE_HEIGHT - 2 * m - 2 * g) / 3;
      const out: Panel[] = [];
      let n = 1;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 2; c++) {
          out.push(
            makeRectPanel(
              `Panel ${n++}`,
              m + c * (w + g),
              m + r * (h + g),
              m + c * (w + g) + w,
              m + r * (h + g) + h,
              st
            )
          );
        }
      }
      return out;
    },
  },
  {
    id: 'empty',
    name: 'Blank (No Panels)',
    description: 'Clear panels for cover / title page',
    build: () => [],
  },
];
