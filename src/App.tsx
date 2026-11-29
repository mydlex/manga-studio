import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  FolderOpen,
  Hand,
  Hexagon,
  LogOut,
  MousePointer2,
  Redo2,
  RefreshCw,
  Ruler,
  Save,
  Scissors,
  Settings2,
  Sparkles,
  Square,
  Undo2,
} from 'lucide-react';
import {
  BubbleItem,
  BubbleStyle,
  CanvasItem,
  CustomFont,
  CustomManpuAsset,
  FreeTextItem,
  ImageItem,
  ManpuItem,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  Page,
  Panel,
  Point,
  Project,
  ProjectSettings,
  ProjectSummary,
  SfxItem,
  ToolMode,
  UNITS_PER_MM,
  createBlankPage,
  createDefaultProject,
  uid,
} from './types';
import * as api from './utils/api';
import {
  BBox,
  PAGE_LAYOUT_PRESETS,
  buildCustomGridPanels,
  findPanelAtPoint,
  getPanelBBox,
} from './utils/geometry';
import { computeCoverFitTransform } from './utils/panelCrop';
import { BUBBLE_PRESETS } from './utils/bubbles';
import { getManpuPreset } from './utils/manpu';
import { SFX_STYLE_PRESETS } from './utils/sfx';
import { MangaCanvas, PresetDragPayload } from './components/MangaCanvas';
import { LeftSidebar } from './components/LeftSidebar';
import { AlignMode, InspectorPanel } from './components/InspectorPanel';
import { ProjectModal } from './components/ProjectModal';
import { ExportModal } from './components/ExportModal';
import { BubbleOverrideFields, GlobalSettingsModal } from './components/GlobalSettingsModal';
import { LockScreen } from './components/LockScreen';
import { RestyleModal } from './components/RestyleModal';

const MAX_HISTORY = 45;

function loadImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 800 });
    img.onerror = () => resolve({ width: 800, height: 800 });
    img.src = url;
  });
}

async function registerCustomFontInBrowser(font: CustomFont) {
  try {
    const face = new FontFace(font.family, `url("${font.url}")`);
    const loaded = await face.load();
    document.fonts.add(loaded);
  } catch (err) {
    console.warn('Could not load custom font:', font.name, err);
  }
}

export const App: React.FC = () => {
  const [authState, setAuthState] = useState<'checking' | 'locked' | 'unlocked'>('checking');
  const [authRequired, setAuthRequired] = useState(false);

  const [project, setProject] = useState<Project | null>(null);
  const [projectsList, setProjectsList] = useState<ProjectSummary[]>([]);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [toolMode, setToolMode] = useState<ToolMode>('select');
  const [showMargins, setShowMargins] = useState(true);
  const [zoom, setZoom] = useState(0.75);

  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedPanelId, setSelectedPanelId] = useState<string | null>(null);
  const [selectedVertexIndex, setSelectedVertexIndex] = useState<number | null>(null);
  const [selectedSfxCharIndex, setSelectedSfxCharIndex] = useState<number | null>(null);
  const [pendingPickClipIds, setPendingPickClipIds] = useState<string[] | null>(null);
  const [clipboard, setClipboard] = useState<{ sourcePageId: string; items: CanvasItem[] } | null>(
    null
  );

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('Ready');
  const [conflictInfo, setConflictInfo] = useState<{ serverVersion: number } | null>(null);

  const [showProjectsModal, setShowProjectsModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showGlobalSettingsModal, setShowGlobalSettingsModal] = useState(false);
  const [restyleTarget, setRestyleTarget] = useState<{ open: boolean; item: ImageItem | null }>({
    open: false,
    item: null,
  });
  const [linkNeighborEdges, setLinkNeighborEdges] = useState(true);

  const historyRef = useRef<Page[][]>([]);
  const historyPtrRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const textInputRef = useRef<HTMLTextAreaElement>(null);

  const syncHistoryButtons = () => {
    setCanUndo(historyPtrRef.current > 0);
    setCanRedo(historyPtrRef.current < historyRef.current.length - 1);
  };

  const resetHistory = (pages: Page[]) => {
    historyRef.current = [JSON.parse(JSON.stringify(pages))];
    historyPtrRef.current = 0;
    syncHistoryButtons();
  };

  const pushHistory = (pages: Page[]) => {
    const snapshot = JSON.parse(JSON.stringify(pages));
    const truncated = historyRef.current.slice(0, historyPtrRef.current + 1);
    truncated.push(snapshot);
    if (truncated.length > MAX_HISTORY) truncated.shift();
    historyRef.current = truncated;
    historyPtrRef.current = truncated.length - 1;
    syncHistoryButtons();
  };

  const applyLoadedProject = useCallback(async (proj: Project, preservePageIndex?: number) => {
    setProject(proj);
    setCurrentPageIndex(
      preservePageIndex !== undefined
        ? Math.max(0, Math.min(preservePageIndex, Math.max(0, proj.pages.length - 1)))
        : 0
    );
    setSelectedItemIds([]);
    setSelectedPanelId(null);
    setSelectedVertexIndex(null);
    setSelectedSfxCharIndex(null);
    setPendingPickClipIds(null);
    setDirty(false);
    setConflictInfo(null);
    resetHistory(proj.pages);
    for (const f of proj.customFonts || []) {
      registerCustomFontInBrowser(f);
    }
  }, []);

  const handleReloadFromServer = useCallback(async () => {
    if (!project || reloading) return;
    if (dirty && !window.confirm('You have unsaved changes. Reload latest version from server and discard local edits?')) {
      return;
    }
    setReloading(true);
    try {
      const fresh = await api.loadProject(project.id);
      await applyLoadedProject(fresh, currentPageIndex);
      setStatusMsg(`Reloaded v${fresh.version} from server`);
    } catch {
      setStatusMsg('Reload failed — check server connection');
    } finally {
      setReloading(false);
    }
  }, [applyLoadedProject, currentPageIndex, dirty, project, reloading]);

  const loadInitialProjects = useCallback(async () => {
    try {
      const list = await api.listProjects();
      setProjectsList(list);
      if (list.length > 0) {
        const loaded = await api.loadProject(list[0].id);
        await applyLoadedProject(loaded);
        setStatusMsg(`Loaded "${loaded.name}"`);
      } else {
        const fresh = createDefaultProject('My Manga Assignment', 1);
        const created = await api.createProject(fresh);
        setProjectsList([
          {
            id: created.id,
            name: created.name,
            updatedAt: created.updatedAt,
            version: created.version,
            pageCount: created.pages.length,
          },
        ]);
        await applyLoadedProject(created);
        setStatusMsg('Created new project');
      }
    } catch (err) {
      console.error(err);
      const fallback = createDefaultProject('Offline Draft', 1);
      await applyLoadedProject(fallback);
      setStatusMsg('Warning: Backend server offline (changes will not save to disk)');
    }
  }, [applyLoadedProject]);

  useEffect(() => {
    (async () => {
      try {
        const st = await api.getAuthStatus();
        setAuthRequired(st.authRequired);
        if (st.authRequired && !st.authenticated) {
          setAuthState('locked');
          return;
        }
        setAuthState('unlocked');
        await loadInitialProjects();
      } catch {
        setAuthState('unlocked');
        await loadInitialProjects();
      }
    })();
  }, [loadInitialProjects]);

  const handleSave = useCallback(
    async (force = false) => {
      if (!project || saving) return;
      setSaving(true);
      try {
        const res = await api.saveProject(project, force);
        setProject((prev) => (prev ? { ...prev, version: res.version, updatedAt: res.updatedAt } : prev));
        setDirty(false);
        setConflictInfo(null);
        setStatusMsg(`Saved v${res.version} at ${new Date(res.updatedAt).toLocaleTimeString()}`);
        const list = await api.listProjects();
        setProjectsList(list);
      } catch (err: unknown) {
        const maybeConflict = err as api.SaveConflictError;
        if (maybeConflict?.isConflict) {
          setConflictInfo({ serverVersion: maybeConflict.serverVersion });
          setStatusMsg('Save conflict detected!');
        } else {
          setStatusMsg('Save failed — check server connection');
        }
      } finally {
        setSaving(false);
      }
    },
    [project, saving]
  );

  const handleUndo = useCallback(() => {
    if (historyPtrRef.current <= 0) return;
    historyPtrRef.current -= 1;
    const prevPages: Page[] = JSON.parse(JSON.stringify(historyRef.current[historyPtrRef.current]));
    setProject((prev) => (prev ? { ...prev, pages: prevPages } : prev));
    setCurrentPageIndex((idx) => Math.min(idx, prevPages.length - 1));
    setDirty(true);
    syncHistoryButtons();
  }, []);

  const handleRedo = useCallback(() => {
    if (historyPtrRef.current >= historyRef.current.length - 1) return;
    historyPtrRef.current += 1;
    const nextPages: Page[] = JSON.parse(JSON.stringify(historyRef.current[historyPtrRef.current]));
    setProject((prev) => (prev ? { ...prev, pages: nextPages } : prev));
    setCurrentPageIndex((idx) => Math.min(idx, nextPages.length - 1));
    setDirty(true);
    syncHistoryButtons();
  }, []);

  const updateCurrentPage = useCallback(
    (updater: (page: Page) => Page, commitHistory = true) => {
      setProject((prev) => {
        if (!prev) return prev;
        const nextPages = prev.pages.map((p, idx) => (idx === currentPageIndex ? updater(p) : p));
        if (commitHistory) pushHistory(nextPages);
        return { ...prev, pages: nextPages };
      });
      setDirty(true);
    },
    [currentPageIndex]
  );

  const updateAllPages = useCallback((updater: (pages: Page[]) => Page[]) => {
    setProject((prev) => {
      if (!prev) return prev;
      const nextPages = updater(prev.pages);
      pushHistory(nextPages);
      return { ...prev, pages: nextPages };
    });
    setDirty(true);
  }, []);

  const updateItem = useCallback(
    (id: string, patch: Partial<CanvasItem>, commitHistory = true) => {
      updateCurrentPage(
        (page) => ({
          ...page,
          items: page.items.map((it) => (it.id === id ? ({ ...it, ...patch } as CanvasItem) : it)),
        }),
        commitHistory
      );
    },
    [updateCurrentPage]
  );

  const deleteItems = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const delSet = new Set(ids);
      updateCurrentPage((page) => ({
        ...page,
        items: page.items.filter((it) => !delSet.has(it.id)),
      }));
      setSelectedItemIds((prev) => prev.filter((id) => !delSet.has(id)));
      setSelectedSfxCharIndex(null);
    },
    [updateCurrentPage]
  );

  const duplicateItems = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const newIds: string[] = [];
      updateCurrentPage((page) => {
        const copies: CanvasItem[] = [];
        for (const id of ids) {
          const orig = page.items.find((it) => it.id === id);
          if (!orig) continue;
          const copy: CanvasItem = {
            ...JSON.parse(JSON.stringify(orig)),
            id: uid(orig.type),
            name: `${orig.name} copy`,
            x: orig.x + 40,
            y: orig.y + 40,
          };
          copies.push(copy);
          newIds.push(copy.id);
        }
        return { ...page, items: [...page.items, ...copies] };
      });
      if (newIds.length > 0) setSelectedItemIds(newIds);
    },
    [updateCurrentPage]
  );

  const copyItems = useCallback(
    (ids: string[]) => {
      if (!project || ids.length === 0) return;
      const curPage = project.pages[currentPageIndex];
      const idSet = new Set(ids);
      const copied = curPage.items
        .filter((it) => idSet.has(it.id))
        .map((it) => JSON.parse(JSON.stringify(it)) as CanvasItem);
      if (copied.length === 0) return;
      setClipboard({ sourcePageId: curPage.id, items: copied });
      setStatusMsg(
        `Copied ${copied.length} item${copied.length > 1 ? 's' : ''} — press Ctrl+V on any page to paste`
      );
    },
    [currentPageIndex, project]
  );

  const pasteItems = useCallback(
    (atPoint?: Point) => {
      if (!project || !clipboard || clipboard.items.length === 0) return;
      const curPage = project.pages[currentPageIndex];
      const samePage = clipboard.sourcePageId === curPage.id;
      const validPanels = new Set(curPage.panels.map((p) => p.id));

      // Compute center of copied group if pasting at a specific right-click point
      let shiftX = samePage ? 30 : 0;
      let shiftY = samePage ? 30 : 0;
      if (atPoint) {
        const avgX =
          clipboard.items.reduce((sum, it) => sum + it.x, 0) / clipboard.items.length;
        const avgY =
          clipboard.items.reduce((sum, it) => sum + it.y, 0) / clipboard.items.length;
        shiftX = Math.round(atPoint.x - avgX);
        shiftY = Math.round(atPoint.y - avgY);
      }

      const newIds: string[] = [];
      const pasted: CanvasItem[] = clipboard.items.map((orig) => {
        const clone: CanvasItem = JSON.parse(JSON.stringify(orig));
        const hasPanelOnTarget = Boolean(clone.panelId && validPanels.has(clone.panelId));
        const nextId = uid(clone.type);
        newIds.push(nextId);
        return {
          ...clone,
          id: nextId,
          x: Math.round(clone.x + shiftX),
          y: Math.round(clone.y + shiftY),
          panelId: hasPanelOnTarget ? clone.panelId : null,
          clipToPanel: hasPanelOnTarget ? clone.clipToPanel : false,
        };
      });

      updateCurrentPage((p) => ({ ...p, items: [...p.items, ...pasted] }), true);
      setSelectedItemIds(newIds);
      setSelectedPanelId(null);
      setToolMode('select');
      setStatusMsg(`Pasted ${pasted.length} item${pasted.length > 1 ? 's' : ''}`);
    },
    [clipboard, currentPageIndex, project, updateCurrentPage]
  );

  const alignItems = useCallback(
    (ids: string[], mode: AlignMode) => {
      if (ids.length < 2) return;
      const idSet = new Set(ids);
      updateCurrentPage((page) => {
        const targets = page.items.filter((it) => idSet.has(it.id));
        if (targets.length < 2) return page;

        const minX = Math.min(...targets.map((t) => t.x - t.width / 2));
        const maxX = Math.max(...targets.map((t) => t.x + t.width / 2));
        const midX = (minX + maxX) / 2;
        const minY = Math.min(...targets.map((t) => t.y - t.height / 2));
        const maxY = Math.max(...targets.map((t) => t.y + t.height / 2));
        const midY = (minY + maxY) / 2;

        return {
          ...page,
          items: page.items.map((it) => {
            if (!idSet.has(it.id)) return it;
            if (mode === 'left') return { ...it, x: Math.round(minX + it.width / 2) };
            if (mode === 'right') return { ...it, x: Math.round(maxX - it.width / 2) };
            if (mode === 'center-x') return { ...it, x: Math.round(midX) };
            if (mode === 'top') return { ...it, y: Math.round(minY + it.height / 2) };
            if (mode === 'bottom') return { ...it, y: Math.round(maxY - it.height / 2) };
            if (mode === 'center-y') return { ...it, y: Math.round(midY) };
            return it;
          }),
        };
      }, true);
    },
    [updateCurrentPage]
  );

  const reorderItem = useCallback(
    (id: string, dir: 'up' | 'down' | 'front' | 'back') => {
      updateCurrentPage((page) => {
        const items = [...page.items];
        const idx = items.findIndex((it) => it.id === id);
        if (idx === -1) return page;
        const [item] = items.splice(idx, 1);
        if (dir === 'front') items.push(item);
        else if (dir === 'back') items.unshift(item);
        else if (dir === 'up') items.splice(Math.min(items.length, idx + 1), 0, item);
        else items.splice(Math.max(0, idx - 1), 0, item);
        return { ...page, items };
      });
    },
    [updateCurrentPage]
  );

  const updatePanel = useCallback(
    (id: string, patch: Partial<Panel>, commitHistory = true) => {
      updateCurrentPage(
        (page) => ({
          ...page,
          panels: page.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        }),
        commitHistory
      );
    },
    [updateCurrentPage]
  );

  const deletePanel = useCallback(
    (id: string) => {
      updateCurrentPage((page) => ({
        ...page,
        panels: page.panels.filter((p) => p.id !== id),
        items: page.items.map((it) =>
          it.panelId === id ? { ...it, panelId: null, clipToPanel: false } : it
        ),
      }));
      if (selectedPanelId === id) {
        setSelectedPanelId(null);
        setSelectedVertexIndex(null);
      }
    },
    [selectedPanelId, updateCurrentPage]
  );

  const deleteSelectedVertex = useCallback(() => {
    if (!selectedPanelId || selectedVertexIndex === null) return;
    updateCurrentPage((page) => ({
      ...page,
      panels: page.panels.map((pan) => {
        if (pan.id !== selectedPanelId || pan.shape !== 'polygon' || !pan.points) return pan;
        if (pan.points.length <= 3) return pan;
        return { ...pan, points: pan.points.filter((_, idx) => idx !== selectedVertexIndex) };
      }),
    }));
    setSelectedVertexIndex(null);
  }, [selectedPanelId, selectedVertexIndex, updateCurrentPage]);

  const reorderPanel = useCallback(
    (id: string, dir: -1 | 1) => {
      updateCurrentPage((page) => {
        const panels = [...page.panels];
        const idx = panels.findIndex((p) => p.id === id);
        if (idx === -1) return page;
        const target = idx + dir;
        if (target < 0 || target >= panels.length) return page;
        const [moved] = panels.splice(idx, 1);
        panels.splice(target, 0, moved);
        return { ...page, panels };
      });
    },
    [updateCurrentPage]
  );

  const renumberPanels = useCallback(() => {
    updateCurrentPage((page) => {
      // Sort panels visually top-to-bottom, left-to-right for reading-order numbering
      const ranked = page.panels
        .map((p) => ({ id: p.id, bb: getPanelBBox(p) }))
        .sort((a, b) => {
          if (Math.abs(a.bb.minY - b.bb.minY) > 120) return a.bb.minY - b.bb.minY;
          return a.bb.minX - b.bb.minX;
        });
      const nameMap = new Map(ranked.map((r, idx) => [r.id, `Panel ${idx + 1}`]));
      return {
        ...page,
        panels: page.panels.map((p) => ({ ...p, name: nameMap.get(p.id) || p.name })),
      };
    });
    setStatusMsg('Renumbered panels cleanly in reading order');
  }, [updateCurrentPage]);

  // Smart Clip to Panel: checks which panel item is sitting on top of first; if none, enters click-to-pick mode!
  const handleSmartClipItems = useCallback(
    (ids: string[]) => {
      if (!project || ids.length === 0) return;
      const curPage = project.pages[currentPageIndex];
      if (curPage.panels.length === 0) {
        setStatusMsg('No panels on this page to clip into');
        return;
      }

      if (ids.length === 1) {
        const item = curPage.items.find((it) => it.id === ids[0]);
        if (item) {
          const hit = findPanelAtPoint({ x: item.x, y: item.y }, curPage.panels);
          if (hit) {
            updateCurrentPage((p) => ({
              ...p,
              items: p.items.map((it) =>
                it.id === item.id ? { ...it, panelId: hit.id, clipToPanel: true } : it
              ),
            }));
            setStatusMsg(`Clipped "${item.name}" to ${hit.name}`);
            return;
          }
        }
      }

      // No panel directly underneath -> ask user to click target panel on canvas!
      setPendingPickClipIds(ids);
      setToolMode('pick-panel');
      setStatusMsg('Click a panel on the canvas to clip into it (Esc to cancel)');
    },
    [currentPageIndex, project, updateCurrentPage]
  );

  const handleStartPickPanel = useCallback(
    (ids: string[]) => {
      if (!project || ids.length === 0) return;
      if (project.pages[currentPageIndex].panels.length === 0) {
        setStatusMsg('No panels on this page to pick');
        return;
      }
      setPendingPickClipIds(ids);
      setToolMode('pick-panel');
      setStatusMsg('Click any panel on the page to clip into it (Esc to cancel)');
    },
    [currentPageIndex, project]
  );

  const handleConfirmPickPanel = useCallback(
    (panelId: string) => {
      if (!pendingPickClipIds || pendingPickClipIds.length === 0) {
        setToolMode('select');
        return;
      }
      const idSet = new Set(pendingPickClipIds);
      const panelName =
        project?.pages[currentPageIndex]?.panels.find((p) => p.id === panelId)?.name || 'Panel';
      updateCurrentPage((p) => ({
        ...p,
        items: p.items.map((it) =>
          idSet.has(it.id) ? { ...it, panelId, clipToPanel: true } : it
        ),
      }));
      setPendingPickClipIds(null);
      setToolMode('select');
      setStatusMsg(`Clipped ${idSet.size} item${idSet.size > 1 ? 's' : ''} to ${panelName}`);
    },
    [currentPageIndex, pendingPickClipIds, project, updateCurrentPage]
  );

  const handleUnclipItems = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      updateCurrentPage((p) => ({
        ...p,
        items: p.items.map((it) => (idSet.has(it.id) ? { ...it, clipToPanel: false } : it)),
      }));
    },
    [updateCurrentPage]
  );

  const handleRestoreImageAspect = useCallback(
    (id: string) => {
      updateCurrentPage((p) => ({
        ...p,
        items: p.items.map((it) => {
          if (it.id !== id || it.type !== 'image') return it;
          const ratio = it.naturalWidth / Math.max(1, it.naturalHeight);
          return {
            ...it,
            height: Math.max(20, Math.round(it.width / ratio)),
            aspectLocked: true,
          };
        }),
      }));
      setStatusMsg('Restored original image aspect ratio');
    },
    [updateCurrentPage]
  );

  const handleReplaceSingleImage = useCallback(
    async (itemId: string, file: File, fitRect?: BBox) => {
      if (!project) return;
      const uploaded = await api.uploadAsset(project.id, file);
      const dims = await loadImageDimensions(uploaded.url);
      const fitPatch = fitRect ? computeCoverFitTransform(fitRect, dims.width, dims.height) : null;
      updateCurrentPage(
        (p) => ({
          ...p,
          items: p.items.map((it) =>
            it.id === itemId && it.type === 'image'
              ? {
                  ...it,
                  ...(fitPatch || {}),
                  assetUrl: uploaded.url,
                  assetFilename: uploaded.filename,
                  naturalWidth: dims.width,
                  naturalHeight: dims.height,
                }
              : it
          ),
        }),
        true
      );
      setStatusMsg('Replaced panel image with restyled artwork');
    },
    [project, updateCurrentPage]
  );

  const handleReplaceSpecificItems = useCallback(
    async (
      replacements: Array<{ pageId: string; itemId: string; file: File; fitRect?: BBox }>
    ) => {
      if (!project || replacements.length === 0) return;
      const swapByKey = new Map<
        string,
        {
          url: string;
          filename: string;
          width: number;
          height: number;
          fitPatch: ReturnType<typeof computeCoverFitTransform> | null;
        }
      >();
      for (const rep of replacements) {
        const uploaded = await api.uploadAsset(project.id, rep.file);
        const dims = await loadImageDimensions(uploaded.url);
        swapByKey.set(`${rep.pageId}::${rep.itemId}`, {
          url: uploaded.url,
          filename: uploaded.filename,
          width: dims.width,
          height: dims.height,
          fitPatch: rep.fitRect
            ? computeCoverFitTransform(rep.fitRect, dims.width, dims.height)
            : null,
        });
      }
      updateAllPages((pages) =>
        pages.map((pg) => ({
          ...pg,
          items: pg.items.map((it) => {
            if (it.type !== 'image') return it;
            const next = swapByKey.get(`${pg.id}::${it.id}`);
            if (!next) return it;
            return {
              ...it,
              ...(next.fitPatch || {}),
              assetUrl: next.url,
              assetFilename: next.filename,
              naturalWidth: next.width,
              naturalHeight: next.height,
            };
          }),
        }))
      );
      setStatusMsg(`Restyled & replaced ${swapByKey.size} panel image(s) across project`);
    },
    [project, updateAllPages]
  );

  const handleReplaceAssetsEverywhere = useCallback(
    async (replacements: Array<{ oldAssetUrl: string; file: File }>) => {
      if (!project || replacements.length === 0) return;
      const swapMap = new Map<
        string,
        { url: string; filename: string; width: number; height: number }
      >();
      for (const rep of replacements) {
        const uploaded = await api.uploadAsset(project.id, rep.file);
        const dims = await loadImageDimensions(uploaded.url);
        swapMap.set(rep.oldAssetUrl, {
          url: uploaded.url,
          filename: uploaded.filename,
          width: dims.width,
          height: dims.height,
        });
      }
      updateAllPages((pages) =>
        pages.map((pg) => ({
          ...pg,
          items: pg.items.map((it) => {
            if (it.type !== 'image') return it;
            const next = swapMap.get(it.assetUrl);
            if (!next) return it;
            return {
              ...it,
              assetUrl: next.url,
              assetFilename: next.filename,
              naturalWidth: next.width,
              naturalHeight: next.height,
            };
          }),
        }))
      );
      setStatusMsg(`Restyled & replaced ${swapMap.size} unique image(s) across project`);
    },
    [project, updateAllPages]
  );

  const handleBatchOverridePanels = useCallback(
    (scope: 'page' | 'project') => {
      if (!project) return;
      const strokeW = project.settings.defaultPanelStrokeMm * UNITS_PER_MM;
      const strokeCol = project.settings.defaultPanelStrokeColor || '#111111';
      const applyToPage = (p: Page): Page => ({
        ...p,
        panels: p.panels.map((pan) => ({
          ...pan,
          strokeWidth: strokeW,
          stroke: strokeCol,
        })),
      });
      if (scope === 'page') {
        updateCurrentPage(applyToPage, true);
      } else {
        updateAllPages((pages) => pages.map(applyToPage));
      }
    },
    [project, updateAllPages, updateCurrentPage]
  );

  const handleBatchOverrideBubbles = useCallback(
    (scope: 'page' | 'project', fields: BubbleOverrideFields) => {
      if (!project) return;
      const s = project.settings;
      const applyToPage = (p: Page): Page => ({
        ...p,
        items: p.items.map((it) => {
          if (it.type !== 'bubble') return it;
          const patch: Partial<BubbleItem> = {};
          if (fields.fontFamily && s.defaultBubbleFontFamily) patch.fontFamily = s.defaultBubbleFontFamily;
          if (fields.fontSize && s.defaultBubbleFontSize !== undefined) patch.fontSize = s.defaultBubbleFontSize;
          if (fields.lineHeight && s.defaultBubbleLineHeight !== undefined) patch.lineHeight = s.defaultBubbleLineHeight;
          if (fields.strokeWidth && s.defaultBubbleStrokeWidth !== undefined) patch.strokeWidth = s.defaultBubbleStrokeWidth;
          if (fields.padding && s.defaultBubblePadding !== undefined) patch.padding = s.defaultBubblePadding;
          if (fields.cornerRadius && s.defaultBubbleCornerRadius !== undefined) patch.cornerRadius = s.defaultBubbleCornerRadius;
          return { ...it, ...patch };
        }),
      });
      if (scope === 'page') {
        updateCurrentPage(applyToPage, true);
      } else {
        updateAllPages((pages) => pages.map(applyToPage));
      }
    },
    [project, updateAllPages, updateCurrentPage]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave(false);
        return;
      }

      if (typing) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedItemIds.length > 0) {
        e.preventDefault();
        duplicateItems(selectedItemIds);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedItemIds.length > 0) {
        e.preventDefault();
        copyItems(selectedItemIds);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboard && clipboard.items.length > 0) {
        e.preventDefault();
        pasteItems();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedItemIds.length > 0) {
          e.preventDefault();
          deleteItems(selectedItemIds);
        } else if (selectedPanelId && selectedVertexIndex !== null) {
          e.preventDefault();
          deleteSelectedVertex();
        } else if (selectedPanelId) {
          e.preventDefault();
          deletePanel(selectedPanelId);
        }
        return;
      }
      if (e.key.toLowerCase() === 'v') setToolMode('select');
      if (e.key.toLowerCase() === 'k') setToolMode('knife');
      if (e.key.toLowerCase() === 'h') setToolMode('pan');

      if (
        selectedItemIds.length > 0 &&
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 25 : 4;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const idSet = new Set(selectedItemIds);
        updateCurrentPage(
          (p) => ({
            ...p,
            items: p.items.map((it) =>
              idSet.has(it.id) && !it.locked ? { ...it, x: it.x + dx, y: it.y + dy } : it
            ),
          }),
          true
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    clipboard,
    copyItems,
    deleteItems,
    deletePanel,
    deleteSelectedVertex,
    duplicateItems,
    handleRedo,
    handleSave,
    handleUndo,
    pasteItems,
    selectedItemIds,
    selectedPanelId,
    selectedVertexIndex,
    updateCurrentPage,
  ]);

  const handleInsertImages = async (
    files: File[],
    targetPanelId: string | null,
    dropPoint?: Point
  ) => {
    if (!project || files.length === 0) return;
    const currentPage = project.pages[currentPageIndex];
    const resolvedPanelId =
      targetPanelId || selectedPanelId || currentPage.panels[0]?.id || null;
    const targetPanel = currentPage.panels.find((p) => p.id === resolvedPanelId) || null;
    const bbox = targetPanel ? getPanelBBox(targetPanel) : null;

    setStatusMsg(`Uploading ${files.length} image(s)...`);
    const createdItems: ImageItem[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const uploaded = await api.uploadAsset(project.id, file);
        const dims = await loadImageDimensions(uploaded.url);
        const natAspect = dims.width / Math.max(1, dims.height);

        let w = Math.min(900, dims.width);
        let h = w / natAspect;
        let cx = dropPoint ? dropPoint.x : PAGE_WIDTH / 2;
        let cy = dropPoint ? dropPoint.y : PAGE_HEIGHT / 2;

        if (bbox) {
          cx = dropPoint ? dropPoint.x : bbox.cx;
          cy = dropPoint ? dropPoint.y : bbox.cy;
          const boxAspect = bbox.width / Math.max(1, bbox.height);
          if (natAspect > boxAspect) {
            w = bbox.width * 0.95;
            h = w / natAspect;
          } else {
            h = bbox.height * 0.95;
            w = h * natAspect;
          }
        }

        createdItems.push({
          id: uid('img'),
          type: 'image',
          name: file.name.replace(/\.[^.]+$/, ''),
          panelId: targetPanel ? targetPanel.id : null,
          clipToPanel: Boolean(targetPanel),
          visible: true,
          locked: false,
          x: Math.round(cx + i * 25),
          y: Math.round(cy + i * 25),
          width: Math.round(w),
          height: Math.round(h),
          rotation: 0,
          flipX: false,
          flipY: false,
          opacity: 1,
          assetUrl: uploaded.url,
          assetFilename: uploaded.filename,
          naturalWidth: dims.width,
          naturalHeight: dims.height,
          aspectLocked: true,
        });
      } catch (err) {
        console.error(err);
        setStatusMsg(`Failed to upload ${file.name}`);
      }
    }

    if (createdItems.length > 0) {
      updateCurrentPage((p) => ({ ...p, items: [...p.items, ...createdItems] }), true);
      setSelectedItemIds([createdItems[createdItems.length - 1].id]);
      setSelectedPanelId(null);
      setToolMode('select');
      setStatusMsg(`Added ${createdItems.length} image(s)`);
    }
  };

  const handleAddBubble = (style: BubbleStyle, atPoint?: Point) => {
    if (!project) return;
    const preset = BUBBLE_PRESETS.find((b) => b.style === style) || BUBBLE_PRESETS[0];
    const currentPage = project.pages[currentPageIndex];
    const panel = atPoint
      ? findPanelAtPoint(atPoint, currentPage.panels)
      : currentPage.panels.find((p) => p.id === selectedPanelId) || null;
    const bb = panel ? getPanelBBox(panel) : null;
    const cx = atPoint ? atPoint.x : bb ? bb.cx : PAGE_WIDTH / 2;
    const cy = atPoint ? atPoint.y : bb ? bb.cy - bb.height * 0.15 : PAGE_HEIGHT * 0.35;
    const defaultCorner =
      style === 'dialogue' || style === 'whisper'
        ? project.settings.defaultBubbleCornerRadius ?? 100
        : style === 'narration'
        ? 6
        : 0;

    const item: BubbleItem = {
      id: uid('bubble'),
      type: 'bubble',
      name: preset.label,
      panelId: panel ? panel.id : null,
      clipToPanel: false,
      visible: true,
      locked: false,
      x: Math.round(cx),
      y: Math.round(cy),
      width: preset.defaultWidth,
      height: preset.defaultHeight,
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      style: preset.style,
      text: preset.defaultText,
      fontFamily: project.settings.defaultBubbleFontFamily || 'Comic Neue',
      fontSize:
        style === 'scream' || style === 'burst'
          ? preset.defaultFontSize
          : project.settings.defaultBubbleFontSize ?? preset.defaultFontSize,
      lineHeight: project.settings.defaultBubbleLineHeight ?? 1.18,
      fontWeight: preset.defaultWeight,
      fontStyle: 'normal',
      textColor: '#111111',
      fillColor: '#ffffff',
      strokeColor: '#111111',
      strokeWidth: project.settings.defaultBubbleStrokeWidth ?? 6,
      textAlign: 'center',
      hasTail: preset.defaultHasTail,
      tailTip: { x: -preset.defaultWidth * 0.25, y: preset.defaultHeight * 0.8 },
      tailWidth: 46,
      padding: project.settings.defaultBubblePadding ?? 12,
      cornerRadius: defaultCorner,
    };

    updateCurrentPage((p) => ({ ...p, items: [...p.items, item] }), true);
    setSelectedItemIds([item.id]);
    setSelectedPanelId(null);
    setToolMode('select');
  };

  const handleAddFreeText = (atPoint?: Point) => {
    const item: FreeTextItem = {
      id: uid('text'),
      type: 'text',
      name: 'Chapter Title',
      panelId: null,
      clipToPanel: false,
      visible: true,
      locked: false,
      x: Math.round(atPoint ? atPoint.x : PAGE_WIDTH / 2),
      y: Math.round(atPoint ? atPoint.y : 260),
      width: 1400,
      height: 180,
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      text: 'CHAPTER 1: THE BEGINNING',
      fontFamily: 'Anton',
      fontSize: 96,
      lineHeight: 1.15,
      fontWeight: 'bold',
      fontStyle: 'normal',
      textColor: '#111111',
      strokeColor: '#ffffff',
      strokeWidth: 0,
      textAlign: 'center',
      letterSpacing: 2,
    };
    updateCurrentPage((p) => ({ ...p, items: [...p.items, item] }), true);
    setSelectedItemIds([item.id]);
    setSelectedPanelId(null);
    setToolMode('select');
  };

  const handleAddSfx = (atPoint?: Point) => {
    if (!project) return;
    const currentPage = project.pages[currentPageIndex];
    const panel = atPoint
      ? findPanelAtPoint(atPoint, currentPage.panels)
      : currentPage.panels.find((p) => p.id === selectedPanelId) || null;
    const bb = panel ? getPanelBBox(panel) : null;
    const st = SFX_STYLE_PRESETS[0];

    const item: SfxItem = {
      id: uid('sfx'),
      type: 'sfx',
      name: 'SFX WHOOSH',
      panelId: panel ? panel.id : null,
      clipToPanel: false,
      visible: true,
      locked: false,
      x: Math.round(atPoint ? atPoint.x : bb ? bb.cx : PAGE_WIDTH / 2),
      y: Math.round(atPoint ? atPoint.y : bb ? bb.cy : PAGE_HEIGHT / 2),
      width: 700,
      height: 260,
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      text: 'WHOOSH!',
      fontFamily: 'Bangers',
      baseFontSize: 130,
      stylePreset: st.id,
      fillColor: st.fillColor,
      strokeColor: st.strokeColor,
      strokeWidth: st.strokeWidth,
      outerStrokeColor: st.outerStrokeColor,
      outerStrokeWidth: st.outerStrokeWidth,
      skewX: st.skewX,
      curvePoints: [
        { x: -320, y: 0 },
        { x: -110, y: 0 },
        { x: 110, y: 0 },
        { x: 320, y: 0 },
      ],
      spacingMode: 'auto',
      manualSpacing: 0,
      sizeRamp: 'uniform',
      rampStrength: 1.45,
      followCurveRotation: true,
      charOverrides: {},
    };
    updateCurrentPage((p) => ({ ...p, items: [...p.items, item] }), true);
    setSelectedItemIds([item.id]);
    setSelectedPanelId(null);
    setSelectedSfxCharIndex(null);
    setToolMode('select');
  };

  const handleAddManpu = (presetId: string, atPoint?: Point) => {
    if (!project) return;
    const preset = getManpuPreset(presetId);
    if (!preset) return;
    const currentPage = project.pages[currentPageIndex];
    const panel = atPoint
      ? findPanelAtPoint(atPoint, currentPage.panels)
      : currentPage.panels.find((p) => p.id === selectedPanelId) || null;
    const bb = panel ? getPanelBBox(panel) : null;
    const isEnv = preset.category === 'environment';

    const item: ManpuItem = {
      id: uid('manpu'),
      type: 'manpu',
      name: preset.name,
      panelId: panel ? panel.id : null,
      clipToPanel: isEnv && Boolean(panel),
      visible: true,
      locked: false,
      x: Math.round(atPoint ? atPoint.x : bb ? bb.cx : PAGE_WIDTH / 2),
      y: Math.round(atPoint ? atPoint.y : bb ? bb.cy : PAGE_HEIGHT / 2),
      width: isEnv && bb ? Math.round(bb.width) : preset.defaultWidth,
      height: isEnv && bb ? Math.round(bb.height) : preset.defaultHeight,
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      presetId: preset.id,
      color: preset.defaultColor,
      secondaryColor: preset.defaultSecondaryColor,
      strokeWidth: 6,
    };

    updateCurrentPage((p) => ({ ...p, items: [...p.items, item] }), true);
    setSelectedItemIds([item.id]);
    setSelectedPanelId(null);
    setToolMode('select');
  };

  const handleUploadCustomManpu = async (file: File) => {
    if (!project) return;
    try {
      const uploaded = await api.uploadAsset(project.id, file);
      const dims = await loadImageDimensions(uploaded.url);
      const asset: CustomManpuAsset = {
        id: uid('cmanpu'),
        name: file.name.replace(/\.[^.]+$/, ''),
        filename: uploaded.filename,
        url: uploaded.url,
        width: dims.width,
        height: dims.height,
      };
      setProject((prev) =>
        prev ? { ...prev, customManpu: [...(prev.customManpu || []), asset] } : prev
      );
      setDirty(true);
      handleAddCustomManpuItem(asset);
    } catch {
      setStatusMsg('Failed to upload custom manpu');
    }
  };

  const handleAddCustomManpuItem = (asset: CustomManpuAsset, atPoint?: Point) => {
    const aspect = asset.width / Math.max(1, asset.height);
    const w = 220;
    const h = Math.round(w / aspect);
    const item: ManpuItem = {
      id: uid('manpu'),
      type: 'manpu',
      name: asset.name,
      panelId: null,
      clipToPanel: false,
      visible: true,
      locked: false,
      x: Math.round(atPoint ? atPoint.x : PAGE_WIDTH / 2),
      y: Math.round(atPoint ? atPoint.y : PAGE_HEIGHT / 2),
      width: w,
      height: h,
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      presetId: 'custom',
      customUrl: asset.url,
      color: '#111111',
      secondaryColor: '#ffffff',
      strokeWidth: 6,
    };
    updateCurrentPage((p) => ({ ...p, items: [...p.items, item] }), true);
    setSelectedItemIds([item.id]);
    setSelectedPanelId(null);
    setToolMode('select');
  };

  const handleDropPreset = (payload: PresetDragPayload, dropPoint: Point) => {
    if (!project) return;
    if (payload.kind === 'bubble') handleAddBubble(payload.style, dropPoint);
    else if (payload.kind === 'manpu') handleAddManpu(payload.presetId, dropPoint);
    else if (payload.kind === 'custom-manpu') {
      const asset = (project.customManpu || []).find((a) => a.id === payload.assetId);
      if (asset) handleAddCustomManpuItem(asset, dropPoint);
    } else if (payload.kind === 'text') handleAddFreeText(dropPoint);
    else if (payload.kind === 'sfx') handleAddSfx(dropPoint);
  };

  const handleUploadFont = async (file: File) => {
    if (!project) return;
    try {
      const uploaded = await api.uploadFont(project.id, file);
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const family = cleanName.replace(/[^a-zA-Z0-9 _-]/g, '') || `CustomFont_${Date.now()}`;
      const font: CustomFont = {
        id: uid('font'),
        name: cleanName,
        family,
        filename: uploaded.filename,
        url: uploaded.url,
      };
      await registerCustomFontInBrowser(font);
      setProject((prev) =>
        prev ? { ...prev, customFonts: [...(prev.customFonts || []), font] } : prev
      );
      setDirty(true);
      setStatusMsg(`Imported font "${font.name}"`);
    } catch {
      setStatusMsg('Failed to upload font');
    }
  };

  const applyPanelsToCurrentPage = (newPanels: Panel[]) => {
    if (!project) return;
    const cur = project.pages[currentPageIndex];
    if (
      cur.panels.length > 0 &&
      cur.items.some((i) => i.clipToPanel) &&
      !window.confirm(
        'Replace panels on this page? Clipped items will be unclipped so you can reassign them.'
      )
    ) {
      return;
    }
    updateCurrentPage((p) => ({
      ...p,
      panels: newPanels,
      items: p.items.map((it) => ({ ...it, clipToPanel: false, panelId: null })),
    }));
    setSelectedPanelId(newPanels[0]?.id || null);
    setSelectedItemIds([]);
    setSelectedVertexIndex(null);
  };

  const handleApplyLayoutPreset = (presetId: string) => {
    if (!project) return;
    const preset = PAGE_LAYOUT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    applyPanelsToCurrentPage(preset.build(project.settings));
  };

  const handleApplyCustomGrid = (rows: number, cols: number) => {
    if (!project) return;
    applyPanelsToCurrentPage(buildCustomGridPanels(rows, cols, project.settings));
    setStatusMsg(`Applied ${rows}×${cols} custom panel grid`);
  };

  const handleUpdateSettings = (patch: Partial<ProjectSettings>) => {
    setProject((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));
    setDirty(true);
  };

  if (authState === 'checking') {
    return <div className="loading-screen">Checking access...</div>;
  }

  if (authState === 'locked') {
    return (
      <LockScreen
        onUnlocked={async () => {
          setAuthState('unlocked');
          await loadInitialProjects();
        }}
      />
    );
  }

  if (!project) {
    return <div className="loading-screen">Loading Manga Studio...</div>;
  }

  const currentPage = project.pages[currentPageIndex] || project.pages[0];
  const selectedPanel = currentPage.panels.find((p) => p.id === selectedPanelId) || null;

  const pickPrompt =
    pendingPickClipIds && pendingPickClipIds.length > 0
      ? pendingPickClipIds.length === 1
        ? `Click any panel on the page to clip "${
            currentPage.items.find((i) => i.id === pendingPickClipIds[0])?.name || 'item'
          }" into it`
        : `Click any panel on the page to clip ${pendingPickClipIds.length} selected items into it`
      : null;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-left">
          <div className="brand-mark">MANGA STUDIO</div>
          <button
            className="btn-ghost"
            onClick={async () => {
              try {
                setProjectsList(await api.listProjects());
              } catch {
                // keep cached list
              }
              setShowProjectsModal(true);
            }}
          >
            <FolderOpen size={15} /> Projects
          </button>
          <input
            className="project-name-input"
            value={project.name}
            onChange={(e) => {
              setProject((prev) => (prev ? { ...prev, name: e.target.value } : prev));
              setDirty(true);
            }}
            title="Rename project"
          />
          <button
            className={`btn-save ${dirty ? 'dirty' : ''}`}
            disabled={saving}
            onClick={() => handleSave(false)}
            title="Save to disk (Ctrl+S)"
          >
            <Save size={15} /> {saving ? 'Saving...' : dirty ? 'Save*' : 'Saved'}
          </button>
          <button
            className="icon-btn"
            disabled={reloading}
            onClick={handleReloadFromServer}
            title="Reload latest version from server (pulls edits made by MCP AI or teammate)"
          >
            <RefreshCw size={15} className={reloading ? 'spin' : ''} />
          </button>
        </div>

        <div className="top-center">
          <button className="icon-btn" disabled={!canUndo} onClick={handleUndo} title="Undo (Ctrl+Z)">
            <Undo2 size={16} />
          </button>
          <button className="icon-btn" disabled={!canRedo} onClick={handleRedo} title="Redo (Ctrl+Y)">
            <Redo2 size={16} />
          </button>
          <div className="divider-v" />
          <button
            className={`tool-pill ${toolMode === 'select' ? 'active' : ''}`}
            onClick={() => setToolMode('select')}
            title="Select & Transform (V)"
          >
            <MousePointer2 size={15} />
          </button>
          <button
            className={`tool-pill ${toolMode === 'knife' ? 'active' : ''}`}
            onClick={() => setToolMode('knife')}
            title="Knife Slice Panel (K)"
          >
            <Scissors size={15} />
          </button>
          <button
            className={`tool-pill ${toolMode === 'draw-rect' ? 'active' : ''}`}
            onClick={() => setToolMode('draw-rect')}
            title="Draw Rectangular Panel"
          >
            <Square size={15} />
          </button>
          <button
            className={`tool-pill ${toolMode === 'draw-ellipse' ? 'active' : ''}`}
            onClick={() => setToolMode('draw-ellipse')}
            title="Draw Circle/Ellipse Panel"
          >
            <Circle size={15} />
          </button>
          <button
            className={`tool-pill ${toolMode === 'draw-polygon' ? 'active' : ''}`}
            onClick={() => setToolMode('draw-polygon')}
            title="Draw Custom Polygon Panel"
          >
            <Hexagon size={15} />
          </button>
          <button
            className={`tool-pill ${toolMode === 'pan' ? 'active' : ''}`}
            onClick={() => setToolMode('pan')}
            title="Pan Canvas (H, Space, or Middle Mouse)"
          >
            <Hand size={15} />
          </button>
          <div className="divider-v" />
          <button
            className={`tool-pill ${showMargins ? 'active' : ''}`}
            onClick={() => setShowMargins((v) => !v)}
            title="Toggle 1.25cm A4 Margin Guide"
          >
            <Ruler size={15} />
          </button>
          <button
            className="btn-ghost"
            onClick={() => setShowGlobalSettingsModal(true)}
            title="Global Defaults & Batch Override (Borders, Fonts, Padding, Footer)"
          >
            <Settings2 size={15} /> Defaults
          </button>
          <button
            className="btn-ghost"
            onClick={() => setRestyleTarget({ open: true, item: null })}
            title="Batch Restyle Comic Artwork via Gemini API or Local Stable Diffusion"
          >
            <Sparkles size={15} /> Restyle AI
          </button>
        </div>

        <div className="top-right">
          <div className="page-switcher">
            <button
              className="icon-btn"
              disabled={currentPageIndex === 0}
              onClick={() => {
                setCurrentPageIndex((i) => Math.max(0, i - 1));
                setSelectedItemIds([]);
                setSelectedPanelId(null);
                setSelectedVertexIndex(null);
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <span>
              Page <b>{project.settings.startPageNumber + currentPageIndex}</b> /{' '}
              {project.pages.length}
            </span>
            <button
              className="icon-btn"
              disabled={currentPageIndex >= project.pages.length - 1}
              onClick={() => {
                setCurrentPageIndex((i) => Math.min(project.pages.length - 1, i + 1));
                setSelectedItemIds([]);
                setSelectedPanelId(null);
                setSelectedVertexIndex(null);
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <button className="btn-primary" onClick={() => setShowExportModal(true)}>
            <Download size={15} /> Export PNG / PDF
          </button>

          {authRequired && (
            <button
              className="icon-btn"
              title="Lock / Sign Out"
              onClick={async () => {
                if (dirty && !window.confirm('You have unsaved changes. Lock & sign out anyway?')) {
                  return;
                }
                await api.logoutSession();
                setProject(null);
                setAuthState('locked');
              }}
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>

      {conflictInfo && (
        <div className="conflict-banner">
          <span>
            Another session saved version <b>v{conflictInfo.serverVersion}</b> of this project.
          </span>
          <div className="inline-row">
            <button
              className="btn-secondary"
              onClick={async () => {
                const fresh = await api.loadProject(project.id);
                await applyLoadedProject(fresh);
                setStatusMsg(`Reloaded v${fresh.version}`);
              }}
            >
              Reload Server Version
            </button>
            <button className="btn-danger" onClick={() => handleSave(true)}>
              Overwrite With My Changes
            </button>
          </div>
        </div>
      )}

      <div className="studio-main">
        <LeftSidebar
          pages={project.pages}
          currentPageIndex={currentPageIndex}
          settings={project.settings}
          toolMode={toolMode}
          customManpu={project.customManpu || []}
          onSetToolMode={setToolMode}
          onApplyLayoutPreset={handleApplyLayoutPreset}
          onApplyCustomGrid={handleApplyCustomGrid}
          onAddBubble={(style) => handleAddBubble(style)}
          onAddFreeText={() => handleAddFreeText()}
          onAddSfx={() => handleAddSfx()}
          onAddManpu={(id) => handleAddManpu(id)}
          onAddCustomManpuItem={(asset) => handleAddCustomManpuItem(asset)}
          onUploadCustomManpu={handleUploadCustomManpu}
          onUploadImagesToSelected={(files) => handleInsertImages(files, selectedPanelId)}
          onSelectPage={(idx) => {
            setCurrentPageIndex(idx);
            setSelectedItemIds([]);
            setSelectedPanelId(null);
            setSelectedVertexIndex(null);
            setSelectedSfxCharIndex(null);
          }}
          onAddPages={(count) => {
            const added: Page[] = [];
            for (let i = 0; i < count; i++) added.push(createBlankPage(project.settings, true));
            updateAllPages((pages) => [...pages, ...added]);
            setCurrentPageIndex(project.pages.length);
            setSelectedItemIds([]);
            setSelectedPanelId(null);
          }}
          onDuplicatePage={(idx) => {
            const copy: Page = {
              ...JSON.parse(JSON.stringify(project.pages[idx])),
              id: uid('page'),
            };
            updateAllPages((pages) => {
              const next = [...pages];
              next.splice(idx + 1, 0, copy);
              return next;
            });
            setCurrentPageIndex(idx + 1);
          }}
          onDeletePage={(idx) => {
            if (project.pages.length <= 1) return;
            updateAllPages((pages) => pages.filter((_, i) => i !== idx));
            setCurrentPageIndex((cur) => Math.max(0, Math.min(cur, project.pages.length - 2)));
            setSelectedItemIds([]);
            setSelectedPanelId(null);
          }}
          onMovePage={(idx, dir) => {
            const target = idx + dir;
            if (target < 0 || target >= project.pages.length) return;
            updateAllPages((pages) => {
              const next = [...pages];
              const [moved] = next.splice(idx, 1);
              next.splice(target, 0, moved);
              return next;
            });
            setCurrentPageIndex(target);
          }}
          onTogglePageNumber={(idx) => {
            updateAllPages((pages) =>
              pages.map((p, i) => (i === idx ? { ...p, hidePageNumber: !p.hidePageNumber } : p))
            );
          }}
        />

        <MangaCanvas
          page={currentPage}
          pageIndex={currentPageIndex}
          settings={project.settings}
          toolMode={toolMode}
          linkNeighborEdges={linkNeighborEdges}
          pickPanelPrompt={pickPrompt}
          showMargins={showMargins}
          zoom={zoom}
          setZoom={setZoom}
          selectedItemIds={selectedItemIds}
          selectedPanelId={selectedPanelId}
          selectedVertexIndex={selectedVertexIndex}
          selectedSfxCharIndex={selectedSfxCharIndex}
          onSelectItems={setSelectedItemIds}
          onSelectPanel={setSelectedPanelId}
          onSelectVertex={setSelectedVertexIndex}
          onSelectSfxChar={setSelectedSfxCharIndex}
          onPickPanel={handleConfirmPickPanel}
          onCancelPickPanel={() => {
            setPendingPickClipIds(null);
            setToolMode('select');
          }}
          onUpdatePage={updateCurrentPage}
          onDropImages={(files, panelId, pt) => handleInsertImages(files, panelId, pt)}
          onDropPreset={handleDropPreset}
          onRequestInlineEdit={(item) => {
            setSelectedItemIds([item.id]);
            setTimeout(() => {
              textInputRef.current?.focus();
              textInputRef.current?.select();
            }, 20);
          }}
          hasClipboard={Boolean(clipboard && clipboard.items.length > 0)}
          clipboardCount={clipboard?.items.length || 0}
          onContextCopyItems={copyItems}
          onContextPasteItems={(pt) => pasteItems(pt)}
          onContextDuplicateItems={duplicateItems}
          onContextDeleteItems={deleteItems}
          onContextReorderItem={(id, dir) => reorderItem(id, dir)}
          onContextSmartClip={handleSmartClipItems}
          onContextPickPanel={handleStartPickPanel}
          onContextUnclip={handleUnclipItems}
          onContextRestoreAspect={handleRestoreImageAspect}
          onContextDeletePanel={deletePanel}
          onContextReorderPanel={reorderPanel}
          onToolFinish={() => setToolMode('select')}
        />

        <InspectorPanel
          page={currentPage}
          settings={project.settings}
          customFonts={project.customFonts || []}
          selectedItemIds={selectedItemIds}
          selectedPanel={selectedPanel}
          selectedVertexIndex={selectedVertexIndex}
          selectedSfxCharIndex={selectedSfxCharIndex}
          linkNeighborEdges={linkNeighborEdges}
          onToggleLinkNeighborEdges={setLinkNeighborEdges}
          onOpenGlobalSettings={() => setShowGlobalSettingsModal(true)}
          onRestoreImageAspect={handleRestoreImageAspect}
          onOpenRestyleImage={(item) => setRestyleTarget({ open: true, item })}
          textInputRef={textInputRef}
          onSelectItems={setSelectedItemIds}
          onSelectPanel={(id) => {
            setSelectedPanelId(id);
            setSelectedVertexIndex(null);
          }}
          onSelectSfxChar={setSelectedSfxCharIndex}
          onUpdateItem={updateItem}
          onDeleteItems={deleteItems}
          onDuplicateItems={duplicateItems}
          onAlignItems={alignItems}
          onReorderItem={reorderItem}
          onSmartClipItems={handleSmartClipItems}
          onStartPickPanelForItems={handleStartPickPanel}
          onUnclipItems={handleUnclipItems}
          onUpdatePanel={updatePanel}
          onDeletePanel={deletePanel}
          onDeleteSelectedVertex={deleteSelectedVertex}
          onReorderPanel={reorderPanel}
          onRenumberPanels={renumberPanels}
          onUpdateSettings={handleUpdateSettings}
          onUpdatePageBg={(color) => updateCurrentPage((p) => ({ ...p, backgroundColor: color }))}
          onUploadImagesToPanel={(files, panelId) => handleInsertImages(files, panelId)}
          onUploadFont={handleUploadFont}
        />
      </div>

      <footer className="status-bar">
        <span>{statusMsg}</span>
        <span>
          A4 (210 × 297 mm) • Margin {project.settings.marginMm} mm • Gutter{' '}
          {project.settings.defaultGutterMm} mm
        </span>
      </footer>

      {showProjectsModal && (
        <ProjectModal
          currentProjectId={project.id}
          projects={projectsList}
          onClose={() => setShowProjectsModal(false)}
          onCreateProject={async (name, pageCount) => {
            const fresh = createDefaultProject(name, pageCount);
            const created = await api.createProject(fresh);
            setProjectsList(await api.listProjects());
            await applyLoadedProject(created);
            setShowProjectsModal(false);
            setStatusMsg(`Created "${created.name}" (${pageCount} pages)`);
          }}
          onOpenProject={async (id) => {
            if (dirty && !window.confirm('You have unsaved changes. Switch project anyway?')) return;
            const loaded = await api.loadProject(id);
            await applyLoadedProject(loaded);
            setShowProjectsModal(false);
            setStatusMsg(`Opened "${loaded.name}"`);
          }}
          onDeleteProject={async (id) => {
            await api.deleteProject(id);
            setProjectsList(await api.listProjects());
          }}
          onMergeProject={async (sourceId) => {
            const merged = await api.mergeProjectPages(project.id, sourceId);
            await applyLoadedProject(merged);
            setProjectsList(await api.listProjects());
            setShowProjectsModal(false);
            setStatusMsg(`Appended pages! Total: ${merged.pages.length} pages`);
          }}
          onImportBackup={async (file) => {
            const imported = await api.importProjectBackup(file);
            setProjectsList(await api.listProjects());
            await applyLoadedProject(imported);
            setShowProjectsModal(false);
            setStatusMsg(`Restored backup "${imported.name}" (${imported.pages.length} pages)`);
          }}
        />
      )}

      {showExportModal && (
        <ExportModal
          project={project}
          currentPageIndex={currentPageIndex}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {showGlobalSettingsModal && (
        <GlobalSettingsModal
          settings={project.settings}
          customFonts={project.customFonts || []}
          pageCount={project.pages.length}
          currentPageNumber={project.settings.startPageNumber + currentPageIndex}
          onClose={() => setShowGlobalSettingsModal(false)}
          onUpdateSettings={handleUpdateSettings}
          onBatchOverridePanels={handleBatchOverridePanels}
          onBatchOverrideBubbles={handleBatchOverrideBubbles}
        />
      )}

      {restyleTarget.open && (
        <RestyleModal
          project={project}
          initialItem={restyleTarget.item}
          onClose={() => setRestyleTarget({ open: false, item: null })}
          onReplaceSingleItem={handleReplaceSingleImage}
          onReplaceSpecificItems={handleReplaceSpecificItems}
          onReplaceAssetEverywhere={handleReplaceAssetsEverywhere}
        />
      )}
    </div>
  );
};
