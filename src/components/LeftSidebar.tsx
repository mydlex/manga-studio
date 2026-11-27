import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Circle,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  Grid2x2,
  Hexagon,
  ImagePlus,
  LayoutGrid,
  MessageCircle,
  Plus,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  BubbleStyle,
  CustomManpuAsset,
  Page,
  ProjectSettings,
  ToolMode,
} from '../types';
import { PAGE_LAYOUT_PRESETS } from '../utils/geometry';
import { BUBBLE_PRESETS } from '../utils/bubbles';
import { MANPU_PRESETS } from '../utils/manpu';
import { PRESET_DRAG_MIME, PresetDragPayload } from './MangaCanvas';

type SidebarTab = 'panels' | 'bubbles' | 'manpu' | 'pages';

interface LeftSidebarProps {
  pages: Page[];
  currentPageIndex: number;
  settings: ProjectSettings;
  toolMode: ToolMode;
  customManpu: CustomManpuAsset[];
  onSetToolMode: (m: ToolMode) => void;
  onApplyLayoutPreset: (presetId: string) => void;
  onApplyCustomGrid: (rows: number, cols: number) => void;
  onAddBubble: (style: BubbleStyle) => void;
  onAddFreeText: () => void;
  onAddSfx: () => void;
  onAddManpu: (presetId: string) => void;
  onAddCustomManpuItem: (asset: CustomManpuAsset) => void;
  onUploadCustomManpu: (file: File) => void;
  onUploadImagesToSelected: (files: File[]) => void;
  onSelectPage: (idx: number) => void;
  onAddPages: (count: number) => void;
  onDuplicatePage: (idx: number) => void;
  onDeletePage: (idx: number) => void;
  onMovePage: (idx: number, dir: -1 | 1) => void;
  onTogglePageNumber: (idx: number) => void;
}

function startPresetDrag(e: React.DragEvent, payload: PresetDragPayload) {
  e.dataTransfer.setData(PRESET_DRAG_MIME, JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  pages,
  currentPageIndex,
  settings,
  toolMode,
  customManpu,
  onSetToolMode,
  onApplyLayoutPreset,
  onApplyCustomGrid,
  onAddBubble,
  onAddFreeText,
  onAddSfx,
  onAddManpu,
  onAddCustomManpuItem,
  onUploadCustomManpu,
  onUploadImagesToSelected,
  onSelectPage,
  onAddPages,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onTogglePageNumber,
}) => {
  const [tab, setTab] = useState<SidebarTab>('panels');
  const [batchAddCount, setBatchAddCount] = useState(1);
  const [gridRows, setGridRows] = useState(5);
  const [gridCols, setGridCols] = useState(1);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const customManpuInputRef = useRef<HTMLInputElement>(null);

  const expressionManpu = MANPU_PRESETS.filter((m) => m.category === 'expression');
  const movementManpu = MANPU_PRESETS.filter((m) => m.category === 'movement');
  const envManpu = MANPU_PRESETS.filter((m) => m.category === 'environment');

  return (
    <aside className="left-sidebar">
      <div className="sidebar-tabs">
        <button className={tab === 'panels' ? 'active' : ''} onClick={() => setTab('panels')}>
          <LayoutGrid size={15} />
          <span>Panels</span>
        </button>
        <button className={tab === 'bubbles' ? 'active' : ''} onClick={() => setTab('bubbles')}>
          <MessageCircle size={15} />
          <span>Bubbles</span>
        </button>
        <button className={tab === 'manpu' ? 'active' : ''} onClick={() => setTab('manpu')}>
          <Sparkles size={15} />
          <span>Manpu</span>
        </button>
        <button className={tab === 'pages' ? 'active' : ''} onClick={() => setTab('pages')}>
          <FilePlus2 size={15} />
          <span>Pages ({pages.length})</span>
        </button>
      </div>

      <div className="sidebar-body">
        {tab === 'panels' && (
          <>
            <div className="section-block">
              <div className="section-title">Panel Tools</div>
              <div className="tool-grid-2">
                <button
                  className={`tool-card ${toolMode === 'knife' ? 'active' : ''}`}
                  onClick={() => onSetToolMode(toolMode === 'knife' ? 'select' : 'knife')}
                  title="Drag across any panel to slice it into two with uniform gutter"
                >
                  <Scissors size={18} />
                  <span>Knife Slice</span>
                </button>
                <button
                  className={`tool-card ${toolMode === 'draw-rect' ? 'active' : ''}`}
                  onClick={() => onSetToolMode(toolMode === 'draw-rect' ? 'select' : 'draw-rect')}
                >
                  <Square size={18} />
                  <span>Rect Panel</span>
                </button>
                <button
                  className={`tool-card ${toolMode === 'draw-ellipse' ? 'active' : ''}`}
                  onClick={() =>
                    onSetToolMode(toolMode === 'draw-ellipse' ? 'select' : 'draw-ellipse')
                  }
                >
                  <Circle size={18} />
                  <span>Circle Panel</span>
                </button>
                <button
                  className={`tool-card ${toolMode === 'draw-polygon' ? 'active' : ''}`}
                  onClick={() =>
                    onSetToolMode(toolMode === 'draw-polygon' ? 'select' : 'draw-polygon')
                  }
                >
                  <Hexagon size={18} />
                  <span>Polygon</span>
                </button>
              </div>
            </div>

            <div className="section-block">
              <div className="section-title">Insert Artwork</div>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length > 0) onUploadImagesToSelected(files);
                  e.target.value = '';
                }}
              />
              <button
                className="btn-primary full-width"
                onClick={() => imageInputRef.current?.click()}
              >
                <ImagePlus size={16} />
                Import Image(s) to Panel
              </button>
              <p className="helper-text">
                Tip: Drag &amp; drop PNG/JPG files straight from File Explorer onto any panel.
              </p>
            </div>

            <div className="section-block">
              <div className="section-title">Custom Grid Layout</div>
              <div className="grid-2" style={{ marginBottom: 6 }}>
                <label className="num-field">
                  <span>Rows</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={gridRows}
                    onChange={(e) =>
                      setGridRows(Math.max(1, Math.min(10, Number(e.target.value) || 1)))
                    }
                  />
                </label>
                <label className="num-field">
                  <span>Cols</span>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={gridCols}
                    onChange={(e) =>
                      setGridCols(Math.max(1, Math.min(8, Number(e.target.value) || 1)))
                    }
                  />
                </label>
              </div>
              <button
                className="btn-secondary full-width"
                onClick={() => onApplyCustomGrid(gridRows, gridCols)}
              >
                <Grid2x2 size={15} />
                Apply {gridRows}×{gridCols} Grid ({gridRows * gridCols} panels)
              </button>
            </div>

            <div className="section-block">
              <div className="section-title">Quick Layout Presets</div>
              <div className="preset-list">
                {PAGE_LAYOUT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    className="preset-row"
                    onClick={() => onApplyLayoutPreset(preset.id)}
                  >
                    <span className="preset-name">{preset.name}</span>
                    <span className="preset-desc">{preset.description}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'bubbles' && (
          <>
            <div className="section-block">
              <div className="section-title">Speech Bubbles (Click or Drag to Page)</div>
              <div className="preset-list">
                {BUBBLE_PRESETS.map((b) => (
                  <button
                    key={b.style}
                    className="preset-row draggable-item"
                    draggable
                    onDragStart={(e) => startPresetDrag(e, { kind: 'bubble', style: b.style })}
                    onClick={() => onAddBubble(b.style)}
                    title="Click to insert, or drag & drop directly onto the canvas"
                  >
                    <span className="preset-name">{b.label}</span>
                    <span className="preset-desc">
                      {b.defaultHasTail ? 'With draggable tail' : 'No tail (toggleable)'} • Drag or click
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="section-block">
              <div className="section-title">Titles &amp; Sound Effects</div>
              <div className="stack-gap">
                <button
                  className="btn-secondary full-width draggable-item"
                  draggable
                  onDragStart={(e) => startPresetDrag(e, { kind: 'text' })}
                  onClick={onAddFreeText}
                >
                  <Type size={16} />
                  Add Free Text (Chapter Title / Caption)
                </button>
                <button
                  className="btn-accent full-width draggable-item"
                  draggable
                  onDragStart={(e) => startPresetDrag(e, { kind: 'sfx' })}
                  onClick={onAddSfx}
                >
                  <Wand2 size={16} />
                  Add SFX Text
                </button>
              </div>
              <p className="helper-text">
                Drag any bubble, title, or SFX directly onto the page—or click to insert.
              </p>
            </div>
          </>
        )}

        {tab === 'manpu' && (
          <>
            <p className="helper-text" style={{ marginTop: 0, marginBottom: 10 }}>
              Click to insert, or <b>drag &amp; drop</b> any manpu right onto the canvas.
            </p>

            <div className="section-block">
              <div className="section-title">Character Expressions (漫符)</div>
              <div className="manpu-grid">
                {expressionManpu.map((m) => (
                  <button
                    key={m.id}
                    className="manpu-card draggable-item"
                    draggable
                    onDragStart={(e) => startPresetDrag(e, { kind: 'manpu', presetId: m.id })}
                    onClick={() => onAddManpu(m.id)}
                    title={`Drag onto page or click to insert ${m.name}`}
                  >
                    <svg
                      viewBox="0 0 100 100"
                      className="manpu-thumb"
                      dangerouslySetInnerHTML={{
                        __html: m.renderPaths('#111111', '#ffffff', 6),
                      }}
                    />
                    <span>{m.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="section-block">
              <div className="section-title">Movement &amp; Gestures</div>
              <div className="manpu-grid">
                {movementManpu.map((m) => (
                  <button
                    key={m.id}
                    className="manpu-card draggable-item"
                    draggable
                    onDragStart={(e) => startPresetDrag(e, { kind: 'manpu', presetId: m.id })}
                    onClick={() => onAddManpu(m.id)}
                    title={`Drag onto page or click to insert ${m.name}`}
                  >
                    <svg
                      viewBox="0 0 100 100"
                      className="manpu-thumb"
                      dangerouslySetInnerHTML={{
                        __html: m.renderPaths('#111111', '#ffffff', 6),
                      }}
                    />
                    <span>{m.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="section-block">
              <div className="section-title">Environment &amp; Action Lines</div>
              <div className="manpu-grid">
                {envManpu.map((m) => (
                  <button
                    key={m.id}
                    className="manpu-card draggable-item"
                    draggable
                    onDragStart={(e) => startPresetDrag(e, { kind: 'manpu', presetId: m.id })}
                    onClick={() => onAddManpu(m.id)}
                    title={`Drag onto page or click to insert ${m.name}`}
                  >
                    <svg
                      viewBox="0 0 100 100"
                      className="manpu-thumb"
                      dangerouslySetInnerHTML={{
                        __html: m.renderPaths('#111111', '#ffffff', 6),
                      }}
                    />
                    <span>{m.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="section-block">
              <div className="section-title">Custom Manpu Stamps</div>
              <input
                ref={customManpuInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadCustomManpu(f);
                  e.target.value = '';
                }}
              />
              <button
                className="btn-secondary full-width"
                onClick={() => customManpuInputRef.current?.click()}
              >
                <Upload size={15} />
                Upload PNG / SVG Manpu
              </button>
              {customManpu.length > 0 && (
                <div className="manpu-grid" style={{ marginTop: 8 }}>
                  {customManpu.map((cm) => (
                    <button
                      key={cm.id}
                      className="manpu-card draggable-item"
                      draggable
                      onDragStart={(e) =>
                        startPresetDrag(e, { kind: 'custom-manpu', assetId: cm.id })
                      }
                      onClick={() => onAddCustomManpuItem(cm)}
                      title={`Drag onto page or click to insert ${cm.name}`}
                    >
                      <img src={cm.url} alt={cm.name} className="manpu-thumb-img" />
                      <span>{cm.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {tab === 'pages' && (
          <>
            <div className="section-block">
              <div className="section-title">Add Pages</div>
              <div className="inline-row">
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={batchAddCount}
                  onChange={(e) => setBatchAddCount(Math.max(1, Number(e.target.value) || 1))}
                  className="input-sm"
                  style={{ width: 64 }}
                />
                <button
                  className="btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => onAddPages(batchAddCount)}
                >
                  <Plus size={15} /> Add {batchAddCount} Page{batchAddCount > 1 ? 's' : ''}
                </button>
              </div>
              {pages.length < 24 && (
                <button
                  className="btn-secondary full-width"
                  style={{ marginTop: 6 }}
                  onClick={() => onAddPages(24 - pages.length)}
                >
                  Fill up to 24 Pages (+{24 - pages.length})
                </button>
              )}
            </div>

            <div className="section-block">
              <div className="section-title">All Pages ({pages.length})</div>
              <div className="page-list">
                {pages.map((p, idx) => {
                  const pageNum = settings.startPageNumber + idx;
                  const side =
                    settings.pageNumberMode === 'outer-ltr'
                      ? pageNum % 2 !== 0
                        ? 'R'
                        : 'L'
                      : settings.pageNumberMode === 'outer-rtl'
                      ? pageNum % 2 !== 0
                        ? 'L'
                        : 'R'
                      : 'C';
                  return (
                    <div
                      key={p.id}
                      className={`page-row ${idx === currentPageIndex ? 'active' : ''}`}
                      onClick={() => onSelectPage(idx)}
                    >
                      <div className="page-row-info">
                        <strong>Page {pageNum}</strong>
                        <span className="badge">{p.hidePageNumber ? 'No #' : `Footer ${side}`}</span>
                        <span className="muted-tiny">
                          {p.panels.length}p · {p.items.length}i
                        </span>
                      </div>
                      <div className="page-row-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="icon-btn"
                          title={p.hidePageNumber ? 'Show page number' : 'Hide page number'}
                          onClick={() => onTogglePageNumber(idx)}
                        >
                          {p.hidePageNumber ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        <button
                          className="icon-btn"
                          title="Move up"
                          disabled={idx === 0}
                          onClick={() => onMovePage(idx, -1)}
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          className="icon-btn"
                          title="Move down"
                          disabled={idx === pages.length - 1}
                          onClick={() => onMovePage(idx, 1)}
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          className="icon-btn"
                          title="Duplicate page"
                          onClick={() => onDuplicatePage(idx)}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          className="icon-btn danger"
                          title="Delete page"
                          disabled={pages.length <= 1}
                          onClick={() => onDeletePage(idx)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
