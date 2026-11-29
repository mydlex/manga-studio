import React, { useEffect, useRef, useState } from 'react';
import {
  BubbleItem,
  BubbleStyle,
  CanvasItem,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  Page,
  Panel,
  Point,
  ProjectSettings,
  SfxItem,
  ToolMode,
  UNITS_PER_MM,
  uid,
} from '../types';
import {
  findPanelAtPoint,
  getPanelBBox,
  nextPanelName,
  panelToSvgPath,
  splitPolygonPanel,
} from '../utils/geometry';
import { getDefaultTailControl } from '../utils/bubbles';
import { getSfxCurveSvgPath } from '../utils/sfx';
import { PageSvgContent } from './PageSvgContent';

export type PresetDragPayload =
  | { kind: 'bubble'; style: BubbleStyle }
  | { kind: 'manpu'; presetId: string }
  | { kind: 'custom-manpu'; assetId: string }
  | { kind: 'text' }
  | { kind: 'sfx' };

export const PRESET_DRAG_MIME = 'application/x-manga-preset';

interface SnapGuide {
  axis: 'x' | 'y';
  pos: number;
  color: string;
}

interface LinkedEdge {
  panelId: string;
  idxA: number;
  idxB: number;
  origA: Point;
  origB: Point;
}

interface ContextMenuState {
  x: number;
  y: number;
  pagePt: Point;
  target:
    | { kind: 'item'; item: CanvasItem }
    | { kind: 'panel'; panel: Panel }
    | { kind: 'canvas' };
}

interface MangaCanvasProps {
  page: Page;
  pageIndex: number;
  settings: ProjectSettings;
  toolMode: ToolMode;
  linkNeighborEdges: boolean;
  pickPanelPrompt?: string | null;
  showMargins: boolean;
  zoom: number;
  setZoom: (z: number) => void;
  selectedItemIds: string[];
  selectedPanelId: string | null;
  selectedVertexIndex: number | null;
  selectedSfxCharIndex: number | null;
  onSelectItems: (ids: string[]) => void;
  onSelectPanel: (id: string | null) => void;
  onSelectVertex: (idx: number | null) => void;
  onSelectSfxChar: (idx: number | null) => void;
  onPickPanel: (panelId: string) => void;
  onCancelPickPanel: () => void;
  onUpdatePage: (updater: (page: Page) => Page, commitHistory?: boolean) => void;
  onDropImages: (files: File[], targetPanelId: string | null, dropPoint: Point) => void;
  onDropPreset: (payload: PresetDragPayload, dropPoint: Point) => void;
  onRequestInlineEdit: (item: CanvasItem) => void;
  hasClipboard: boolean;
  clipboardCount: number;
  onContextCopyItems: (ids: string[]) => void;
  onContextPasteItems: (atPoint: Point) => void;
  onContextDuplicateItems: (ids: string[]) => void;
  onContextDeleteItems: (ids: string[]) => void;
  onContextReorderItem: (id: string, dir: 'front' | 'back') => void;
  onContextSmartClip: (ids: string[]) => void;
  onContextPickPanel: (ids: string[]) => void;
  onContextUnclip: (ids: string[]) => void;
  onContextRestoreAspect: (id: string) => void;
  onContextDeletePanel: (id: string) => void;
  onContextReorderPanel: (id: string, dir: -1 | 1) => void;
  onToolFinish?: () => void;
}

type DragAction =
  | {
      kind: 'move-items';
      startMouse: Point;
      origPositions: Array<{ id: string; x: number; y: number }>;
      primaryItem: CanvasItem | null;
      moved: boolean;
    }
  | {
      kind: 'marquee';
      start: Point;
      current: Point;
      additive: boolean;
      clickedPanelId: string | null;
    }
  | {
      kind: 'resize-item';
      itemId: string;
      handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
      startMouse: Point;
      origItem: CanvasItem;
    }
  | {
      kind: 'rotate-item';
      itemId: string;
      center: Point;
      startAngle: number;
      origRotation: number;
    }
  | {
      kind: 'drag-tail';
      itemId: string;
      origItem: BubbleItem;
    }
  | {
      kind: 'drag-tail-ctrl';
      itemId: string;
      origItem: BubbleItem;
    }
  | {
      kind: 'drag-sfx-pt';
      itemId: string;
      ptIndex: 0 | 1 | 2 | 3;
      origItem: SfxItem;
    }
  | {
      kind: 'drag-panel-vertex';
      panelId: string;
      vertexIndex: number;
    }
  | {
      kind: 'drag-panel-edge';
      panelId: string;
      idxA: number;
      idxB: number;
      startMouse: Point;
      origA: Point;
      origB: Point;
      linkedEdges: LinkedEdge[];
    }
  | {
      kind: 'move-panel';
      panelId: string;
      startMouse: Point;
      origPanel: Panel;
    }
  | {
      kind: 'resize-ellipse';
      panelId: string;
      handle: 'e' | 'w' | 'n' | 's';
      origEllipse: { cx: number; cy: number; rx: number; ry: number };
    }
  | {
      kind: 'knife';
      start: Point;
      current: Point;
    }
  | {
      kind: 'draw-rect';
      start: Point;
      current: Point;
    }
  | {
      kind: 'draw-ellipse';
      start: Point;
      current: Point;
    }
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      origPanX: number;
      origPanY: number;
    };

function rotateVec(x: number, y: number, deg: number): Point {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: x * c - y * s, y: x * s + y * c };
}

function snapCutEnd(start: Point, end: Point, shiftKey: boolean): Point {
  if (!shiftKey) return end;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return end;
  const angle = Math.atan2(dy, dx);
  const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: start.x + Math.cos(snapped) * len,
    y: start.y + Math.sin(snapped) * len,
  };
}

function findNearestTarget(val: number, targets: number[], threshold: number): number | null {
  let best: number | null = null;
  let bestDist = threshold;
  for (const t of targets) {
    const d = Math.abs(val - t);
    if (d <= bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

/**
 * Finds edges on neighboring polygon panels that run parallel to (a -> b) across a gutter gap
 * so resizing one side automatically keeps the neighbor's gap intact!
 */
function findLinkedNeighborEdges(
  panels: Panel[],
  sourcePanelId: string,
  a: Point,
  b: Point,
  maxGapUnits: number
): LinkedEdge[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 10) return [];
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const projA = a.x * ux + a.y * uy;
  const projB = b.x * ux + b.y * uy;
  const minProj = Math.min(projA, projB);
  const maxProj = Math.max(projA, projB);

  const linked: LinkedEdge[] = [];
  for (const other of panels) {
    if (other.id === sourcePanelId || other.shape !== 'polygon' || !other.points) continue;
    const pts = other.points;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const c = pts[i];
      const d = pts[j];
      const odx = d.x - c.x;
      const ody = d.y - c.y;
      const olen = Math.hypot(odx, ody);
      if (olen < 10) continue;
      const oux = odx / olen;
      const ouy = ody / olen;

      // Parallel check
      if (Math.abs(ux * oux + uy * ouy) < 0.96) continue;

      // Perpendicular distance check (within gutter range)
      const perpC = Math.abs((c.x - a.x) * nx + (c.y - a.y) * ny);
      const perpD = Math.abs((d.x - a.x) * nx + (d.y - a.y) * ny);
      if (perpC > maxGapUnits || perpD > maxGapUnits) continue;

      // Overlap along edge direction check
      const pC = c.x * ux + c.y * uy;
      const pD = d.x * ux + d.y * uy;
      const oMin = Math.min(pC, pD);
      const oMax = Math.max(pC, pD);
      const overlap = Math.min(maxProj, oMax) - Math.max(minProj, oMin);
      if (overlap < 25) continue;

      linked.push({
        panelId: other.id,
        idxA: i,
        idxB: j,
        origA: { ...c },
        origB: { ...d },
      });
    }
  }
  return linked;
}

export const MangaCanvas: React.FC<MangaCanvasProps> = ({
  page,
  pageIndex,
  settings,
  toolMode,
  linkNeighborEdges,
  pickPanelPrompt,
  showMargins,
  zoom,
  setZoom,
  selectedItemIds,
  selectedPanelId,
  selectedVertexIndex,
  selectedSfxCharIndex,
  onSelectItems,
  onSelectPanel,
  onSelectVertex,
  onSelectSfxChar,
  onPickPanel,
  onCancelPickPanel,
  onUpdatePage,
  onDropImages,
  onDropPreset,
  onRequestInlineEdit,
  hasClipboard,
  clipboardCount,
  onContextCopyItems,
  onContextPasteItems,
  onContextDuplicateItems,
  onContextDeleteItems,
  onContextReorderItem,
  onContextSmartClip,
  onContextPickPanel,
  onContextUnclip,
  onContextRestoreAspect,
  onContextDeletePanel,
  onContextReorderPanel,
  onToolFinish,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [drag, setDrag] = useState<DragAction | null>(null);
  const [polyDraft, setPolyDraft] = useState<Point[]>([]);
  const [polyHover, setPolyHover] = useState<Point | null>(null);
  const [hoverPickPanelId, setHoverPickPanelId] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [altPressed, setAltPressed] = useState(false);
  const [ctrlPressed, setCtrlPressed] = useState(false);

  const latestPageRef = useRef(page);
  latestPageRef.current = page;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;

  // Non-passive wheel listener: Scroll ALWAYS zooms canvas (and blocks Ctrl+Scroll browser zoom)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const curZoom = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = Math.max(0.18, Math.min(2.8, Number((curZoom * factor).toFixed(3))));
      if (nextZoom === curZoom) return;

      const rect = el.getBoundingClientRect();
      const mx = e.clientX - (rect.left + rect.width / 2);
      const my = e.clientY - (rect.top + rect.height / 2);
      const ratio = nextZoom / curZoom;
      const curPan = panRef.current;
      setPan({
        x: Math.round(mx - (mx - curPan.x) * ratio),
        y: Math.round(my - (my - curPan.y) * ratio),
      });
      setZoom(nextZoom);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltPressed(true);
      if (e.key === 'Control' || e.key === 'Meta') setCtrlPressed(true);
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
      }
      if (e.key === 'Escape') {
        setPolyDraft([]);
        setDrag(null);
        setSnapGuides([]);
        setContextMenu(null);
        if (toolMode === 'pick-panel') onCancelPickPanel();
      }
      if (e.key === 'Enter' && toolMode === 'draw-polygon' && polyDraft.length >= 3) {
        finishPolygonDraft(polyDraft);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') setAltPressed(false);
      if (e.key === 'Control' || e.key === 'Meta') setCtrlPressed(false);
      if (e.code === 'Space') setSpacePressed(false);
    };
    const onBlur = () => {
      setAltPressed(false);
      setCtrlPressed(false);
      setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [toolMode, polyDraft, onCancelPickPanel]);

  useEffect(() => {
    if (toolMode !== 'draw-polygon' && polyDraft.length > 0) setPolyDraft([]);
    if (toolMode !== 'pick-panel') setHoverPickPanelId(null);
  }, [toolMode]);

  function isTypingTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  }

  function clientToPage(clientX: number, clientY: number): Point {
    const svg = svgRef.current;
    if (!svg) return { x: PAGE_WIDTH / 2, y: PAGE_HEIGHT / 2 };
    const rect = svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * PAGE_WIDTH;
    const y = ((clientY - rect.top) / rect.height) * PAGE_HEIGHT;
    return { x, y };
  }

  function finishPolygonDraft(points: Point[]) {
    if (points.length < 3) return;
    const newPanel: Panel = {
      id: uid('panel'),
      name: nextPanelName(latestPageRef.current.panels),
      shape: 'polygon',
      points: points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      fill: '#ffffff',
      stroke: settings.defaultPanelStrokeColor || '#111111',
      strokeWidth: settings.defaultPanelStrokeMm * UNITS_PER_MM,
      showBorder: true,
    };
    onUpdatePage((p) => ({ ...p, panels: [...p.panels, newPanel] }), true);
    onSelectPanel(newPanel.id);
    onSelectItems([]);
    onSelectVertex(null);
    setPolyDraft([]);
    onToolFinish?.();
  }

  function collectPanelSnapTargets(excludePanelIds: Set<string>, excludeVertexIdx?: number) {
    const margin = settings.marginMm * UNITS_PER_MM;
    const xs = [0, margin, PAGE_WIDTH / 2, PAGE_WIDTH - margin, PAGE_WIDTH];
    const ys = [0, margin, PAGE_HEIGHT / 2, PAGE_HEIGHT - margin, PAGE_HEIGHT];

    for (const p of latestPageRef.current.panels) {
      if (p.shape === 'polygon' && p.points) {
        p.points.forEach((v, idx) => {
          if (excludePanelIds.has(p.id) && (excludeVertexIdx === undefined || idx === excludeVertexIdx)) {
            return;
          }
          xs.push(v.x);
          ys.push(v.y);
        });
      } else if (p.shape === 'ellipse' && p.ellipse) {
        if (excludePanelIds.has(p.id)) continue;
        xs.push(p.ellipse.cx - p.ellipse.rx, p.ellipse.cx, p.ellipse.cx + p.ellipse.rx);
        ys.push(p.ellipse.cy - p.ellipse.ry, p.ellipse.cy, p.ellipse.cy + p.ellipse.ry);
      }
    }
    return { xs, ys };
  }

  const startPan = (e: React.PointerEvent) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setDrag({
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    });
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (contextMenu) setContextMenu(null);
    if (e.button === 1 || spacePressed || toolMode === 'pan') {
      e.preventDefault();
      startPan(e);
    }
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag?.kind === 'pan') {
      setPan({
        x: drag.origPanX + (e.clientX - drag.startClientX),
        y: drag.origPanY + (e.clientY - drag.startClientY),
      });
    }
  };

  const handleViewportPointerUp = () => {
    if (drag?.kind === 'pan') setDrag(null);
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (toolMode !== 'select') return;
    const pt = clientToPage(e.clientX, e.clientY);

    // Check if right-clicked an item (skip locked items unless holding Ctrl)
    const hitItem = [...page.items]
      .reverse()
      .find((it) => {
        if (!it.visible) return false;
        if (it.locked && !(e.ctrlKey || e.metaKey)) return false;
        const hw = it.type === 'sfx' ? 280 : it.width / 2;
        const hh = it.type === 'sfx' ? 120 : it.height / 2;
        return Math.abs(pt.x - it.x) <= hw && Math.abs(pt.y - it.y) <= hh;
      });

    if (hitItem) {
      if (!selectedItemIds.includes(hitItem.id)) {
        onSelectItems([hitItem.id]);
        onSelectPanel(null);
      }
      setContextMenu({ x: e.clientX, y: e.clientY, pagePt: pt, target: { kind: 'item', item: hitItem } });
      return;
    }

    const hitPanel = findPanelAtPoint(pt, page.panels);
    if (hitPanel) {
      onSelectPanel(hitPanel.id);
      onSelectItems([]);
      setContextMenu({ x: e.clientX, y: e.clientY, pagePt: pt, target: { kind: 'panel', panel: hitPanel } });
      return;
    }

    if (hasClipboard) {
      setContextMenu({ x: e.clientX, y: e.clientY, pagePt: pt, target: { kind: 'canvas' } });
      return;
    }

    setContextMenu(null);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (contextMenu) setContextMenu(null);
    if (e.button === 1 || spacePressed || toolMode === 'pan') {
      e.preventDefault();
      startPan(e);
      return;
    }
    if (e.button === 2) return;

    const pt = clientToPage(e.clientX, e.clientY);

    if (toolMode === 'pick-panel') {
      const hit = findPanelAtPoint(pt, page.panels);
      if (hit) onPickPanel(hit.id);
      return;
    }

    if (toolMode === 'knife') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'knife', start: pt, current: pt });
      return;
    }

    if (toolMode === 'draw-rect') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'draw-rect', start: pt, current: pt });
      return;
    }

    if (toolMode === 'draw-ellipse') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: 'draw-ellipse', start: pt, current: pt });
      return;
    }

    if (toolMode === 'draw-polygon') {
      if (polyDraft.length >= 3) {
        const first = polyDraft[0];
        if (Math.hypot(pt.x - first.x, pt.y - first.y) < 35 / Math.max(0.3, zoom)) {
          finishPolygonDraft(polyDraft);
          return;
        }
      }
      setPolyDraft((prev) => [...prev, pt]);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'marquee',
      start: pt,
      current: pt,
      additive: e.shiftKey,
      clickedPanelId: null,
    });
  };

  const handlePanelPointerDown = (e: React.PointerEvent, panel: Panel) => {
    if (e.button === 1 || spacePressed || toolMode === 'pan') return;
    if (e.button === 2) return;
    if (toolMode === 'pick-panel') {
      onPickPanel(panel.id);
      return;
    }
    if (toolMode !== 'select') return;

    const pt = clientToPage(e.clientX, e.clientY);
    svgRef.current?.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'marquee',
      start: pt,
      current: pt,
      additive: e.shiftKey,
      clickedPanelId: panel.id,
    });
  };

  const startMovingItems = (e: React.PointerEvent, itemIdsToMove: string[]) => {
    const movable = page.items.filter((it) => itemIdsToMove.includes(it.id) && !it.locked);
    if (movable.length === 0) return;
    const pt = clientToPage(e.clientX, e.clientY);
    svgRef.current?.setPointerCapture(e.pointerId);
    setDrag({
      kind: 'move-items',
      startMouse: pt,
      origPositions: movable.map((m) => ({ id: m.id, x: m.x, y: m.y })),
      primaryItem: movable.length === 1 ? movable[0] : null,
      moved: false,
    });
  };

  const handleItemPointerDown = (e: React.PointerEvent, item: CanvasItem) => {
    if (e.button === 1 || spacePressed || toolMode === 'pan') return;
    if (e.button === 2) return;
    if (toolMode === 'pick-panel') {
      const pt = clientToPage(e.clientX, e.clientY);
      const hit = findPanelAtPoint(pt, page.panels);
      if (hit) onPickPanel(hit.id);
      return;
    }
    if (toolMode !== 'select') return;

    onSelectPanel(null);
    onSelectVertex(null);
    if (item.type !== 'sfx') onSelectSfxChar(null);

    let nextSelected: string[];
    if (e.shiftKey) {
      if (selectedItemIds.includes(item.id)) {
        nextSelected = selectedItemIds.filter((id) => id !== item.id);
        onSelectItems(nextSelected);
        return;
      } else {
        nextSelected = [...selectedItemIds, item.id];
      }
    } else if (selectedItemIds.includes(item.id)) {
      nextSelected = selectedItemIds;
    } else {
      nextSelected = [item.id];
    }

    onSelectItems(nextSelected);
    startMovingItems(e, nextSelected);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = clientToPage(e.clientX, e.clientY);

    if (toolMode === 'draw-polygon') setPolyHover(pt);

    if (toolMode === 'pick-panel') {
      const hit = findPanelAtPoint(pt, page.panels);
      setHoverPickPanelId(hit ? hit.id : null);
      return;
    }

    if (!drag) return;

    if (drag.kind === 'pan') {
      setPan({
        x: drag.origPanX + (e.clientX - drag.startClientX),
        y: drag.origPanY + (e.clientY - drag.startClientY),
      });
      return;
    }

    if (drag.kind === 'marquee') {
      setDrag({ ...drag, current: pt });
      return;
    }

    if (drag.kind === 'knife') {
      setDrag({ ...drag, current: snapCutEnd(drag.start, pt, e.shiftKey) });
      return;
    }

    if (drag.kind === 'draw-rect' || drag.kind === 'draw-ellipse') {
      let cur = pt;
      if (e.shiftKey) {
        const dx = pt.x - drag.start.x;
        const dy = pt.y - drag.start.y;
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        cur = {
          x: drag.start.x + Math.sign(dx || 1) * size,
          y: drag.start.y + Math.sign(dy || 1) * size,
        };
      }
      setDrag({ ...drag, current: cur });
      return;
    }

    if (drag.kind === 'move-items') {
      let dx = pt.x - drag.startMouse.x;
      let dy = pt.y - drag.startMouse.y;

      if (e.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }

      const guides: SnapGuide[] = [];
      if (drag.primaryItem && !e.altKey) {
        const item = drag.primaryItem;
        const orig = drag.origPositions[0];
        const candX = orig.x + dx;
        const candY = orig.y + dy;
        const targetPanel =
          page.panels.find((p) => p.id === item.panelId) ||
          findPanelAtPoint({ x: candX, y: candY }, page.panels);

        if (targetPanel && item.type !== 'sfx') {
          const bb = getPanelBBox(targetPanel);
          const thresh = Math.max(12, 16 / Math.max(0.4, zoom));
          const halfW = item.width / 2;
          const halfH = item.height / 2;

          if (!(e.shiftKey && dx === 0)) {
            const xCandidates = [
              { edge: candX - halfW, target: bb.minX, adjust: bb.minX + halfW - orig.x },
              { edge: candX + halfW, target: bb.maxX, adjust: bb.maxX - halfW - orig.x },
              { edge: candX, target: bb.cx, adjust: bb.cx - orig.x },
              { edge: candX - halfW, target: bb.maxX, adjust: bb.maxX + halfW - orig.x },
              { edge: candX + halfW, target: bb.minX, adjust: bb.minX - halfW - orig.x },
            ];
            let bestX: (typeof xCandidates)[number] | null = null;
            let bestDist = thresh;
            for (const c of xCandidates) {
              const d = Math.abs(c.edge - c.target);
              if (d <= bestDist) {
                bestDist = d;
                bestX = c;
              }
            }
            if (bestX) {
              dx = bestX.adjust;
              guides.push({ axis: 'x', pos: bestX.target, color: '#06b6d4' });
            }
          }

          if (!(e.shiftKey && dy === 0)) {
            const yCandidates = [
              { edge: candY - halfH, target: bb.minY, adjust: bb.minY + halfH - orig.y },
              { edge: candY + halfH, target: bb.maxY, adjust: bb.maxY - halfH - orig.y },
              { edge: candY, target: bb.cy, adjust: bb.cy - orig.y },
              { edge: candY - halfH, target: bb.maxY, adjust: bb.maxY + halfH - orig.y },
              { edge: candY + halfH, target: bb.minY, adjust: bb.minY - halfH - orig.y },
            ];
            let bestY: (typeof yCandidates)[number] | null = null;
            let bestDist = thresh;
            for (const c of yCandidates) {
              const d = Math.abs(c.edge - c.target);
              if (d <= bestDist) {
                bestDist = d;
                bestY = c;
              }
            }
            if (bestY) {
              dy = bestY.adjust;
              guides.push({ axis: 'y', pos: bestY.target, color: '#06b6d4' });
            }
          }
        }
      }

      setSnapGuides(guides);
      const posMap = new Map(drag.origPositions.map((o) => [o.id, o]));
      if (!drag.moved && Math.hypot(dx, dy) > 2) {
        setDrag({ ...drag, moved: true });
      }
      onUpdatePage(
        (p) => ({
          ...p,
          items: p.items.map((it) => {
            const orig = posMap.get(it.id);
            return orig ? { ...it, x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) } : it;
          }),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'resize-item') {
      const orig = drag.origItem;
      const worldDx = pt.x - drag.startMouse.x;
      const worldDy = pt.y - drag.startMouse.y;
      const localDelta = rotateVec(worldDx, worldDy, -orig.rotation);
      const h = drag.handle;

      let left = -orig.width / 2;
      let right = orig.width / 2;
      let top = -orig.height / 2;
      let bottom = orig.height / 2;

      if (h.includes('e')) right += localDelta.x;
      if (h.includes('w')) left += localDelta.x;
      if (h.includes('s')) bottom += localDelta.y;
      if (h.includes('n')) top += localDelta.y;

      let newW = Math.max(30, right - left);
      let newH = Math.max(30, bottom - top);

      const isCorner = h.length === 2;
      const baseLock = orig.type === 'image' ? orig.aspectLocked : false;
      const lockAspect = isCorner && (e.shiftKey ? !baseLock : baseLock);

      if (lockAspect && orig.width > 0 && orig.height > 0) {
        const aspect = orig.width / orig.height;
        const scaleW = newW / orig.width;
        const scaleH = newH / orig.height;
        const scale = Math.abs(scaleW - 1) > Math.abs(scaleH - 1) ? scaleW : scaleH;
        newW = Math.max(30, orig.width * scale);
        newH = Math.max(30, newW / aspect);
        if (h.includes('w')) left = orig.width / 2 - newW;
        else right = -orig.width / 2 + newW;
        if (h.includes('n')) top = orig.height / 2 - newH;
        else bottom = -orig.height / 2 + newH;
      }

      const localShiftX = (left + right) / 2;
      const localShiftY = (top + bottom) / 2;
      const worldShift = rotateVec(localShiftX, localShiftY, orig.rotation);

      onUpdatePage(
        (p) => ({
          ...p,
          items: p.items.map((it) =>
            it.id === drag.itemId
              ? {
                  ...it,
                  x: Math.round(orig.x + worldShift.x),
                  y: Math.round(orig.y + worldShift.y),
                  width: Math.round(newW),
                  height: Math.round(newH),
                }
              : it
          ),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'rotate-item') {
      const ang = (Math.atan2(pt.y - drag.center.y, pt.x - drag.center.x) * 180) / Math.PI;
      let nextRot = drag.origRotation + (ang - drag.startAngle);
      if (e.shiftKey) nextRot = Math.round(nextRot / 15) * 15;
      onUpdatePage(
        (p) => ({
          ...p,
          items: p.items.map((it) =>
            it.id === drag.itemId ? { ...it, rotation: Math.round(nextRot * 10) / 10 } : it
          ),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'drag-tail') {
      const orig = drag.origItem;
      const rel = rotateVec(pt.x - orig.x, pt.y - orig.y, -orig.rotation);
      const sx = orig.flipX ? -1 : 1;
      const sy = orig.flipY ? -1 : 1;
      const nextTip = { x: Math.round(rel.x * sx), y: Math.round(rel.y * sy) };
      onUpdatePage(
        (p) => ({
          ...p,
          items: p.items.map((it) =>
            it.id === drag.itemId && it.type === 'bubble' ? { ...it, tailTip: nextTip } : it
          ),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'drag-tail-ctrl') {
      const orig = drag.origItem;
      const rel = rotateVec(pt.x - orig.x, pt.y - orig.y, -orig.rotation);
      const sx = orig.flipX ? -1 : 1;
      const sy = orig.flipY ? -1 : 1;
      const nextCtrl = { x: Math.round(rel.x * sx), y: Math.round(rel.y * sy) };
      onUpdatePage(
        (p) => ({
          ...p,
          items: p.items.map((it) =>
            it.id === drag.itemId && it.type === 'bubble' ? { ...it, tailControl: nextCtrl } : it
          ),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'drag-sfx-pt') {
      const orig = drag.origItem;
      const rel = rotateVec(pt.x - orig.x, pt.y - orig.y, -orig.rotation);
      const sx = orig.flipX ? -1 : 1;
      const sy = orig.flipY ? -1 : 1;
      const localPt = { x: Math.round(rel.x * sx), y: Math.round(rel.y * sy) };
      onUpdatePage(
        (p) => ({
          ...p,
          items: p.items.map((it) => {
            if (it.id !== drag.itemId || it.type !== 'sfx') return it;
            const nextPts: [Point, Point, Point, Point] = [...it.curvePoints] as [
              Point,
              Point,
              Point,
              Point,
            ];
            nextPts[drag.ptIndex] = localPt;
            return { ...it, curvePoints: nextPts };
          }),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'drag-panel-vertex') {
      let nx = pt.x;
      let ny = pt.y;
      const guides: SnapGuide[] = [];
      if (!e.altKey) {
        const thresh = Math.max(14, 18 / Math.max(0.4, zoom));
        const { xs, ys } = collectPanelSnapTargets(new Set([drag.panelId]), drag.vertexIndex);
        const snapX = findNearestTarget(nx, xs, thresh);
        const snapY = findNearestTarget(ny, ys, thresh);
        if (snapX !== null) {
          nx = snapX;
          guides.push({ axis: 'x', pos: snapX, color: '#ec4899' });
        }
        if (snapY !== null) {
          ny = snapY;
          guides.push({ axis: 'y', pos: snapY, color: '#ec4899' });
        }
      }
      setSnapGuides(guides);
      onUpdatePage(
        (p) => ({
          ...p,
          panels: p.panels.map((pan) => {
            if (pan.id !== drag.panelId || pan.shape !== 'polygon' || !pan.points) return pan;
            const next = pan.points.map((v, idx) =>
              idx === drag.vertexIndex ? { x: Math.round(nx), y: Math.round(ny) } : v
            );
            return { ...pan, points: next };
          }),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'drag-panel-edge') {
      // Free movement in ANY direction; hold Shift to lock strictly Horizontal or Vertical!
      let shiftX = pt.x - drag.startMouse.x;
      let shiftY = pt.y - drag.startMouse.y;

      if (e.shiftKey) {
        if (Math.abs(shiftX) >= Math.abs(shiftY)) shiftY = 0;
        else shiftX = 0;
      }

      const guides: SnapGuide[] = [];
      if (!e.altKey) {
        const thresh = Math.max(14, 18 / Math.max(0.4, zoom));
        const excluded = new Set([drag.panelId, ...drag.linkedEdges.map((le) => le.panelId)]);
        const { xs, ys } = collectPanelSnapTargets(excluded);

        if (!(e.shiftKey && shiftX === 0)) {
          const sA = findNearestTarget(drag.origA.x + shiftX, xs, thresh);
          const sB = findNearestTarget(drag.origB.x + shiftX, xs, thresh);
          if (sA !== null) {
            shiftX = sA - drag.origA.x;
            guides.push({ axis: 'x', pos: sA, color: '#ec4899' });
          } else if (sB !== null) {
            shiftX = sB - drag.origB.x;
            guides.push({ axis: 'x', pos: sB, color: '#ec4899' });
          }
        }
        if (!(e.shiftKey && shiftY === 0)) {
          const sA = findNearestTarget(drag.origA.y + shiftY, ys, thresh);
          const sB = findNearestTarget(drag.origB.y + shiftY, ys, thresh);
          if (sA !== null) {
            shiftY = sA - drag.origA.y;
            guides.push({ axis: 'y', pos: sA, color: '#ec4899' });
          } else if (sB !== null) {
            shiftY = sB - drag.origB.y;
            guides.push({ axis: 'y', pos: sB, color: '#ec4899' });
          }
        }
      }
      setSnapGuides(guides);

      const linkedMap = new Map<string, LinkedEdge[]>();
      for (const le of drag.linkedEdges) {
        const arr = linkedMap.get(le.panelId) || [];
        arr.push(le);
        linkedMap.set(le.panelId, arr);
      }

      onUpdatePage(
        (p) => ({
          ...p,
          panels: p.panels.map((pan) => {
            if (pan.shape !== 'polygon' || !pan.points) return pan;
            if (pan.id === drag.panelId) {
              const next = pan.points.map((v, idx) => {
                if (idx === drag.idxA) {
                  return {
                    x: Math.round(drag.origA.x + shiftX),
                    y: Math.round(drag.origA.y + shiftY),
                  };
                }
                if (idx === drag.idxB) {
                  return {
                    x: Math.round(drag.origB.x + shiftX),
                    y: Math.round(drag.origB.y + shiftY),
                  };
                }
                return v;
              });
              return { ...pan, points: next };
            }
            const linkedForThis = linkedMap.get(pan.id);
            if (linkedForThis && linkedForThis.length > 0) {
              const next = [...pan.points];
              for (const le of linkedForThis) {
                next[le.idxA] = {
                  x: Math.round(le.origA.x + shiftX),
                  y: Math.round(le.origA.y + shiftY),
                };
                next[le.idxB] = {
                  x: Math.round(le.origB.x + shiftX),
                  y: Math.round(le.origB.y + shiftY),
                };
              }
              return { ...pan, points: next };
            }
            return pan;
          }),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'move-panel') {
      let dx = Math.round(pt.x - drag.startMouse.x);
      let dy = Math.round(pt.y - drag.startMouse.y);
      if (e.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const orig = drag.origPanel;
      onUpdatePage(
        (p) => ({
          ...p,
          panels: p.panels.map((pan) => {
            if (pan.id !== drag.panelId) return pan;
            if (orig.shape === 'ellipse' && orig.ellipse) {
              return {
                ...pan,
                ellipse: { ...orig.ellipse, cx: orig.ellipse.cx + dx, cy: orig.ellipse.cy + dy },
              };
            }
            if (orig.points) {
              return {
                ...pan,
                points: orig.points.map((v) => ({ x: v.x + dx, y: v.y + dy })),
              };
            }
            return pan;
          }),
        }),
        false
      );
      return;
    }

    if (drag.kind === 'resize-ellipse') {
      const o = drag.origEllipse;
      let rx = o.rx;
      let ry = o.ry;
      if (drag.handle === 'e' || drag.handle === 'w') rx = Math.max(40, Math.abs(pt.x - o.cx));
      if (drag.handle === 'n' || drag.handle === 's') ry = Math.max(40, Math.abs(pt.y - o.cy));
      onUpdatePage(
        (p) => ({
          ...p,
          panels: p.panels.map((pan) =>
            pan.id === drag.panelId && pan.shape === 'ellipse' && pan.ellipse
              ? { ...pan, ellipse: { ...pan.ellipse, rx: Math.round(rx), ry: Math.round(ry) } }
              : pan
          ),
        }),
        false
      );
    }
  };

  const handlePointerUp = () => {
    setSnapGuides([]);
    if (!drag) return;
    const finished = drag;
    setDrag(null);

    if (finished.kind === 'marquee') {
      const dist = Math.hypot(
        finished.current.x - finished.start.x,
        finished.current.y - finished.start.y
      );
      if (dist < 10) {
        if (finished.clickedPanelId) {
          onSelectPanel(finished.clickedPanelId);
          onSelectItems([]);
          onSelectVertex(null);
          onSelectSfxChar(null);
        } else {
          onSelectItems([]);
          onSelectPanel(null);
          onSelectVertex(null);
          onSelectSfxChar(null);
        }
        return;
      }

      const x1 = Math.min(finished.start.x, finished.current.x);
      const y1 = Math.min(finished.start.y, finished.current.y);
      const x2 = Math.max(finished.start.x, finished.current.x);
      const y2 = Math.max(finished.start.y, finished.current.y);

      const hits = latestPageRef.current.items
        .filter((it) => {
          if (!it.visible || it.locked) return false;
          const iw = it.type === 'sfx' ? 240 : it.width / 2;
          const ih = it.type === 'sfx' ? 120 : it.height / 2;
          return !(it.x + iw < x1 || it.x - iw > x2 || it.y + ih < y1 || it.y - ih > y2);
        })
        .map((it) => it.id);

      const merged = finished.additive
        ? Array.from(new Set([...selectedItemIds, ...hits]))
        : hits;
      onSelectItems(merged);
      if (merged.length > 0) {
        onSelectPanel(null);
        onSelectVertex(null);
      }
      return;
    }

    if (finished.kind === 'knife') {
      const gutter = settings.defaultGutterMm * UNITS_PER_MM;
      let didSplit = false;
      onUpdatePage((p) => {
        const nextPanels: Panel[] = [];
        const workingNames = [...p.panels];
        for (const panel of p.panels) {
          const newName = nextPanelName(workingNames);
          const split = splitPolygonPanel(panel, finished.start, finished.current, gutter, newName);
          if (split) {
            didSplit = true;
            nextPanels.push(split[0], split[1]);
            workingNames.push(split[1]);
          } else {
            nextPanels.push(panel);
          }
        }
        return didSplit ? { ...p, panels: nextPanels } : p;
      }, true);
      return;
    }

    if (finished.kind === 'draw-rect') {
      const x1 = Math.min(finished.start.x, finished.current.x);
      const y1 = Math.min(finished.start.y, finished.current.y);
      const x2 = Math.max(finished.start.x, finished.current.x);
      const y2 = Math.max(finished.start.y, finished.current.y);
      if (x2 - x1 > 40 && y2 - y1 > 40) {
        const newPanel: Panel = {
          id: uid('panel'),
          name: nextPanelName(latestPageRef.current.panels),
          shape: 'polygon',
          points: [
            { x: Math.round(x1), y: Math.round(y1) },
            { x: Math.round(x2), y: Math.round(y1) },
            { x: Math.round(x2), y: Math.round(y2) },
            { x: Math.round(x1), y: Math.round(y2) },
          ],
          fill: '#ffffff',
          stroke: settings.defaultPanelStrokeColor || '#111111',
          strokeWidth: settings.defaultPanelStrokeMm * UNITS_PER_MM,
          showBorder: true,
        };
        onUpdatePage((p) => ({ ...p, panels: [...p.panels, newPanel] }), true);
        onSelectPanel(newPanel.id);
        onSelectItems([]);
        onToolFinish?.();
      }
      return;
    }

    if (finished.kind === 'draw-ellipse') {
      const x1 = Math.min(finished.start.x, finished.current.x);
      const y1 = Math.min(finished.start.y, finished.current.y);
      const x2 = Math.max(finished.start.x, finished.current.x);
      const y2 = Math.max(finished.start.y, finished.current.y);
      const rx = (x2 - x1) / 2;
      const ry = (y2 - y1) / 2;
      if (rx > 25 && ry > 25) {
        const newPanel: Panel = {
          id: uid('panel'),
          name: nextPanelName(latestPageRef.current.panels),
          shape: 'ellipse',
          ellipse: {
            cx: Math.round((x1 + x2) / 2),
            cy: Math.round((y1 + y2) / 2),
            rx: Math.round(rx),
            ry: Math.round(ry),
          },
          fill: '#ffffff',
          stroke: settings.defaultPanelStrokeColor || '#111111',
          strokeWidth: settings.defaultPanelStrokeMm * UNITS_PER_MM,
          showBorder: true,
        };
        onUpdatePage((p) => ({ ...p, panels: [...p.panels, newPanel] }), true);
        onSelectPanel(newPanel.id);
        onSelectItems([]);
        onToolFinish?.();
      }
      return;
    }

    if (finished.kind === 'move-items' && !finished.moved) return;

    if (finished.kind !== 'pan') {
      onUpdatePage((p) => p, true);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const pt = clientToPage(e.clientX, e.clientY);

    const presetRaw = e.dataTransfer.getData(PRESET_DRAG_MIME);
    if (presetRaw) {
      try {
        const payload = JSON.parse(presetRaw) as PresetDragPayload;
        onDropPreset(payload, pt);
        return;
      } catch {
        // fallback to files
      }
    }

    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    const panel = findPanelAtPoint(pt, page.panels);
    onDropImages(files, panel ? panel.id : null, pt);
  };

  const selectedItems = page.items.filter((it) => selectedItemIds.includes(it.id));
  const singleSelectedItem = selectedItems.length === 1 ? selectedItems[0] : null;
  const selectedPanel = page.panels.find((p) => p.id === selectedPanelId) || null;

  const margin = settings.marginMm * UNITS_PER_MM;
  const handleR = Math.max(11, Math.min(25, 11 / zoom));
  const strokeUi = Math.max(2, 2.5 / zoom);

  const cursorStyle =
    drag?.kind === 'pan'
      ? 'grabbing'
      : spacePressed || toolMode === 'pan'
      ? 'grab'
      : toolMode === 'pick-panel'
      ? 'pointer'
      : toolMode === 'knife' ||
        toolMode === 'draw-rect' ||
        toolMode === 'draw-ellipse' ||
        toolMode === 'draw-polygon'
      ? 'crosshair'
      : 'default';

  const displayW = Math.round(PAGE_WIDTH * 0.34 * zoom);
  const displayH = Math.round(PAGE_HEIGHT * 0.34 * zoom);

  return (
    <div
      ref={containerRef}
      className={`canvas-viewport ${isDragOver ? 'drag-over' : ''}`}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onContextMenu={handleCanvasContextMenu}
      onPointerDown={handleViewportPointerDown}
      onPointerMove={handleViewportPointerMove}
      onPointerUp={handleViewportPointerUp}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      style={{ cursor: cursorStyle }}
    >
      {toolMode === 'pick-panel' && (
        <div className="pick-panel-banner">
          <span>{pickPanelPrompt || 'Click any panel on the page to clip into it'}</span>
          <button className="btn-xs" onClick={onCancelPickPanel}>
            Cancel (Esc)
          </button>
        </div>
      )}

      <div
        className="canvas-stage"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px)`,
        }}
      >
        <div className="canvas-paper-shadow" style={{ width: displayW, height: displayH }}>
          <svg
            ref={svgRef}
            width={displayW}
            height={displayH}
            viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
            className="manga-svg"
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            <PageSvgContent
              page={page}
              pageIndex={pageIndex}
              settings={settings}
              interactive={toolMode === 'select' && !spacePressed}
              allowLockedSelect={ctrlPressed}
              selectedItemId={singleSelectedItem?.id || null}
              selectedPanelId={selectedPanelId}
              selectedSfxCharIndex={selectedSfxCharIndex}
              onPanelPointerDown={handlePanelPointerDown}
              onItemPointerDown={handleItemPointerDown}
              onItemDoubleClick={(_, item) => onRequestInlineEdit(item)}
              onSelectSfxChar={(_, _item, idx) => onSelectSfxChar(idx)}
            />

            {showMargins && (
              <g pointerEvents="none">
                <rect
                  x={margin}
                  y={margin}
                  width={PAGE_WIDTH - margin * 2}
                  height={PAGE_HEIGHT - margin * 2}
                  fill="none"
                  stroke="#06b6d4"
                  strokeWidth={strokeUi}
                  strokeDasharray={`${16 / zoom} ${10 / zoom}`}
                  opacity={0.7}
                />
                <text
                  x={margin + 12}
                  y={margin - 12}
                  fill="#0891b2"
                  fontSize={22 / Math.max(0.5, zoom)}
                  fontFamily="sans-serif"
                  opacity={0.8}
                >
                  A4 • {settings.marginMm} mm margin
                </text>
              </g>
            )}

            {/* Pick-Panel Hover Highlight Overlay */}
            {toolMode === 'pick-panel' &&
              page.panels.map((p) => {
                const isHover = hoverPickPanelId === p.id;
                const bb = getPanelBBox(p);
                return (
                  <g
                    key={`pick-${p.id}`}
                    style={{ cursor: 'pointer' }}
                    onPointerEnter={() => setHoverPickPanelId(p.id)}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (e.button === 0) onPickPanel(p.id);
                    }}
                  >
                    <path
                      d={panelToSvgPath(p)}
                      fill={isHover ? 'rgba(6, 182, 212, 0.28)' : 'rgba(59, 130, 246, 0.08)'}
                      stroke={isHover ? '#06b6d4' : '#3b82f6'}
                      strokeWidth={isHover ? strokeUi * 3 : strokeUi * 1.5}
                    />
                    <text
                      x={bb.cx}
                      y={bb.cy}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={isHover ? '#0e7490' : '#1d4ed8'}
                      fontSize={44}
                      fontWeight="bold"
                      fontFamily="sans-serif"
                      pointerEvents="none"
                    >
                      {p.name}
                    </text>
                  </g>
                );
              })}

            {/* Live Linked Neighbor Edge Highlight while dragging a panel side */}
            {drag?.kind === 'drag-panel-edge' &&
              drag.linkedEdges.map((le, idx) => {
                const p = page.panels.find((pan) => pan.id === le.panelId);
                if (!p?.points) return null;
                const pA = p.points[le.idxA];
                const pB = p.points[le.idxB];
                if (!pA || !pB) return null;
                return (
                  <line
                    key={`le-${idx}`}
                    x1={pA.x}
                    y1={pA.y}
                    x2={pB.x}
                    y2={pB.y}
                    stroke="#10b981"
                    strokeWidth={strokeUi * 3}
                    pointerEvents="none"
                  />
                );
              })}

            {/* Live Snap Alignment Guides */}
            {snapGuides.map((g, i) =>
              g.axis === 'x' ? (
                <line
                  key={`sg-${i}`}
                  x1={g.pos}
                  y1={0}
                  x2={g.pos}
                  y2={PAGE_HEIGHT}
                  stroke={g.color}
                  strokeWidth={strokeUi * 1.4}
                  strokeDasharray={`${12 / zoom} ${6 / zoom}`}
                  pointerEvents="none"
                />
              ) : (
                <line
                  key={`sg-${i}`}
                  x1={0}
                  y1={g.pos}
                  x2={PAGE_WIDTH}
                  y2={g.pos}
                  stroke={g.color}
                  strokeWidth={strokeUi * 1.4}
                  strokeDasharray={`${12 / zoom} ${6 / zoom}`}
                  pointerEvents="none"
                />
              )
            )}

            {/* Selected Panel Gizmo */}
            {selectedPanel && toolMode === 'select' && (
              <g>
                <path
                  d={panelToSvgPath(selectedPanel)}
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth={strokeUi * 2}
                  strokeDasharray={`${14 / zoom} ${8 / zoom}`}
                  pointerEvents="none"
                />
                {(() => {
                  const bb = getPanelBBox(selectedPanel);
                  return (
                    <g
                      transform={`translate(${bb.cx}, ${bb.cy})`}
                      style={{ cursor: 'move' }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        svgRef.current?.setPointerCapture(e.pointerId);
                        setDrag({
                          kind: 'move-panel',
                          panelId: selectedPanel.id,
                          startMouse: clientToPage(e.clientX, e.clientY),
                          origPanel: JSON.parse(JSON.stringify(selectedPanel)),
                        });
                      }}
                    >
                      <circle
                        r={handleR * 1.4}
                        fill="#3b82f6"
                        stroke="#ffffff"
                        strokeWidth={strokeUi}
                        opacity={0.9}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#ffffff"
                        fontSize={handleR * 1.3}
                        fontWeight="bold"
                        pointerEvents="none"
                      >
                        ✥
                      </text>
                    </g>
                  );
                })()}

                {/* Polygon edges (free drag + Shift H/V + linked neighbor gutter!) + Add (+) midpoints */}
                {selectedPanel.shape === 'polygon' &&
                  selectedPanel.points &&
                  selectedPanel.points.map((v, idx) => {
                    const nextIdx = (idx + 1) % selectedPanel.points!.length;
                    const nextV = selectedPanel.points![nextIdx];
                    const midX = (v.x + nextV.x) / 2;
                    const midY = (v.y + nextV.y) / 2;

                    return (
                      <React.Fragment key={`edge-${idx}`}>
                        <line
                          x1={v.x}
                          y1={v.y}
                          x2={nextV.x}
                          y2={nextV.y}
                          stroke="transparent"
                          strokeWidth={Math.max(20, 24 / zoom)}
                          style={{ cursor: 'move' }}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            svgRef.current?.setPointerCapture(e.pointerId);
                            const shouldLink = linkNeighborEdges && !e.ctrlKey;
                            const maxGap = Math.max(
                              settings.defaultGutterMm * UNITS_PER_MM * 2.5,
                              110
                            );
                            const linkedEdges = shouldLink
                              ? findLinkedNeighborEdges(
                                  latestPageRef.current.panels,
                                  selectedPanel.id,
                                  v,
                                  nextV,
                                  maxGap
                                )
                              : [];
                            setDrag({
                              kind: 'drag-panel-edge',
                              panelId: selectedPanel.id,
                              idxA: idx,
                              idxB: nextIdx,
                              startMouse: clientToPage(e.clientX, e.clientY),
                              origA: { ...v },
                              origB: { ...nextV },
                              linkedEdges,
                            });
                          }}
                        >
                          <title>Drag side in any direction (Shift locks H/V • Hold Ctrl to unlink neighbor gutter)</title>
                        </line>

                        {/* Green (+) Add Node button at midpoint */}
                        <g
                          transform={`translate(${midX}, ${midY})`}
                          style={{ cursor: 'copy' }}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            const newPt = { x: Math.round(midX), y: Math.round(midY) };
                            onUpdatePage(
                              (p) => ({
                                ...p,
                                panels: p.panels.map((pan) => {
                                  if (pan.id !== selectedPanel.id || !pan.points) return pan;
                                  const pts = [...pan.points];
                                  pts.splice(idx + 1, 0, newPt);
                                  return { ...pan, points: pts };
                                }),
                              }),
                              true
                            );
                            onSelectVertex(idx + 1);
                          }}
                        >
                          <circle
                            r={handleR * 0.85}
                            fill="#10b981"
                            stroke="#ffffff"
                            strokeWidth={strokeUi}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#ffffff"
                            fontSize={handleR * 1.25}
                            fontWeight="bold"
                            pointerEvents="none"
                          >
                            +
                          </text>
                          <title>Click to add new corner node</title>
                        </g>
                      </React.Fragment>
                    );
                  })}

                {/* Vertices (turn red with '−' icon when holding Alt!) */}
                {selectedPanel.shape === 'polygon' &&
                  selectedPanel.points &&
                  selectedPanel.points.map((v, idx) => {
                    const isVertSel = selectedVertexIndex === idx;
                    const canDelete = selectedPanel.points!.length > 3;
                    const showMinus = altPressed && canDelete;

                    const removeThisVertex = () => {
                      if (!canDelete) return;
                      onUpdatePage(
                        (p) => ({
                          ...p,
                          panels: p.panels.map((pan) =>
                            pan.id === selectedPanel.id && pan.points
                              ? { ...pan, points: pan.points.filter((_, i) => i !== idx) }
                              : pan
                          ),
                        }),
                        true
                      );
                      onSelectVertex(null);
                    };

                    return (
                      <g
                        key={`v-${idx}`}
                        transform={`translate(${v.x}, ${v.y})`}
                        style={{ cursor: showMinus ? 'pointer' : 'grab' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          if (e.button === 2) return;
                          if (e.altKey) {
                            removeThisVertex();
                            return;
                          }
                          onSelectVertex(idx);
                          svgRef.current?.setPointerCapture(e.pointerId);
                          setDrag({
                            kind: 'drag-panel-vertex',
                            panelId: selectedPanel.id,
                            vertexIndex: idx,
                          });
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          removeThisVertex();
                        }}
                      >
                        <circle
                          r={showMinus || isVertSel ? handleR * 1.15 : handleR}
                          fill={showMinus ? '#ef4444' : isVertSel ? '#f59e0b' : '#ffffff'}
                          stroke={showMinus ? '#ffffff' : isVertSel ? '#b45309' : '#2563eb'}
                          strokeWidth={strokeUi * 1.4}
                        />
                        {showMinus && (
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#ffffff"
                            fontSize={handleR * 1.35}
                            fontWeight="bold"
                            pointerEvents="none"
                          >
                            −
                          </text>
                        )}
                        <title>
                          {showMinus
                            ? 'Click to delete this node'
                            : 'Drag to move (snaps to nodes/margins) • Hold Alt or Right-click to remove node'}
                        </title>
                      </g>
                    );
                  })}

                {selectedPanel.shape === 'ellipse' && selectedPanel.ellipse && (
                  <>
                    {(
                      [
                        ['e', selectedPanel.ellipse.cx + selectedPanel.ellipse.rx, selectedPanel.ellipse.cy],
                        ['w', selectedPanel.ellipse.cx - selectedPanel.ellipse.rx, selectedPanel.ellipse.cy],
                        ['n', selectedPanel.ellipse.cx, selectedPanel.ellipse.cy - selectedPanel.ellipse.ry],
                        ['s', selectedPanel.ellipse.cx, selectedPanel.ellipse.cy + selectedPanel.ellipse.ry],
                      ] as const
                    ).map(([dir, hx, hy]) => (
                      <circle
                        key={dir}
                        cx={hx}
                        cy={hy}
                        r={handleR}
                        fill="#ffffff"
                        stroke="#2563eb"
                        strokeWidth={strokeUi * 1.4}
                        style={{ cursor: dir === 'e' || dir === 'w' ? 'ew-resize' : 'ns-resize' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          svgRef.current?.setPointerCapture(e.pointerId);
                          setDrag({
                            kind: 'resize-ellipse',
                            panelId: selectedPanel.id,
                            handle: dir,
                            origEllipse: { ...selectedPanel.ellipse! },
                          });
                        }}
                      />
                    ))}
                  </>
                )}
              </g>
            )}

            {/* Multi-Selection Outlines */}
            {selectedItems.length > 1 && toolMode === 'select' && (
              <g pointerEvents="none">
                {selectedItems.map((it) => (
                  <g key={`ms-${it.id}`} transform={`translate(${it.x}, ${it.y}) rotate(${it.rotation})`}>
                    <rect
                      x={-(it.type === 'sfx' ? 280 : it.width / 2)}
                      y={-(it.type === 'sfx' ? 110 : it.height / 2)}
                      width={it.type === 'sfx' ? 560 : it.width}
                      height={it.type === 'sfx' ? 220 : it.height}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth={strokeUi * 1.3}
                    />
                  </g>
                ))}
                {(() => {
                  let minX = Infinity,
                    minY = Infinity,
                    maxX = -Infinity,
                    maxY = -Infinity;
                  for (const it of selectedItems) {
                    const hw = it.type === 'sfx' ? 280 : it.width / 2;
                    const hh = it.type === 'sfx' ? 110 : it.height / 2;
                    minX = Math.min(minX, it.x - hw);
                    maxX = Math.max(maxX, it.x + hw);
                    minY = Math.min(minY, it.y - hh);
                    maxY = Math.max(maxY, it.y + hh);
                  }
                  return (
                    <rect
                      x={minX - 10}
                      y={minY - 10}
                      width={maxX - minX + 20}
                      height={maxY - minY + 20}
                      fill="rgba(59, 130, 246, 0.05)"
                      stroke="#2563eb"
                      strokeWidth={strokeUi * 1.4}
                      strokeDasharray={`${14 / zoom} ${8 / zoom}`}
                    />
                  );
                })()}
              </g>
            )}

            {/* Single Selected Item Transform Gizmo */}
            {singleSelectedItem && toolMode === 'select' && (
              <g
                transform={`translate(${singleSelectedItem.x}, ${singleSelectedItem.y}) rotate(${singleSelectedItem.rotation})`}
              >
                {singleSelectedItem.type !== 'sfx' && (
                  <>
                    <rect
                      x={-singleSelectedItem.width / 2}
                      y={-singleSelectedItem.height / 2}
                      width={singleSelectedItem.width}
                      height={singleSelectedItem.height}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth={strokeUi * 1.4}
                      pointerEvents="none"
                    />
                    <line
                      x1={0}
                      y1={-singleSelectedItem.height / 2}
                      x2={0}
                      y2={-singleSelectedItem.height / 2 - handleR * 3.5}
                      stroke="#3b82f6"
                      strokeWidth={strokeUi * 1.2}
                      pointerEvents="none"
                    />
                    <circle
                      cx={0}
                      cy={-singleSelectedItem.height / 2 - handleR * 3.5}
                      r={handleR * 0.95}
                      fill="#10b981"
                      stroke="#ffffff"
                      strokeWidth={strokeUi}
                      style={{ cursor: 'grab' }}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || singleSelectedItem.locked) return;
                        e.stopPropagation();
                        const pt = clientToPage(e.clientX, e.clientY);
                        const startAngle =
                          (Math.atan2(pt.y - singleSelectedItem.y, pt.x - singleSelectedItem.x) * 180) /
                          Math.PI;
                        svgRef.current?.setPointerCapture(e.pointerId);
                        setDrag({
                          kind: 'rotate-item',
                          itemId: singleSelectedItem.id,
                          center: { x: singleSelectedItem.x, y: singleSelectedItem.y },
                          startAngle,
                          origRotation: singleSelectedItem.rotation,
                        });
                      }}
                    />

                    {(
                      [
                        ['nw', -singleSelectedItem.width / 2, -singleSelectedItem.height / 2, 'nwse-resize'],
                        ['n', 0, -singleSelectedItem.height / 2, 'ns-resize'],
                        ['ne', singleSelectedItem.width / 2, -singleSelectedItem.height / 2, 'nesw-resize'],
                        ['e', singleSelectedItem.width / 2, 0, 'ew-resize'],
                        ['se', singleSelectedItem.width / 2, singleSelectedItem.height / 2, 'nwse-resize'],
                        ['s', 0, singleSelectedItem.height / 2, 'ns-resize'],
                        ['sw', -singleSelectedItem.width / 2, singleSelectedItem.height / 2, 'nesw-resize'],
                        ['w', -singleSelectedItem.width / 2, 0, 'ew-resize'],
                      ] as const
                    ).map(([handle, hx, hy, cur]) => (
                      <rect
                        key={handle}
                        x={hx - handleR * 0.85}
                        y={hy - handleR * 0.85}
                        width={handleR * 1.7}
                        height={handleR * 1.7}
                        rx={3}
                        fill="#ffffff"
                        stroke="#2563eb"
                        strokeWidth={strokeUi * 1.3}
                        style={{ cursor: cur }}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || singleSelectedItem.locked) return;
                          e.stopPropagation();
                          svgRef.current?.setPointerCapture(e.pointerId);
                          setDrag({
                            kind: 'resize-item',
                            itemId: singleSelectedItem.id,
                            handle,
                            startMouse: clientToPage(e.clientX, e.clientY),
                            origItem: JSON.parse(JSON.stringify(singleSelectedItem)),
                          });
                        }}
                      />
                    ))}
                  </>
                )}

                {/* Curvable Speech Bubble Tail Handles (Orange Tip + Purple Curve Control!) */}
                {singleSelectedItem.type === 'bubble' && singleSelectedItem.hasTail && (() => {
                  const ctrl =
                    singleSelectedItem.tailControl ||
                    getDefaultTailControl(
                      singleSelectedItem.width / 2,
                      singleSelectedItem.height / 2,
                      singleSelectedItem.tailTip
                    );
                  return (
                    <g
                      transform={`scale(${singleSelectedItem.flipX ? -1 : 1}, ${singleSelectedItem.flipY ? -1 : 1})`}
                    >
                      <polyline
                        points={`0,0 ${ctrl.x},${ctrl.y} ${singleSelectedItem.tailTip.x},${singleSelectedItem.tailTip.y}`}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth={strokeUi}
                        strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                        pointerEvents="none"
                      />
                      {/* Purple curve bend handle */}
                      <circle
                        cx={ctrl.x}
                        cy={ctrl.y}
                        r={handleR * 0.9}
                        fill="#a855f7"
                        stroke="#ffffff"
                        strokeWidth={strokeUi * 1.2}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || singleSelectedItem.locked) return;
                          e.stopPropagation();
                          svgRef.current?.setPointerCapture(e.pointerId);
                          setDrag({
                            kind: 'drag-tail-ctrl',
                            itemId: singleSelectedItem.id,
                            origItem: JSON.parse(JSON.stringify(singleSelectedItem)),
                          });
                        }}
                      >
                        <title>Drag to curve/bend the speech bubble tail</title>
                      </circle>
                      {/* Orange tail tip handle */}
                      <circle
                        cx={singleSelectedItem.tailTip.x}
                        cy={singleSelectedItem.tailTip.y}
                        r={handleR * 1.05}
                        fill="#f59e0b"
                        stroke="#ffffff"
                        strokeWidth={strokeUi * 1.2}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || singleSelectedItem.locked) return;
                          e.stopPropagation();
                          svgRef.current?.setPointerCapture(e.pointerId);
                          setDrag({
                            kind: 'drag-tail',
                            itemId: singleSelectedItem.id,
                            origItem: JSON.parse(JSON.stringify(singleSelectedItem)),
                          });
                        }}
                      >
                        <title>Drag to point the speech bubble tail</title>
                      </circle>
                    </g>
                  );
                })()}

                {/* TypeR-Style SFX Curve Handles + Dedicated Move (✥) Handle */}
                {singleSelectedItem.type === 'sfx' && (() => {
                  const [p0, p1, p2, p3] = singleSelectedItem.curvePoints;
                  // Midpoint of cubic Bezier at t=0.5 for convenient Move (✥) handle
                  const midX = 0.125 * p0.x + 0.375 * p1.x + 0.375 * p2.x + 0.125 * p3.x;
                  const midY = 0.125 * p0.y + 0.375 * p1.y + 0.375 * p2.y + 0.125 * p3.y;
                  return (
                    <g
                      transform={`scale(${singleSelectedItem.flipX ? -1 : 1}, ${singleSelectedItem.flipY ? -1 : 1})`}
                    >
                      <path
                        d={getSfxCurveSvgPath(singleSelectedItem.curvePoints)}
                        fill="none"
                        stroke="#06b6d4"
                        strokeWidth={strokeUi * 1.4}
                        strokeDasharray={`${12 / zoom} ${8 / zoom}`}
                        pointerEvents="none"
                      />
                      <line
                        x1={p0.x}
                        y1={p0.y}
                        x2={p1.x}
                        y2={p1.y}
                        stroke="#f59e0b"
                        strokeWidth={strokeUi}
                        pointerEvents="none"
                      />
                      <line
                        x1={p3.x}
                        y1={p3.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#f59e0b"
                        strokeWidth={strokeUi}
                        pointerEvents="none"
                      />
                      {/* Dedicated Move-All SFX Handle */}
                      <g
                        transform={`translate(${midX}, ${midY - handleR * 3.4})`}
                        style={{ cursor: 'move' }}
                        onPointerDown={(e) => {
                          if (e.button !== 0 || singleSelectedItem.locked) return;
                          e.stopPropagation();
                          startMovingItems(e, [singleSelectedItem.id]);
                        }}
                      >
                        <circle
                          r={handleR * 1.3}
                          fill="#3b82f6"
                          stroke="#ffffff"
                          strokeWidth={strokeUi}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill="#ffffff"
                          fontSize={handleR * 1.2}
                          fontWeight="bold"
                          pointerEvents="none"
                        >
                          ✥
                        </text>
                        <title>Drag to move entire SFX (or drag any letter directly)</title>
                      </g>
                      {singleSelectedItem.curvePoints.map((cp, idx) => {
                        const isEnd = idx === 0 || idx === 3;
                        return (
                          <circle
                            key={idx}
                            cx={cp.x}
                            cy={cp.y}
                            r={isEnd ? handleR * 1.1 : handleR * 0.9}
                            fill={isEnd ? '#06b6d4' : '#f59e0b'}
                            stroke="#ffffff"
                            strokeWidth={strokeUi * 1.2}
                            style={{ cursor: 'grab' }}
                            onPointerDown={(e) => {
                              if (e.button !== 0 || singleSelectedItem.locked) return;
                              e.stopPropagation();
                              svgRef.current?.setPointerCapture(e.pointerId);
                              setDrag({
                                kind: 'drag-sfx-pt',
                                itemId: singleSelectedItem.id,
                                ptIndex: idx as 0 | 1 | 2 | 3,
                                origItem: JSON.parse(JSON.stringify(singleSelectedItem)),
                              });
                            }}
                          />
                        );
                      })}
                    </g>
                  );
                })()}
              </g>
            )}

            {/* Marquee Selection Box */}
            {drag?.kind === 'marquee' &&
              Math.hypot(drag.current.x - drag.start.x, drag.current.y - drag.start.y) >= 10 && (
                <rect
                  x={Math.min(drag.start.x, drag.current.x)}
                  y={Math.min(drag.start.y, drag.current.y)}
                  width={Math.abs(drag.current.x - drag.start.x)}
                  height={Math.abs(drag.current.y - drag.start.y)}
                  fill="rgba(59, 130, 246, 0.14)"
                  stroke="#3b82f6"
                  strokeWidth={strokeUi * 1.4}
                  strokeDasharray={`${10 / zoom} ${6 / zoom}`}
                  pointerEvents="none"
                />
              )}

            {drag?.kind === 'knife' && (
              <g pointerEvents="none">
                <line
                  x1={drag.start.x}
                  y1={drag.start.y}
                  x2={drag.current.x}
                  y2={drag.current.y}
                  stroke="#ef4444"
                  strokeWidth={settings.defaultGutterMm * UNITS_PER_MM}
                  opacity={0.28}
                />
                <line
                  x1={drag.start.x}
                  y1={drag.start.y}
                  x2={drag.current.x}
                  y2={drag.current.y}
                  stroke="#ef4444"
                  strokeWidth={strokeUi * 2}
                  strokeDasharray={`${16 / zoom} ${8 / zoom}`}
                />
              </g>
            )}

            {drag?.kind === 'draw-rect' && (
              <rect
                x={Math.min(drag.start.x, drag.current.x)}
                y={Math.min(drag.start.y, drag.current.y)}
                width={Math.abs(drag.current.x - drag.start.x)}
                height={Math.abs(drag.current.y - drag.start.y)}
                fill="rgba(59, 130, 246, 0.12)"
                stroke="#2563eb"
                strokeWidth={strokeUi * 2}
                pointerEvents="none"
              />
            )}

            {drag?.kind === 'draw-ellipse' && (
              <ellipse
                cx={(drag.start.x + drag.current.x) / 2}
                cy={(drag.start.y + drag.current.y) / 2}
                rx={Math.abs(drag.current.x - drag.start.x) / 2}
                ry={Math.abs(drag.current.y - drag.start.y) / 2}
                fill="rgba(59, 130, 246, 0.12)"
                stroke="#2563eb"
                strokeWidth={strokeUi * 2}
                pointerEvents="none"
              />
            )}

            {toolMode === 'draw-polygon' && polyDraft.length > 0 && (
              <g pointerEvents="none">
                <polyline
                  points={[...polyDraft, ...(polyHover ? [polyHover] : [])]
                    .map((p) => `${p.x},${p.y}`)
                    .join(' ')}
                  fill="rgba(59, 130, 246, 0.12)"
                  stroke="#2563eb"
                  strokeWidth={strokeUi * 2}
                />
                {polyDraft.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={i === 0 ? handleR * 1.2 : handleR * 0.85}
                    fill={i === 0 ? '#10b981' : '#ffffff'}
                    stroke="#2563eb"
                    strokeWidth={strokeUi * 1.3}
                  />
                ))}
              </g>
            )}
          </svg>
        </div>
      </div>

      {/* In-App Right-Click Context Menu */}
      {contextMenu && (
        <div
          className="context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {contextMenu.target.kind === 'item' && (() => {
            const it = contextMenu.target.item;
            const ids = selectedItemIds.includes(it.id) ? selectedItemIds : [it.id];
            return (
              <>
                <div className="context-menu-title">
                  {ids.length > 1 ? `${ids.length} Items` : it.name}
                </div>
                <button
                  onClick={() => {
                    onContextCopyItems(ids);
                    setContextMenu(null);
                  }}
                >
                  Copy (Ctrl+C)
                </button>
                {hasClipboard && (
                  <button
                    onClick={() => {
                      onContextPasteItems(contextMenu.pagePt);
                      setContextMenu(null);
                    }}
                  >
                    Paste {clipboardCount} Item{clipboardCount > 1 ? 's' : ''} Here (Ctrl+V)
                  </button>
                )}
                <button
                  onClick={() => {
                    onContextDuplicateItems(ids);
                    setContextMenu(null);
                  }}
                >
                  Duplicate (Ctrl+D)
                </button>
                {!it.clipToPanel ? (
                  <button
                    onClick={() => {
                      onContextSmartClip(ids);
                      setContextMenu(null);
                    }}
                  >
                    Clip to Panel (Auto / Pick)
                  </button>
                ) : (
                  <>
                    <button
                      onClick={() => {
                        onContextPickPanel(ids);
                        setContextMenu(null);
                      }}
                    >
                      Change Clipped Panel...
                    </button>
                    <button
                      onClick={() => {
                        onContextUnclip(ids);
                        setContextMenu(null);
                      }}
                    >
                      Unclip (Pop-Out)
                    </button>
                  </>
                )}
                {it.type === 'image' && ids.length === 1 && (
                  <button
                    onClick={() => {
                      onContextRestoreAspect(it.id);
                      setContextMenu(null);
                    }}
                  >
                    Restore Original Aspect Ratio
                  </button>
                )}
                <div className="context-menu-sep" />
                <button
                  onClick={() => {
                    onContextReorderItem(it.id, 'front');
                    setContextMenu(null);
                  }}
                >
                  Bring to Front
                </button>
                <button
                  onClick={() => {
                    onContextReorderItem(it.id, 'back');
                    setContextMenu(null);
                  }}
                >
                  Send to Back
                </button>
                <div className="context-menu-sep" />
                <button
                  className="danger"
                  onClick={() => {
                    onContextDeleteItems(ids);
                    setContextMenu(null);
                  }}
                >
                  Delete
                </button>
              </>
            );
          })()}

          {contextMenu.target.kind === 'panel' && (() => {
            const pan = contextMenu.target.panel;
            return (
              <>
                <div className="context-menu-title">{pan.name}</div>
                {hasClipboard && (
                  <>
                    <button
                      onClick={() => {
                        onContextPasteItems(contextMenu.pagePt);
                        setContextMenu(null);
                      }}
                    >
                      Paste {clipboardCount} Item{clipboardCount > 1 ? 's' : ''} Here (Ctrl+V)
                    </button>
                    <div className="context-menu-sep" />
                  </>
                )}
                <button
                  onClick={() => {
                    onContextReorderPanel(pan.id, 1);
                    setContextMenu(null);
                  }}
                >
                  Bring Panel Forward
                </button>
                <button
                  onClick={() => {
                    onContextReorderPanel(pan.id, -1);
                    setContextMenu(null);
                  }}
                >
                  Send Panel Backward
                </button>
                <div className="context-menu-sep" />
                <button
                  className="danger"
                  onClick={() => {
                    onContextDeletePanel(pan.id);
                    setContextMenu(null);
                  }}
                >
                  Delete Panel
                </button>
              </>
            );
          })()}

          {contextMenu.target.kind === 'canvas' && hasClipboard && (
            <>
              <div className="context-menu-title">Clipboard</div>
              <button
                onClick={() => {
                  onContextPasteItems(contextMenu.pagePt);
                  setContextMenu(null);
                }}
              >
                Paste {clipboardCount} Item{clipboardCount > 1 ? 's' : ''} Here (Ctrl+V)
              </button>
            </>
          )}
        </div>
      )}

      <div className="canvas-hint-bar">
        {toolMode === 'knife' && 'Knife: Drag across any panel to slice (Shift snaps H/V/45°)'}
        {toolMode === 'draw-rect' && 'Rect Panel: Drag on page (Shift for square)'}
        {toolMode === 'draw-ellipse' && 'Circle Panel: Drag on page (Shift for circle)'}
        {toolMode === 'draw-polygon' &&
          `Polygon Panel: Click corners (${polyDraft.length} pts) • Click green start or Enter • Esc cancels`}
        {toolMode === 'pick-panel' && 'Click any highlighted panel to clip into it • Esc to cancel'}
        {toolMode === 'select' &&
          'Scroll: Zoom • Middle-click / Space: Pan • Right-click: Menu • Hold Alt on panel nodes: Delete (−) • Shift+drag: Lock H/V'}
        {toolMode === 'pan' && 'Pan Tool: Drag to move canvas • Scroll to zoom'}
      </div>

      <div className="canvas-zoom-controls">
        <button onClick={() => setZoom(Math.max(0.2, Number((zoom - 0.12).toFixed(2))))} title="Zoom Out">
          −
        </button>
        <span>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom(Math.min(2.6, Number((zoom + 0.12).toFixed(2))))} title="Zoom In">
          +
        </button>
        <button
          onClick={() => {
            setZoom(0.75);
            setPan({ x: 0, y: 0 });
          }}
          title="Fit & Center"
        >
          Fit
        </button>
      </div>
    </div>
  );
};
