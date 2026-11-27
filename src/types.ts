export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const UNITS_PER_MM = 10;
export const PAGE_WIDTH = A4_WIDTH_MM * UNITS_PER_MM; // 2100
export const PAGE_HEIGHT = A4_HEIGHT_MM * UNITS_PER_MM; // 2970

export interface Point {
  x: number;
  y: number;
}

export type PageNumberMode = 'outer-ltr' | 'outer-rtl' | 'center' | 'hidden';

export interface ProjectSettings {
  marginMm: number; // default 12.5 (1.25 cm)
  defaultGutterMm: number; // default 4
  defaultPanelStrokeMm: number; // default 0.7
  defaultPanelStrokeColor?: string;
  defaultBubbleFontFamily?: string;
  defaultBubbleFontSize?: number;
  defaultBubbleLineHeight?: number;
  defaultBubbleStrokeWidth?: number;
  defaultBubblePadding?: number;
  defaultBubbleCornerRadius?: number;
  pageNumberMode: PageNumberMode;
  startPageNumber: number;
  footerFontFamily: string;
  footerFontSize: number; // in canvas units (10 = 1mm)
}

export interface CustomFont {
  id: string;
  name: string;
  family: string;
  filename: string;
  url: string;
}

export interface CustomManpuAsset {
  id: string;
  name: string;
  filename: string;
  url: string;
  width: number;
  height: number;
}

export interface Panel {
  id: string;
  name: string;
  shape: 'polygon' | 'ellipse';
  points?: Point[]; // used when shape === 'polygon'
  ellipse?: { cx: number; cy: number; rx: number; ry: number }; // used when shape === 'ellipse'
  fill: string;
  stroke: string;
  strokeWidth: number; // canvas units
  showBorder: boolean;
}

export interface BaseCanvasItem {
  id: string;
  name: string;
  panelId: string | null;
  clipToPanel: boolean;
  visible: boolean;
  locked: boolean;
  x: number; // center x
  y: number; // center y
  width: number;
  height: number;
  rotation: number; // degrees
  flipX: boolean;
  flipY: boolean;
  opacity: number; // 0..1
}

export interface ImageItem extends BaseCanvasItem {
  type: 'image';
  assetUrl: string;
  assetFilename: string;
  naturalWidth: number;
  naturalHeight: number;
  aspectLocked: boolean;
}

export type BubbleStyle =
  | 'dialogue'
  | 'thought'
  | 'narration'
  | 'double-box'
  | 'scream'
  | 'whisper'
  | 'burst';

export interface BubbleItem extends BaseCanvasItem {
  type: 'bubble';
  style: BubbleStyle;
  text: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  textColor: string;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  textAlign: 'center' | 'left' | 'right';
  hasTail: boolean;
  tailTip: Point; // relative to item center (x, y)
  tailControl?: Point; // optional quadratic bezier bend control point (relative to center)
  tailWidth: number;
  padding: number;
  cornerRadius?: number; // 0..100 (% roundness: 0=sharp rect, 100=full oval)
}

export interface ManpuItem extends BaseCanvasItem {
  type: 'manpu';
  presetId: string; // built-in id or 'custom'
  customUrl?: string;
  color: string;
  secondaryColor: string;
  strokeWidth: number;
}

export interface FreeTextItem extends BaseCanvasItem {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
  textColor: string;
  strokeColor: string;
  strokeWidth: number;
  textAlign: 'left' | 'center' | 'right';
  letterSpacing: number;
}

export type SfxStylePreset =
  | 'white-black-outline'
  | 'black-white-outline'
  | 'solid-black'
  | 'double-outline'
  | 'slant-impact';

export type SfxSizeRamp = 'uniform' | 'small-to-large' | 'large-to-small' | 'arch' | 'valley';

export interface SfxCharOverride {
  scale?: number;
  rotation?: number;
  dy?: number;
}

export interface SfxItem extends BaseCanvasItem {
  type: 'sfx';
  text: string;
  fontFamily: string;
  baseFontSize: number;
  stylePreset: SfxStylePreset;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  outerStrokeColor: string;
  outerStrokeWidth: number;
  skewX: number;
  curvePoints: [Point, Point, Point, Point]; // relative to item origin (x, y)
  spacingMode: 'auto' | 'manual';
  manualSpacing: number; // -0.5 to 1.5 multiplier
  sizeRamp: SfxSizeRamp;
  rampStrength: number; // 0.3 to 2.2
  followCurveRotation: boolean;
  charOverrides: Record<number, SfxCharOverride>;
}

export type CanvasItem = ImageItem | BubbleItem | ManpuItem | FreeTextItem | SfxItem;

export interface Page {
  id: string;
  name?: string;
  hidePageNumber?: boolean;
  backgroundColor: string;
  panels: Panel[];
  items: CanvasItem[];
}

export interface Project {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
  settings: ProjectSettings;
  pages: Page[];
  customFonts: CustomFont[];
  customManpu: CustomManpuAsset[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  version: number;
  pageCount: number;
}

export type ToolMode =
  | 'select'
  | 'knife'
  | 'draw-rect'
  | 'draw-ellipse'
  | 'draw-polygon'
  | 'pan'
  | 'pick-panel';

export interface BundledFont {
  label: string;
  family: string;
  category: 'dialogue' | 'sfx' | 'title';
}

export const BUNDLED_FONTS: BundledFont[] = [
  { label: 'Comic Neue (Dialogue)', family: 'Comic Neue', category: 'dialogue' },
  { label: 'Patrick Hand (Handwritten)', family: 'Patrick Hand', category: 'dialogue' },
  { label: 'Bangers (Comic SFX)', family: 'Bangers', category: 'sfx' },
  { label: 'Anton (Bold Impact)', family: 'Anton', category: 'sfx' },
  { label: 'Bungee (Blocky SFX)', family: 'Bungee', category: 'sfx' },
  { label: 'Permanent Marker (Brush)', family: 'Permanent Marker', category: 'sfx' },
];

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultSettings(): ProjectSettings {
  return {
    marginMm: 12.5,
    defaultGutterMm: 4,
    defaultPanelStrokeMm: 0.7,
    defaultPanelStrokeColor: '#111111',
    defaultBubbleFontFamily: 'Comic Neue',
    defaultBubbleFontSize: 42,
    defaultBubbleLineHeight: 1.18,
    defaultBubbleStrokeWidth: 6,
    defaultBubblePadding: 12,
    defaultBubbleCornerRadius: 100,
    pageNumberMode: 'outer-ltr',
    startPageNumber: 1,
    footerFontFamily: 'Comic Neue',
    footerFontSize: 34,
  };
}

export function createBlankPage(settings: ProjectSettings, withFullPanel = true): Page {
  const m = settings.marginMm * UNITS_PER_MM;
  const stroke = settings.defaultPanelStrokeMm * UNITS_PER_MM;
  const panels: Panel[] = withFullPanel
    ? [
        {
          id: uid('panel'),
          name: 'Panel 1',
          shape: 'polygon',
          points: [
            { x: m, y: m },
            { x: PAGE_WIDTH - m, y: m },
            { x: PAGE_WIDTH - m, y: PAGE_HEIGHT - m },
            { x: m, y: PAGE_HEIGHT - m },
          ],
          fill: '#ffffff',
          stroke: '#111111',
          strokeWidth: stroke,
          showBorder: true,
        },
      ]
    : [];

  return {
    id: uid('page'),
    backgroundColor: '#ffffff',
    panels,
    items: [],
  };
}

export function createDefaultProject(name = 'Untitled Manga', initialPages = 1): Project {
  const settings = createDefaultSettings();
  const pages: Page[] = [];
  for (let i = 0; i < Math.max(1, initialPages); i++) {
    pages.push(createBlankPage(settings, true));
  }
  return {
    id: uid('proj'),
    name,
    version: 1,
    updatedAt: new Date().toISOString(),
    settings,
    pages,
    customFonts: [],
    customManpu: [],
  };
}
