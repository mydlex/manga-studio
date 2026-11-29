import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal,
  FlipVertical,
  Folder,
  FolderOpen,
  ImagePlus,
  Lock,
  Maximize2,
  RotateCcw,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  BUNDLED_FONTS,
  BubbleItem,
  BubbleStyle,
  CanvasItem,
  CustomFont,
  FreeTextItem,
  ImageItem,
  ManpuItem,
  Page,
  PageNumberMode,
  Panel,
  Point,
  ProjectSettings,
  SfxItem,
  SfxSizeRamp,
  UNITS_PER_MM,
} from '../types';
import { BUBBLE_PRESETS } from '../utils/bubbles';
import { SFX_STYLE_PRESETS } from '../utils/sfx';
import { getPanelBBox } from '../utils/geometry';
import { NumberInput } from './NumberInput';

export type AlignMode = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';

interface InspectorPanelProps {
  page: Page;
  settings: ProjectSettings;
  customFonts: CustomFont[];
  selectedItemIds: string[];
  selectedPanel: Panel | null;
  selectedVertexIndex: number | null;
  selectedSfxCharIndex: number | null;
  linkNeighborEdges: boolean;
  onToggleLinkNeighborEdges: (v: boolean) => void;
  onOpenGlobalSettings: () => void;
  onRestoreImageAspect: (id: string) => void;
  onOpenRestyleImage: (item: ImageItem) => void;
  textInputRef: React.RefObject<HTMLTextAreaElement>;
  onSelectItems: (ids: string[]) => void;
  onSelectPanel: (id: string | null) => void;
  onSelectSfxChar: (idx: number | null) => void;
  onUpdateItem: (id: string, patch: Partial<CanvasItem>, commit?: boolean) => void;
  onDeleteItems: (ids: string[]) => void;
  onDuplicateItems: (ids: string[]) => void;
  onAlignItems: (ids: string[], mode: AlignMode) => void;
  onReorderItem: (id: string, dir: 'up' | 'down' | 'front' | 'back') => void;
  onSmartClipItems: (ids: string[]) => void;
  onStartPickPanelForItems: (ids: string[]) => void;
  onUnclipItems: (ids: string[]) => void;
  onUpdatePanel: (id: string, patch: Partial<Panel>, commit?: boolean) => void;
  onDeletePanel: (id: string) => void;
  onDeleteSelectedVertex: () => void;
  onReorderPanel: (id: string, dir: -1 | 1) => void;
  onRenumberPanels: () => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => void;
  onUpdatePageBg: (color: string) => void;
  onUploadImagesToPanel: (files: File[], panelId: string) => void;
  onUploadFont: (file: File) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  page,
  settings,
  customFonts,
  selectedItemIds,
  selectedPanel,
  selectedVertexIndex,
  selectedSfxCharIndex,
  linkNeighborEdges,
  onToggleLinkNeighborEdges,
  onOpenGlobalSettings,
  onRestoreImageAspect,
  onOpenRestyleImage,
  textInputRef,
  onSelectItems,
  onSelectPanel,
  onSelectSfxChar,
  onUpdateItem,
  onDeleteItems,
  onDuplicateItems,
  onAlignItems,
  onReorderItem,
  onSmartClipItems,
  onStartPickPanelForItems,
  onUnclipItems,
  onUpdatePanel,
  onDeletePanel,
  onDeleteSelectedVertex,
  onReorderPanel,
  onRenumberPanels,
  onUpdateSettings,
  onUpdatePageBg,
  onUploadImagesToPanel,
  onUploadFont,
}) => {
  const fontInputRef = useRef<HTMLInputElement>(null);
  const panelImgInputRef = useRef<HTMLInputElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const layersScrollRef = useRef<HTMLDivElement>(null);
  const [collapsedPanels, setCollapsedPanels] = useState<Record<string, boolean>>({});
  const [unclippedCollapsed, setUnclippedCollapsed] = useState(false);
  const [layersHeightPx, setLayersHeightPx] = useState(260);
  const [resizingSplit, setResizingSplit] = useState(false);

  const selectedItems = page.items.filter((it) => selectedItemIds.includes(it.id));
  const selectedItem = selectedItems.length === 1 ? selectedItems[0] : null;
  const primarySelectedId = selectedItemIds[selectedItemIds.length - 1] || null;
  const isMultiSelect = selectedItems.length > 1;

  // Auto-expand only the selected item's / panel's folder, collapse others, and scroll to it!
  useEffect(() => {
    const primaryItem = primarySelectedId
      ? page.items.find((it) => it.id === primarySelectedId) || null
      : null;

    if (primaryItem) {
      const nextCollapsed: Record<string, boolean> = {};
      if (primaryItem.clipToPanel && primaryItem.panelId) {
        for (const p of page.panels) {
          nextCollapsed[p.id] = p.id !== primaryItem.panelId;
        }
        setCollapsedPanels(nextCollapsed);
        setUnclippedCollapsed(true);
      } else {
        for (const p of page.panels) {
          nextCollapsed[p.id] = true;
        }
        setCollapsedPanels(nextCollapsed);
        setUnclippedCollapsed(false);
      }
      requestAnimationFrame(() => {
        const row = layersScrollRef.current?.querySelector(
          `[data-layer-id="${primaryItem.id}"]`
        );
        row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    } else if (selectedPanel) {
      const nextCollapsed: Record<string, boolean> = {};
      for (const p of page.panels) {
        nextCollapsed[p.id] = p.id !== selectedPanel.id;
      }
      setCollapsedPanels(nextCollapsed);
      setUnclippedCollapsed(true);
      requestAnimationFrame(() => {
        const row = layersScrollRef.current?.querySelector(
          `[data-panel-layer-id="${selectedPanel.id}"]`
        );
        row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  }, [primarySelectedId, selectedPanel?.id]);

  // Draggable horizontal split between Properties (top) and Page Layers (bottom)
  useEffect(() => {
    if (!resizingSplit) return;
    const onMove = (e: PointerEvent) => {
      const rect = asideRef.current?.getBoundingClientRect();
      if (!rect) return;
      const fromBottom = rect.bottom - e.clientY;
      const maxH = Math.max(180, rect.height - 160);
      setLayersHeightPx(Math.max(120, Math.min(maxH, Math.round(fromBottom))));
    };
    const onUp = () => setResizingSplit(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [resizingSplit]);

  const getLayerTag = (type: CanvasItem['type']): { label: string; cls: string } => {
    switch (type) {
      case 'image':
        return { label: 'IMG', cls: 'tag-img' };
      case 'bubble':
        return { label: 'BUB', cls: 'tag-bub' };
      case 'text':
        return { label: 'TXT', cls: 'tag-txt' };
      case 'sfx':
        return { label: 'SFX', cls: 'tag-sfx' };
      case 'manpu':
        return { label: 'MNP', cls: 'tag-mnp' };
    }
  };

  const allFonts = [
    ...BUNDLED_FONTS.map((f) => ({ label: f.label, family: f.family })),
    ...customFonts.map((f) => ({ label: `${f.name} (Custom)`, family: f.family })),
  ];

  const togglePanelCollapse = (panelId: string) => {
    setCollapsedPanels((prev) => ({ ...prev, [panelId]: !prev[panelId] }));
  };

  const allCollapsed =
    page.panels.length > 0 && page.panels.every((p) => collapsedPanels[p.id]);

  const toggleAllFolders = () => {
    const next: Record<string, boolean> = {};
    for (const p of page.panels) next[p.id] = !allCollapsed;
    setCollapsedPanels(next);
  };

  const fitImageToPanel = (img: ImageItem, mode: 'contain' | 'cover') => {
    const panel = page.panels.find((p) => p.id === img.panelId);
    if (!panel) return;
    const bb = getPanelBBox(panel);
    const natAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
    const boxAspect = bb.width / Math.max(1, bb.height);
    let w = bb.width;
    let h = bb.height;
    if (mode === 'cover') {
      if (natAspect > boxAspect) {
        h = bb.height;
        w = h * natAspect;
      } else {
        w = bb.width;
        h = w / natAspect;
      }
    } else {
      if (natAspect > boxAspect) {
        w = bb.width;
        h = w / natAspect;
      } else {
        h = bb.height;
        w = h * natAspect;
      }
    }
    onUpdateItem(
      img.id,
      {
        x: Math.round(bb.cx),
        y: Math.round(bb.cy),
        width: Math.round(w),
        height: Math.round(h),
        rotation: 0,
      },
      true
    );
  };

  const applySfxCurveShape = (sfx: SfxItem, shape: 'straight' | 'arch' | 'wave' | 'diag-up') => {
    const presets: Record<typeof shape, [Point, Point, Point, Point]> = {
      straight: [
        { x: -320, y: 0 },
        { x: -110, y: 0 },
        { x: 110, y: 0 },
        { x: 320, y: 0 },
      ],
      arch: [
        { x: -340, y: 80 },
        { x: -130, y: -110 },
        { x: 130, y: -110 },
        { x: 340, y: 80 },
      ],
      wave: [
        { x: -340, y: 40 },
        { x: -120, y: -140 },
        { x: 120, y: 140 },
        { x: 340, y: -40 },
      ],
      'diag-up': [
        { x: -300, y: 150 },
        { x: -100, y: 50 },
        { x: 100, y: -50 },
        { x: 300, y: -150 },
      ],
    };
    onUpdateItem(sfx.id, { curvePoints: presets[shape] } as Partial<SfxItem>, true);
  };

  const renderFontSelect = (value: string, onChange: (family: string) => void) => (
    <div className="inline-row">
      <select className="input-full" value={value} onChange={(e) => onChange(e.target.value)}>
        {allFonts.map((f) => (
          <option key={f.family} value={f.family}>
            {f.label}
          </option>
        ))}
      </select>
      <button
        className="icon-btn"
        title="Upload custom .ttf / .otf font"
        onClick={() => fontInputRef.current?.click()}
      >
        <Upload size={14} />
      </button>
    </div>
  );

  const handleLayerItemClick = (e: React.MouseEvent, itemId: string) => {
    onSelectPanel(null);
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      if (selectedItemIds.includes(itemId)) {
        onSelectItems(selectedItemIds.filter((id) => id !== itemId));
      } else {
        onSelectItems([...selectedItemIds, itemId]);
      }
    } else {
      onSelectItems([itemId]);
    }
  };

  const showBubbleRoundness =
    selectedItem?.type === 'bubble' &&
    ['dialogue', 'whisper', 'narration', 'double-box'].includes(selectedItem.style);

  return (
    <aside ref={asideRef} className="right-inspector">
      <input
        ref={fontInputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadFont(f);
          e.target.value = '';
        }}
      />

      <div className="inspector-props-pane">
        {/* === MULTI-SELECT INSPECTOR === */}
        {isMultiSelect && (
          <div className="inspector-section">
            <div className="inspector-header">
              <span className="inspector-badge">MULTI</span>
              <strong style={{ fontSize: 13, flex: 1 }}>
                {selectedItems.length} Items Selected
              </strong>
              <button
                className="icon-btn"
                title="Duplicate all (Ctrl+D)"
                onClick={() => onDuplicateItems(selectedItemIds)}
              >
                <Copy size={14} />
              </button>
              <button
                className="icon-btn danger"
                title="Delete all (Del)"
                onClick={() => onDeleteItems(selectedItemIds)}
              >
                <Trash2 size={14} />
              </button>
            </div>

            <div className="field-group">
              <div className="field-label">Align Selected Items</div>
              <div className="btn-row-3">
                <button className="btn-xs" onClick={() => onAlignItems(selectedItemIds, 'left')}>
                  Align Left
                </button>
                <button className="btn-xs" onClick={() => onAlignItems(selectedItemIds, 'center-x')}>
                  Center H
                </button>
                <button className="btn-xs" onClick={() => onAlignItems(selectedItemIds, 'right')}>
                  Align Right
                </button>
                <button className="btn-xs" onClick={() => onAlignItems(selectedItemIds, 'top')}>
                  Align Top
                </button>
                <button className="btn-xs" onClick={() => onAlignItems(selectedItemIds, 'center-y')}>
                  Center V
                </button>
                <button className="btn-xs" onClick={() => onAlignItems(selectedItemIds, 'bottom')}>
                  Align Bot
                </button>
              </div>
            </div>

            <div className="field-group highlight-box">
              <div className="field-label">Panel Clipping</div>
              <div className="inline-row">
                <button
                  className="btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => onStartPickPanelForItems(selectedItemIds)}
                >
                  <Crosshair size={13} /> Clip All to Panel...
                </button>
                <button
                  className="btn-xs"
                  onClick={() => onUnclipItems(selectedItemIds)}
                >
                  Unclip All
                </button>
              </div>
            </div>

            <p className="helper-text">
              Drag any selected item on the canvas to move all {selectedItems.length} together (hold Shift for horizontal/vertical lock).
            </p>
          </div>
        )}

        {/* === SINGLE SELECTED ITEM INSPECTOR === */}
        {selectedItem && (
          <div className="inspector-section">
            <div className="inspector-header">
              <span className="inspector-badge">{selectedItem.type.toUpperCase()}</span>
              <input
                className="inspector-title-input"
                value={selectedItem.name}
                onChange={(e) => onUpdateItem(selectedItem.id, { name: e.target.value }, false)}
              />
              <button
                className="icon-btn"
                title="Duplicate (Ctrl+D)"
                onClick={() => onDuplicateItems([selectedItem.id])}
              >
                <Copy size={14} />
              </button>
              <button
                className="icon-btn danger"
                title="Delete (Del)"
                onClick={() => onDeleteItems([selectedItem.id])}
              >
                <Trash2 size={14} />
              </button>
            </div>

            {/* Smart Clipping & Interactive Pick Panel */}
            <div className="field-group highlight-box">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={selectedItem.clipToPanel}
                  onChange={(e) => {
                    if (e.target.checked) {
                      onSmartClipItems([selectedItem.id]);
                    } else {
                      onUnclipItems([selectedItem.id]);
                    }
                  }}
                />
                <span>
                  <b>Clip to Panel</b> (auto-detects panel beneath)
                </span>
              </label>

              {selectedItem.clipToPanel && (
                <div className="inline-row" style={{ marginTop: 7 }}>
                  <span className="badge" style={{ padding: '4px 7px', fontSize: 11 }}>
                    {page.panels.find((p) => p.id === selectedItem.panelId)?.name || 'Unassigned'}
                  </span>
                  <button
                    className="btn-secondary"
                    style={{ flex: 1, padding: '4px 8px', fontSize: 11.5 }}
                    onClick={() => onStartPickPanelForItems([selectedItem.id])}
                  >
                    <Crosshair size={13} /> Click Panel on Page...
                  </button>
                </div>
              )}
            </div>

            {/* Transform Controls */}
            <div className="field-group">
              <div className="field-label-row">
                <span>Transform</span>
                <div className="btn-mini-group">
                  <button
                    className={`icon-btn ${selectedItem.flipX ? 'active' : ''}`}
                    title="Flip Horizontal"
                    onClick={() => onUpdateItem(selectedItem.id, { flipX: !selectedItem.flipX }, true)}
                  >
                    <FlipHorizontal size={14} />
                  </button>
                  <button
                    className={`icon-btn ${selectedItem.flipY ? 'active' : ''}`}
                    title="Flip Vertical"
                    onClick={() => onUpdateItem(selectedItem.id, { flipY: !selectedItem.flipY }, true)}
                  >
                    <FlipVertical size={14} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Reset Rotation"
                    onClick={() => onUpdateItem(selectedItem.id, { rotation: 0 }, true)}
                  >
                    <RotateCcw size={13} />
                  </button>
                </div>
              </div>

              <div className="grid-2">
                <label className="num-field">
                  <span>X</span>
                  <NumberInput
                    value={Math.round(selectedItem.x)}
                    onChange={(val) => onUpdateItem(selectedItem.id, { x: val })}
                  />
                </label>
                <label className="num-field">
                  <span>Y</span>
                  <NumberInput
                    value={Math.round(selectedItem.y)}
                    onChange={(val) => onUpdateItem(selectedItem.id, { y: val })}
                  />
                </label>
                {selectedItem.type !== 'sfx' && (
                  <>
                    <label className="num-field">
                      <span>W</span>
                      <NumberInput
                        min={20}
                        value={Math.round(selectedItem.width)}
                        onChange={(w) => {
                          if (selectedItem.type === 'image' && selectedItem.aspectLocked) {
                            const ratio =
                              selectedItem.naturalWidth / Math.max(1, selectedItem.naturalHeight);
                            onUpdateItem(selectedItem.id, { width: w, height: Math.round(w / ratio) });
                          } else {
                            onUpdateItem(selectedItem.id, { width: w });
                          }
                        }}
                      />
                    </label>
                    <label className="num-field">
                      <span>H</span>
                      <NumberInput
                        min={20}
                        value={Math.round(selectedItem.height)}
                        onChange={(h) => {
                          if (selectedItem.type === 'image' && selectedItem.aspectLocked) {
                            const ratio =
                              selectedItem.naturalWidth / Math.max(1, selectedItem.naturalHeight);
                            onUpdateItem(selectedItem.id, { height: h, width: Math.round(h * ratio) });
                          } else {
                            onUpdateItem(selectedItem.id, { height: h });
                          }
                        }}
                      />
                    </label>
                  </>
                )}
              </div>

              <div className="slider-row">
                <span>Rotate</span>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={selectedItem.rotation}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { rotation: Number(e.target.value) }, false)
                  }
                />
                <span className="val">{Math.round(selectedItem.rotation)}°</span>
              </div>

              <div className="slider-row">
                <span>Opacity</span>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={selectedItem.opacity}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { opacity: Number(e.target.value) }, false)
                  }
                />
                <span className="val">{Math.round(selectedItem.opacity * 100)}%</span>
              </div>

              <div className="btn-row-4">
                <button className="btn-xs" onClick={() => onReorderItem(selectedItem.id, 'back')}>
                  Back
                </button>
                <button className="btn-xs" onClick={() => onReorderItem(selectedItem.id, 'down')}>
                  Down
                </button>
                <button className="btn-xs" onClick={() => onReorderItem(selectedItem.id, 'up')}>
                  Up
                </button>
                <button className="btn-xs" onClick={() => onReorderItem(selectedItem.id, 'front')}>
                  Front
                </button>
              </div>
            </div>

            {/* IMAGE-SPECIFIC CONTROLS */}
            {selectedItem.type === 'image' && (
              <div className="field-group">
                <div className="field-label">Image Options</div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={selectedItem.aspectLocked}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { aspectLocked: e.target.checked } as Partial<ImageItem>,
                        true
                      )
                    }
                  />
                  <span>Lock Aspect Ratio (hold Shift on corners to toggle)</span>
                </label>
                <button
                  className="btn-secondary full-width"
                  style={{ marginTop: 8 }}
                  onClick={() => onRestoreImageAspect(selectedItem.id)}
                >
                  <RotateCcw size={13} /> Restore Original Aspect Ratio
                </button>
                <button
                  className="btn-accent full-width"
                  style={{ marginTop: 6 }}
                  onClick={() => onOpenRestyleImage(selectedItem)}
                >
                  <Sparkles size={14} /> Restyle Art (Gemini / SD)
                </button>
                {selectedItem.panelId && (
                  <div className="inline-row" style={{ marginTop: 8 }}>
                    <button
                      className="btn-secondary"
                      style={{ flex: 1 }}
                      onClick={() => fitImageToPanel(selectedItem, 'cover')}
                    >
                      <Maximize2 size={13} /> Fill Panel
                    </button>
                    <button
                      className="btn-secondary"
                      style={{ flex: 1 }}
                      onClick={() => fitImageToPanel(selectedItem, 'contain')}
                    >
                      Fit Inside
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* BUBBLE-SPECIFIC CONTROLS */}
            {selectedItem.type === 'bubble' && (
              <div className="field-group">
                <div className="field-label">Dialogue Text</div>
                <textarea
                  ref={textInputRef}
                  rows={3}
                  className="textarea-full"
                  value={selectedItem.text}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { text: e.target.value } as Partial<BubbleItem>, false)
                  }
                  placeholder="Type dialogue here..."
                />

                <div className="field-label" style={{ marginTop: 8 }}>
                  Bubble Style
                </div>
                <select
                  className="input-full"
                  value={selectedItem.style}
                  onChange={(e) => {
                    const nextStyle = e.target.value as BubbleStyle;
                    const defaultCorner =
                      nextStyle === 'dialogue' || nextStyle === 'whisper'
                        ? 100
                        : nextStyle === 'narration'
                        ? 6
                        : 0;
                    onUpdateItem(
                      selectedItem.id,
                      { style: nextStyle, cornerRadius: defaultCorner } as Partial<BubbleItem>,
                      true
                    );
                  }}
                >
                  {BUBBLE_PRESETS.map((b) => (
                    <option key={b.style} value={b.style}>
                      {b.label}
                    </option>
                  ))}
                </select>

                {/* Customizable Corner Roundness */}
                {showBubbleRoundness && (
                  <div className="slider-row" style={{ marginTop: 6 }}>
                    <span>Round</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={
                        selectedItem.cornerRadius ??
                        (selectedItem.style === 'dialogue' || selectedItem.style === 'whisper'
                          ? 100
                          : selectedItem.style === 'narration'
                          ? 6
                          : 0)
                      }
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { cornerRadius: Number(e.target.value) } as Partial<BubbleItem>,
                          false
                        )
                      }
                    />
                    <span className="val">
                      {selectedItem.cornerRadius ??
                        (selectedItem.style === 'dialogue' || selectedItem.style === 'whisper'
                          ? 100
                          : selectedItem.style === 'narration'
                          ? 6
                          : 0)}
                      %
                    </span>
                  </div>
                )}

                <div className="field-label" style={{ marginTop: 8 }}>
                  Font
                </div>
                {renderFontSelect(selectedItem.fontFamily, (family) =>
                  onUpdateItem(selectedItem.id, { fontFamily: family } as Partial<BubbleItem>, true)
                )}

                <div className="grid-2" style={{ marginTop: 6 }}>
                  <label className="num-field">
                    <span>Size</span>
                    <NumberInput
                      min={12}
                      max={220}
                      value={selectedItem.fontSize}
                      onChange={(val) =>
                        onUpdateItem(selectedItem.id, { fontSize: val } as Partial<BubbleItem>, false)
                      }
                    />
                  </label>
                  <label className="num-field">
                    <span>Line H</span>
                    <NumberInput
                      step={0.05}
                      min={0.85}
                      max={2.4}
                      value={selectedItem.lineHeight}
                      onChange={(val) =>
                        onUpdateItem(selectedItem.id, { lineHeight: val } as Partial<BubbleItem>, false)
                      }
                    />
                  </label>
                </div>

                <div className="btn-row-4" style={{ marginTop: 6 }}>
                  <button
                    className={`btn-xs ${selectedItem.fontWeight === 'bold' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateItem(
                        selectedItem.id,
                        {
                          fontWeight: selectedItem.fontWeight === 'bold' ? 'normal' : 'bold',
                        } as Partial<BubbleItem>,
                        true
                      )
                    }
                  >
                    <b>B</b>
                  </button>
                  <button
                    className={`btn-xs ${selectedItem.fontStyle === 'italic' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateItem(
                        selectedItem.id,
                        {
                          fontStyle: selectedItem.fontStyle === 'italic' ? 'normal' : 'italic',
                        } as Partial<BubbleItem>,
                        true
                      )
                    }
                  >
                    <i>I</i>
                  </button>
                  <button
                    className={`btn-xs ${selectedItem.textAlign === 'left' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateItem(selectedItem.id, { textAlign: 'left' } as Partial<BubbleItem>, true)
                    }
                  >
                    Left
                  </button>
                  <button
                    className={`btn-xs ${selectedItem.textAlign === 'center' ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateItem(selectedItem.id, { textAlign: 'center' } as Partial<BubbleItem>, true)
                    }
                  >
                    Center
                  </button>
                </div>

                <div className="color-row-3" style={{ marginTop: 8 }}>
                  <label>
                    <span>Text</span>
                    <input
                      type="color"
                      value={selectedItem.textColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { textColor: e.target.value } as Partial<BubbleItem>)
                      }
                    />
                  </label>
                  <label>
                    <span>Fill</span>
                    <input
                      type="color"
                      value={selectedItem.fillColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { fillColor: e.target.value } as Partial<BubbleItem>)
                      }
                    />
                  </label>
                  <label>
                    <span>Border</span>
                    <input
                      type="color"
                      value={selectedItem.strokeColor}
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { strokeColor: e.target.value } as Partial<BubbleItem>
                        )
                      }
                    />
                  </label>
                </div>

                <div className="slider-row">
                  <span>Border</span>
                  <input
                    type="range"
                    min={0}
                    max={18}
                    value={selectedItem.strokeWidth}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { strokeWidth: Number(e.target.value) } as Partial<BubbleItem>,
                        false
                      )
                    }
                  />
                  <span className="val">{selectedItem.strokeWidth}</span>
                </div>

                <div className="slider-row">
                  <span>Padding</span>
                  <input
                    type="range"
                    min={0}
                    max={120}
                    value={selectedItem.padding}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { padding: Number(e.target.value) } as Partial<BubbleItem>,
                        false
                      )
                    }
                  />
                  <span className="val">{selectedItem.padding}</span>
                </div>

                <label className="checkbox-row" style={{ marginTop: 6 }}>
                  <input
                    type="checkbox"
                    checked={selectedItem.hasTail}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, { hasTail: e.target.checked } as Partial<BubbleItem>, true)
                    }
                  />
                  <span>Show Tail (orange = tip, purple = curve)</span>
                </label>
                {selectedItem.hasTail && (
                  <>
                    {selectedItem.style !== 'thought' && (
                      <div className="slider-row">
                        <span>Tail W</span>
                        <input
                          type="range"
                          min={20}
                          max={110}
                          value={selectedItem.tailWidth}
                          onChange={(e) =>
                            onUpdateItem(
                              selectedItem.id,
                              { tailWidth: Number(e.target.value) } as Partial<BubbleItem>,
                              false
                            )
                          }
                        />
                        <span className="val">{selectedItem.tailWidth}</span>
                      </div>
                    )}
                    {selectedItem.tailControl && (
                      <button
                        className="btn-xs"
                        style={{ marginTop: 6 }}
                        onClick={() =>
                          onUpdateItem(
                            selectedItem.id,
                            { tailControl: undefined } as Partial<BubbleItem>,
                            true
                          )
                        }
                      >
                        Straighten Tail Curve
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* FREE TEXT CONTROLS */}
            {selectedItem.type === 'text' && (
              <div className="field-group">
                <div className="field-label">Text Content</div>
                <textarea
                  ref={textInputRef}
                  rows={3}
                  className="textarea-full"
                  value={selectedItem.text}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { text: e.target.value } as Partial<FreeTextItem>, false)
                  }
                />
                <div className="field-label" style={{ marginTop: 8 }}>
                  Font
                </div>
                {renderFontSelect(selectedItem.fontFamily, (family) =>
                  onUpdateItem(selectedItem.id, { fontFamily: family } as Partial<FreeTextItem>, true)
                )}
                <div className="grid-2" style={{ marginTop: 6 }}>
                  <label className="num-field">
                    <span>Size</span>
                    <NumberInput
                      min={12}
                      max={320}
                      value={selectedItem.fontSize}
                      onChange={(val) =>
                        onUpdateItem(selectedItem.id, { fontSize: val } as Partial<FreeTextItem>)
                      }
                    />
                  </label>
                  <label className="num-field">
                    <span>Outline</span>
                    <NumberInput
                      min={0}
                      max={40}
                      value={selectedItem.strokeWidth}
                      onChange={(val) =>
                        onUpdateItem(selectedItem.id, { strokeWidth: val } as Partial<FreeTextItem>)
                      }
                    />
                  </label>
                </div>
                <div className="color-row-3" style={{ marginTop: 8 }}>
                  <label>
                    <span>Text</span>
                    <input
                      type="color"
                      value={selectedItem.textColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { textColor: e.target.value } as Partial<FreeTextItem>)
                      }
                    />
                  </label>
                  <label>
                    <span>Outline</span>
                    <input
                      type="color"
                      value={selectedItem.strokeColor}
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { strokeColor: e.target.value } as Partial<FreeTextItem>
                        )
                      }
                    />
                  </label>
                  <label>
                    <span>Align</span>
                    <select
                      value={selectedItem.textAlign}
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { textAlign: e.target.value as 'left' | 'center' | 'right' } as Partial<FreeTextItem>,
                          true
                        )
                      }
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </div>
              </div>
            )}

            {/* MANPU CONTROLS */}
            {selectedItem.type === 'manpu' && selectedItem.presetId !== 'custom' && (
              <div className="field-group">
                <div className="field-label">Manpu Style</div>
                <div className="color-row-3">
                  <label>
                    <span>Primary</span>
                    <input
                      type="color"
                      value={selectedItem.color}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { color: e.target.value } as Partial<ManpuItem>)
                      }
                    />
                  </label>
                  <label>
                    <span>Accent</span>
                    <input
                      type="color"
                      value={selectedItem.secondaryColor}
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { secondaryColor: e.target.value } as Partial<ManpuItem>
                        )
                      }
                    />
                  </label>
                  <label>
                    <span>Stroke</span>
                    <NumberInput
                      min={1}
                      max={16}
                      value={selectedItem.strokeWidth}
                      onChange={(val) =>
                        onUpdateItem(selectedItem.id, { strokeWidth: val } as Partial<ManpuItem>)
                      }
                    />
                  </label>
                </div>
              </div>
            )}

            {/* TYPER-STYLE SFX CONTROLS */}
            {selectedItem.type === 'sfx' && (
              <div className="field-group">
                <div className="field-label">SFX Text</div>
                <textarea
                  ref={textInputRef}
                  rows={2}
                  className="textarea-full"
                  value={selectedItem.text}
                  onChange={(e) =>
                    onUpdateItem(selectedItem.id, { text: e.target.value } as Partial<SfxItem>, false)
                  }
                  placeholder="BOOM! WHOOSH!"
                />

                <div className="field-label" style={{ marginTop: 8 }}>
                  Style Presets
                </div>
                <div className="chip-grid">
                  {SFX_STYLE_PRESETS.map((st) => (
                    <button
                      key={st.id}
                      className={`chip-btn ${selectedItem.stylePreset === st.id ? 'active' : ''}`}
                      onClick={() =>
                        onUpdateItem(
                          selectedItem.id,
                          {
                            stylePreset: st.id,
                            fillColor: st.fillColor,
                            strokeColor: st.strokeColor,
                            strokeWidth: st.strokeWidth,
                            outerStrokeColor: st.outerStrokeColor,
                            outerStrokeWidth: st.outerStrokeWidth,
                            skewX: st.skewX,
                          } as Partial<SfxItem>,
                          true
                        )
                      }
                    >
                      {st.label}
                    </button>
                  ))}
                </div>

                <div className="field-label" style={{ marginTop: 8 }}>
                  Font
                </div>
                {renderFontSelect(selectedItem.fontFamily, (family) =>
                  onUpdateItem(selectedItem.id, { fontFamily: family } as Partial<SfxItem>, true)
                )}

                <div className="slider-row" style={{ marginTop: 6 }}>
                  <span>Size</span>
                  <input
                    type="range"
                    min={40}
                    max={260}
                    value={selectedItem.baseFontSize}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { baseFontSize: Number(e.target.value) } as Partial<SfxItem>,
                        false
                      )
                    }
                  />
                  <NumberInput
                    min={20}
                    max={360}
                    value={selectedItem.baseFontSize}
                    onChange={(val) =>
                      onUpdateItem(selectedItem.id, { baseFontSize: val } as Partial<SfxItem>, false)
                    }
                    className="input-tiny-num"
                  />
                </div>

                <div className="slider-row">
                  <span>Slant</span>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    value={selectedItem.skewX}
                    onChange={(e) =>
                      onUpdateItem(selectedItem.id, { skewX: Number(e.target.value) } as Partial<SfxItem>)
                    }
                  />
                  <span className="val">{selectedItem.skewX}°</span>
                </div>

                <div className="color-row-3" style={{ marginTop: 6 }}>
                  <label>
                    <span>Fill</span>
                    <input
                      type="color"
                      value={selectedItem.fillColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { fillColor: e.target.value } as Partial<SfxItem>)
                      }
                    />
                  </label>
                  <label>
                    <span>Stroke 1</span>
                    <input
                      type="color"
                      value={selectedItem.strokeColor}
                      onChange={(e) =>
                        onUpdateItem(selectedItem.id, { strokeColor: e.target.value } as Partial<SfxItem>)
                      }
                    />
                  </label>
                  <label>
                    <span>Stroke 2</span>
                    <input
                      type="color"
                      value={selectedItem.outerStrokeColor}
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { outerStrokeColor: e.target.value } as Partial<SfxItem>
                        )
                      }
                    />
                  </label>
                </div>

                <div className="field-label" style={{ marginTop: 8 }}>
                  Curve &amp; Letter Spacing
                </div>
                <div className="btn-row-4">
                  <button className="btn-xs" onClick={() => applySfxCurveShape(selectedItem, 'straight')}>
                    Straight
                  </button>
                  <button className="btn-xs" onClick={() => applySfxCurveShape(selectedItem, 'arch')}>
                    Arch
                  </button>
                  <button className="btn-xs" onClick={() => applySfxCurveShape(selectedItem, 'wave')}>
                    S-Wave
                  </button>
                  <button className="btn-xs" onClick={() => applySfxCurveShape(selectedItem, 'diag-up')}>
                    Diag ↗
                  </button>
                </div>

                <div className="inline-row" style={{ marginTop: 6 }}>
                  <select
                    className="input-full"
                    value={selectedItem.spacingMode}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { spacingMode: e.target.value as 'auto' | 'manual' } as Partial<SfxItem>,
                        true
                      )
                    }
                  >
                    <option value="auto">Auto-fit along curve length</option>
                    <option value="manual">Manual letter spacing</option>
                  </select>
                </div>

                <div className="slider-row">
                  <span>Spacing</span>
                  <input
                    type="range"
                    min={-0.6}
                    max={1.2}
                    step={0.05}
                    value={selectedItem.manualSpacing}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { manualSpacing: Number(e.target.value) } as Partial<SfxItem>,
                        false
                      )
                    }
                  />
                  <span className="val">{selectedItem.manualSpacing.toFixed(2)}</span>
                </div>

                <div className="field-label" style={{ marginTop: 6 }}>
                  Size Ramp
                </div>
                <select
                  className="input-full"
                  value={selectedItem.sizeRamp}
                  onChange={(e) =>
                    onUpdateItem(
                      selectedItem.id,
                      { sizeRamp: e.target.value as SfxSizeRamp } as Partial<SfxItem>,
                      true
                    )
                  }
                >
                  <option value="uniform">Uniform</option>
                  <option value="small-to-large">Small → Large</option>
                  <option value="large-to-small">Large → Small</option>
                  <option value="arch">Small → Big → Small (Arch)</option>
                  <option value="valley">Big → Small → Big</option>
                </select>
                {selectedItem.sizeRamp !== 'uniform' && (
                  <div className="slider-row">
                    <span>Ramp</span>
                    <input
                      type="range"
                      min={1.05}
                      max={2.4}
                      step={0.05}
                      value={selectedItem.rampStrength}
                      onChange={(e) =>
                        onUpdateItem(
                          selectedItem.id,
                          { rampStrength: Number(e.target.value) } as Partial<SfxItem>,
                          false
                        )
                      }
                    />
                    <span className="val">{selectedItem.rampStrength.toFixed(2)}×</span>
                  </div>
                )}

                <label className="checkbox-row" style={{ marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={selectedItem.followCurveRotation}
                    onChange={(e) =>
                      onUpdateItem(
                        selectedItem.id,
                        { followCurveRotation: e.target.checked } as Partial<SfxItem>,
                        true
                      )
                    }
                  />
                  <span>Rotate letters along curve</span>
                </label>

                <div className="field-label" style={{ marginTop: 8 }}>
                  Per-Letter Tweak (click a letter)
                </div>
                <div className="char-chip-row">
                  {Array.from(selectedItem.text).map((ch, idx) => (
                    <button
                      key={idx}
                      className={`char-chip ${selectedSfxCharIndex === idx ? 'active' : ''}`}
                      onClick={() => onSelectSfxChar(selectedSfxCharIndex === idx ? null : idx)}
                    >
                      {ch === ' ' ? '␣' : ch}
                    </button>
                  ))}
                </div>
                {selectedSfxCharIndex !== null && selectedSfxCharIndex < selectedItem.text.length && (
                  <div className="sub-box">
                    <div className="field-label-row">
                      <span>Letter #{selectedSfxCharIndex + 1}</span>
                      <button
                        className="btn-xs"
                        onClick={() => {
                          const next = { ...(selectedItem.charOverrides || {}) };
                          delete next[selectedSfxCharIndex];
                          onUpdateItem(selectedItem.id, { charOverrides: next } as Partial<SfxItem>, true);
                        }}
                      >
                        Reset
                      </button>
                    </div>
                    {(() => {
                      const ov = selectedItem.charOverrides?.[selectedSfxCharIndex] || {};
                      const updateOv = (patch: { scale?: number; rotation?: number; dy?: number }) => {
                        const next = {
                          ...(selectedItem.charOverrides || {}),
                          [selectedSfxCharIndex]: { ...ov, ...patch },
                        };
                        onUpdateItem(selectedItem.id, { charOverrides: next } as Partial<SfxItem>, false);
                      };
                      return (
                        <>
                          <div className="slider-row">
                            <span>Scale</span>
                            <input
                              type="range"
                              min={0.4}
                              max={2.2}
                              step={0.05}
                              value={ov.scale ?? 1}
                              onChange={(e) => updateOv({ scale: Number(e.target.value) })}
                            />
                            <span className="val">{(ov.scale ?? 1).toFixed(2)}×</span>
                          </div>
                          <div className="slider-row">
                            <span>Angle</span>
                            <input
                              type="range"
                              min={-60}
                              max={60}
                              value={ov.rotation ?? 0}
                              onChange={(e) => updateOv({ rotation: Number(e.target.value) })}
                            />
                            <span className="val">{ov.rotation ?? 0}°</span>
                          </div>
                          <div className="slider-row">
                            <span>Offset</span>
                            <input
                              type="range"
                              min={-80}
                              max={80}
                              value={ov.dy ?? 0}
                              onChange={(e) => updateOv({ dy: Number(e.target.value) })}
                            />
                            <span className="val">{ov.dy ?? 0}</span>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* === SELECTED PANEL INSPECTOR === */}
        {!isMultiSelect && !selectedItem && selectedPanel && (
          <div className="inspector-section">
            <div className="inspector-header">
              <span className="inspector-badge">PANEL</span>
              <input
                className="inspector-title-input"
                value={selectedPanel.name}
                onChange={(e) => onUpdatePanel(selectedPanel.id, { name: e.target.value }, false)}
              />
              <button
                className="icon-btn danger"
                title="Delete panel"
                onClick={() => onDeletePanel(selectedPanel.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>

            <div className="field-group">
              <input
                ref={panelImgInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) onUploadImagesToPanel(files, selectedPanel.id);
                  e.target.value = '';
                }}
              />
              <button
                className="btn-primary full-width"
                onClick={() => panelImgInputRef.current?.click()}
              >
                <ImagePlus size={15} />
                Insert Image(s) into {selectedPanel.name}
              </button>

              {selectedPanel.shape === 'polygon' &&
                selectedPanel.points &&
                selectedVertexIndex !== null && (
                  <button
                    className="btn-danger full-width"
                    style={{ marginTop: 6 }}
                    disabled={selectedPanel.points.length <= 3}
                    onClick={onDeleteSelectedVertex}
                  >
                    <Trash2 size={14} />
                    Remove Selected Node #{selectedVertexIndex + 1}
                  </button>
                )}

              <p className="helper-text">
                <b>Drag any side</b> in any direction (Shift locks H/V) • <b>Hold Alt</b> to show red <b>−</b> delete buttons on nodes • Click green <b>+</b> to add a node.
              </p>
              <label className="checkbox-row" style={{ marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={linkNeighborEdges}
                  onChange={(e) => onToggleLinkNeighborEdges(e.target.checked)}
                />
                <span>
                  <b>Link Neighbor Gutter</b> (drag keeps gap with adjacent panel; hold Ctrl to unlink)
                </span>
              </label>
            </div>

            <div className="field-group">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={selectedPanel.showBorder}
                  onChange={(e) =>
                    onUpdatePanel(selectedPanel.id, { showBorder: e.target.checked }, true)
                  }
                />
                <span>Show Panel Border</span>
              </label>

              <div className="color-row-3" style={{ marginTop: 8 }}>
                <label>
                  <span>Fill</span>
                  <input
                    type="color"
                    value={selectedPanel.fill}
                    onChange={(e) => onUpdatePanel(selectedPanel.id, { fill: e.target.value })}
                  />
                </label>
                <label>
                  <span>Border</span>
                  <input
                    type="color"
                    value={selectedPanel.stroke}
                    onChange={(e) => onUpdatePanel(selectedPanel.id, { stroke: e.target.value })}
                  />
                </label>
                <label>
                  <span>Width mm</span>
                  <NumberInput
                    step={0.1}
                    min={0}
                    max={4}
                    value={Number((selectedPanel.strokeWidth / UNITS_PER_MM).toFixed(2))}
                    onChange={(val) =>
                      onUpdatePanel(selectedPanel.id, {
                        strokeWidth: val * UNITS_PER_MM,
                      })
                    }
                  />
                </label>
              </div>

              <div className="inline-row" style={{ marginTop: 8 }}>
                <button
                  className="btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => onReorderPanel(selectedPanel.id, -1)}
                >
                  <ArrowDown size={13} /> Send Back
                </button>
                <button
                  className="btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => onReorderPanel(selectedPanel.id, 1)}
                >
                  <ArrowUp size={13} /> Bring Front
                </button>
              </div>
            </div>
          </div>
        )}

        {/* === DOCUMENT / PAGE SETTINGS (when nothing selected) === */}
        {!isMultiSelect && !selectedItem && !selectedPanel && (
          <div className="inspector-section">
            <div className="inspector-header">
              <span className="inspector-badge">A4 PAGE</span>
              <strong style={{ fontSize: 13, flex: 1 }}>Document &amp; Footer Setup</strong>
            </div>

            <button
              className="btn-primary full-width"
              style={{ marginBottom: 12 }}
              onClick={onOpenGlobalSettings}
            >
              Global Defaults &amp; Batch Override...
            </button>

            <div className="field-group">
              <div className="grid-2">
                <label className="num-field">
                  <span>Margin mm</span>
                  <NumberInput
                    step={0.5}
                    min={0}
                    max={40}
                    value={settings.marginMm}
                    onChange={(val) => onUpdateSettings({ marginMm: val })}
                  />
                </label>
                <label className="num-field">
                  <span>Gutter mm</span>
                  <NumberInput
                    step={0.5}
                    min={0}
                    max={20}
                    value={settings.defaultGutterMm}
                    onChange={(val) => onUpdateSettings({ defaultGutterMm: val })}
                  />
                </label>
                <label className="num-field">
                  <span>Stroke mm</span>
                  <NumberInput
                    step={0.1}
                    min={0}
                    max={3}
                    value={settings.defaultPanelStrokeMm}
                    onChange={(val) => onUpdateSettings({ defaultPanelStrokeMm: val })}
                  />
                </label>
                <label className="num-field">
                  <span>Start #</span>
                  <NumberInput
                    min={0}
                    max={999}
                    value={settings.startPageNumber}
                    onChange={(val) => onUpdateSettings({ startPageNumber: val })}
                  />
                </label>
              </div>

              <div className="field-label" style={{ marginTop: 8 }}>
                Footer Page Numbers
              </div>
              <select
                className="input-full"
                value={settings.pageNumberMode}
                onChange={(e) =>
                  onUpdateSettings({ pageNumberMode: e.target.value as PageNumberMode })
                }
              >
                <option value="outer-ltr">Alternating Outer Corners (LTR Book)</option>
                <option value="outer-rtl">Alternating Outer Corners (RTL Manga)</option>
                <option value="center">Centered Footer</option>
                <option value="hidden">Hidden</option>
              </select>

              <div className="field-label" style={{ marginTop: 8 }}>
                Footer Font
              </div>
              {renderFontSelect(settings.footerFontFamily, (family) =>
                onUpdateSettings({ footerFontFamily: family })
              )}

              <div className="color-row-3" style={{ marginTop: 8 }}>
                <label>
                  <span>Paper BG</span>
                  <input
                    type="color"
                    value={page.backgroundColor}
                    onChange={(e) => onUpdatePageBg(e.target.value)}
                  />
                </label>
                <label>
                  <span>Footer Sz</span>
                  <NumberInput
                    min={12}
                    max={100}
                    value={settings.footerFontSize}
                    onChange={(val) => onUpdateSettings({ footerFontSize: val })}
                  />
                </label>
              </div>
            </div>

            <div className="field-group">
              <div className="field-label-row">
                <span>Custom Fonts ({customFonts.length})</span>
                <button className="btn-xs" onClick={() => fontInputRef.current?.click()}>
                  + Upload .ttf/.otf
                </button>
              </div>
              {customFonts.length === 0 ? (
                <p className="helper-text">
                  6 comic/SFX fonts are bundled offline. Upload any .ttf/.otf font to use in bubbles, titles, and SFX.
                </p>
              ) : (
                <div className="font-list">
                  {customFonts.map((f) => (
                    <div
                      key={f.id}
                      className="font-chip"
                      style={{ fontFamily: `"${f.family}", sans-serif` }}
                    >
                      {f.name}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

      </div>

      {/* Draggable Split Bar between Properties & Layers */}
      <div
        className={`inspector-splitter ${resizingSplit ? 'active' : ''}`}
        title="Drag up/down to resize Properties vs. Page Layers"
        onPointerDown={(e) => {
          e.preventDefault();
          setResizingSplit(true);
        }}
      >
        <span className="splitter-grip" />
      </div>

      {/* === INDEPENDENT SCROLLABLE PAGE LAYERS PANE === */}
      <div className="inspector-layers-pane" style={{ height: layersHeightPx }}>
        <div className="layers-pane-header">
          <span className="section-title" style={{ marginBottom: 0 }}>
            Page Layers
          </span>
          {page.panels.length > 0 && (
            <button className="btn-xs" onClick={toggleAllFolders}>
              {allCollapsed ? 'Expand All' : 'Collapse All'}
            </button>
          )}
        </div>

        <div ref={layersScrollRef} className="layers-pane-scroll">
          {/* Unclipped / Pop-Out Folder */}
          {(() => {
            const unclipped = page.items.filter((i) => !i.clipToPanel || !i.panelId);
            return (
              <div className="layer-panel-block">
                <div
                  className="layer-row folder-header-row"
                  onClick={() => setUnclippedCollapsed((v) => !v)}
                >
                  <span className="folder-chevron">
                    {unclippedCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </span>
                  {unclippedCollapsed ? <Folder size={13} /> : <FolderOpen size={13} />}
                  <span className="layer-name">Unclipped / Pop-Out</span>
                  <span className="muted-tiny">{unclipped.length}</span>
                </div>
                {!unclippedCollapsed &&
                  unclipped
                    .slice()
                    .reverse()
                    .map((item) => {
                      const tag = getLayerTag(item.type);
                      return (
                        <div
                          key={item.id}
                          data-layer-id={item.id}
                          className={`layer-row child-row ${
                            selectedItemIds.includes(item.id) ? 'active' : ''
                          }`}
                          onClick={(e) => handleLayerItemClick(e, item.id)}
                        >
                          <span className={`layer-tag ${tag.cls}`}>{tag.label}</span>
                          <span className="layer-name">{item.name}</span>
                          <div className="layer-actions" onClick={(e) => e.stopPropagation()}>
                            <button
                              className="icon-btn"
                              onClick={() =>
                                onUpdateItem(item.id, { visible: !item.visible }, true)
                              }
                            >
                              {item.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                            </button>
                            <button
                              className="icon-btn"
                              onClick={() =>
                                onUpdateItem(item.id, { locked: !item.locked }, true)
                              }
                            >
                              {item.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                          </div>
                        </div>
                      );
                    })}
              </div>
            );
          })()}

          {/* Collapsible Panel Folders */}
          <div className="layer-group-label" style={{ marginTop: 8 }}>
            Panel Folders ({page.panels.length})
          </div>
          {page.panels.map((panel) => {
            const kids = page.items.filter((i) => i.clipToPanel && i.panelId === panel.id);
            const isCollapsed = Boolean(collapsedPanels[panel.id]);
            return (
              <div key={panel.id} className="layer-panel-block">
                <div
                  data-panel-layer-id={panel.id}
                  className={`layer-row panel-row ${selectedPanel?.id === panel.id ? 'active' : ''}`}
                  onClick={() => {
                    onSelectPanel(panel.id);
                    onSelectItems([]);
                  }}
                >
                  <button
                    className="folder-chevron-btn"
                    title={isCollapsed ? 'Expand folder' : 'Collapse folder'}
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePanelCollapse(panel.id);
                    }}
                  >
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </button>
                  {isCollapsed ? (
                    <Folder size={13} className="folder-icon" />
                  ) : (
                    <FolderOpen size={13} className="folder-icon" />
                  )}
                  <span className="layer-name">{panel.name}</span>
                  <span className="muted-tiny">{kids.length}</span>
                </div>
                {!isCollapsed &&
                  kids
                    .slice()
                    .reverse()
                    .map((item) => {
                      const tag = getLayerTag(item.type);
                      return (
                        <div
                          key={item.id}
                          data-layer-id={item.id}
                          className={`layer-row child-row ${
                            selectedItemIds.includes(item.id) ? 'active' : ''
                          }`}
                          onClick={(e) => handleLayerItemClick(e, item.id)}
                        >
                          <span className={`layer-tag ${tag.cls}`}>{tag.label}</span>
                          <span className="layer-name">{item.name}</span>
                          <div className="layer-actions" onClick={(e) => e.stopPropagation()}>
                            <button
                              className="icon-btn"
                              onClick={() =>
                                onUpdateItem(item.id, { visible: !item.visible }, true)
                              }
                            >
                              {item.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                            </button>
                            <button
                              className="icon-btn"
                              onClick={() =>
                                onUpdateItem(item.id, { locked: !item.locked }, true)
                              }
                            >
                              {item.locked ? <Lock size={12} /> : <Unlock size={12} />}
                            </button>
                          </div>
                        </div>
                      );
                    })}
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
};
