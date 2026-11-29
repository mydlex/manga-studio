import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { MangaStudioClient } from './client.mjs';
import { buildContactSheet, getLocalImageDimensions } from './contact-sheet.mjs';

const PAGE_WIDTH = 2100;
const PAGE_HEIGHT = 2970;
const UNITS_PER_MM = 10;

const client = new MangaStudioClient(
  process.env.MANGA_STUDIO_URL || 'http://127.0.0.1:3001',
  process.env.MANGA_STUDIO_PASSWORD || ''
);

function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function getPanelBBox(panel) {
  if (panel.shape === 'ellipse' && panel.ellipse) {
    const { cx, cy, rx, ry } = panel.ellipse;
    return { minX: cx - rx, minY: cy - ry, maxX: cx + rx, maxY: cy + ry, width: rx * 2, height: ry * 2, cx, cy };
  }
  const pts = panel.points || [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return { minX: 125, minY: 125, maxX: 1975, maxY: 2845, width: 1850, height: 2720, cx: 1050, cy: 1485 };
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

function findPanel(page, panelNameOrId) {
  if (!panelNameOrId) return null;
  const q = String(panelNameOrId).trim().toLowerCase();
  return (
    page.panels.find((p) => p.id.toLowerCase() === q) ||
    page.panels.find((p) => p.name.toLowerCase() === q) ||
    page.panels.find((p) => p.name.toLowerCase().includes(q)) ||
    null
  );
}

function buildPanelsFromRows(rows, settings) {
  const m = (settings.marginMm ?? 12.5) * UNITS_PER_MM;
  const g = (settings.defaultGutterMm ?? 4) * UNITS_PER_MM;
  const stroke = (settings.defaultPanelStrokeMm ?? 0.7) * UNITS_PER_MM;
  const strokeColor = settings.defaultPanelStrokeColor || '#111111';

  const innerW = PAGE_WIDTH - 2 * m;
  const innerH = PAGE_HEIGHT - 2 * m;
  const totalRowWeight = rows.reduce((s, r) => s + Math.max(0.05, r.heightWeight ?? 1), 0);
  const availH = innerH - g * Math.max(0, rows.length - 1);

  const panels = [];
  let yCursor = m;
  let panelCounter = 1;

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const rWeight = Math.max(0.05, row.heightWeight ?? 1);
    const rowH = (availH * rWeight) / totalRowWeight;
    const yTop = yCursor;
    const yBot = yCursor + rowH;
    yCursor = yBot + g;

    const cols = row.columns && row.columns.length > 0 ? row.columns : [{ widthWeight: 1 }];
    const totalColWeight = cols.reduce((s, c) => s + Math.max(0.05, c.widthWeight ?? 1), 0);
    const availW = innerW - g * Math.max(0, cols.length - 1);

    // Precompute vertical divider X positions (top & bottom) so slanted cuts stay parallel across gutters
    const divTopX = [];
    const divBotX = [];
    let xRun = m;
    for (let cIdx = 0; cIdx < cols.length - 1; cIdx++) {
      const cWeight = Math.max(0.05, cols[cIdx].widthWeight ?? 1);
      const colW = (availW * cWeight) / totalColWeight;
      const centerX = xRun + colW + g / 2;
      const slant = Math.max(-0.25, Math.min(0.25, cols[cIdx].slantBottomOffset ?? 0)) * innerW;
      divTopX.push(centerX);
      divBotX.push(Math.max(m + 80, Math.min(PAGE_WIDTH - m - 80, centerX + slant)));
      xRun += colW + g;
    }

    for (let cIdx = 0; cIdx < cols.length; cIdx++) {
      const col = cols[cIdx];
      const bleed = new Set(col.bleed || []);

      let xTL = cIdx === 0 ? (bleed.has('left') || bleed.has('all') ? 0 : m) : divTopX[cIdx - 1] + g / 2;
      let xBL = cIdx === 0 ? (bleed.has('left') || bleed.has('all') ? 0 : m) : divBotX[cIdx - 1] + g / 2;
      let xTR =
        cIdx === cols.length - 1
          ? bleed.has('right') || bleed.has('all')
            ? PAGE_WIDTH
            : PAGE_WIDTH - m
          : divTopX[cIdx] - g / 2;
      let xBR =
        cIdx === cols.length - 1
          ? bleed.has('right') || bleed.has('all')
            ? PAGE_WIDTH
            : PAGE_WIDTH - m
          : divBotX[cIdx] - g / 2;

      const pyTop = rIdx === 0 && (bleed.has('top') || bleed.has('all')) ? 0 : yTop;
      const pyBot = rIdx === rows.length - 1 && (bleed.has('bottom') || bleed.has('all')) ? PAGE_HEIGHT : yBot;

      panels.push({
        id: uid('panel'),
        name: col.name || `Panel ${panelCounter}`,
        shape: 'polygon',
        points: [
          { x: Math.round(xTL), y: Math.round(pyTop) },
          { x: Math.round(xTR), y: Math.round(pyTop) },
          { x: Math.round(xBR), y: Math.round(pyBot) },
          { x: Math.round(xBL), y: Math.round(pyBot) },
        ],
        fill: col.fill || '#ffffff',
        stroke: strokeColor,
        strokeWidth: stroke,
        showBorder: col.showBorder !== false,
      });
      panelCounter++;
    }
  }
  return panels;
}

function buildImageItem({ uploaded, dims, targetPanel, localFilePath, fit, scale, offsetX, offsetY, flipX, rotation, clipToPanel, opacity }) {
  const natAspect = dims.width / Math.max(1, dims.height);
  const bb = targetPanel
    ? getPanelBBox(targetPanel)
    : { minX: 125, minY: 125, maxX: 1975, maxY: 2845, width: 1850, height: 2720, cx: PAGE_WIDTH / 2, cy: PAGE_HEIGHT / 2 };

  const sc = Math.max(0.1, scale ?? 1);
  let w = bb.width;
  let h = w / natAspect;
  let cx = bb.cx;
  let cy = bb.cy;
  const boxAspect = bb.width / Math.max(1, bb.height);

  if (fit === 'cover') {
    if (natAspect > boxAspect) {
      h = bb.height * sc;
      w = h * natAspect;
    } else {
      w = bb.width * sc;
      h = w / natAspect;
    }
  } else if (fit === 'character-bottom' || fit === 'character-left' || fit === 'character-right') {
    h = bb.height * 0.94 * sc;
    w = h * natAspect;
    if (w > bb.width * 1.15 * sc) {
      w = bb.width * 0.92 * sc;
      h = w / natAspect;
    }
    cy = bb.maxY - h / 2 + bb.height * 0.03;
    if (fit === 'character-left') cx = bb.minX + bb.width * 0.3;
    else if (fit === 'character-right') cx = bb.minX + bb.width * 0.7;
  } else {
    // contain
    if (natAspect > boxAspect) {
      w = bb.width * 0.94 * sc;
      h = w / natAspect;
    } else {
      h = bb.height * 0.94 * sc;
      w = h * natAspect;
    }
  }

  cx += (offsetX ?? 0) * bb.width;
  cy += (offsetY ?? 0) * bb.height;

  return {
    id: uid('img'),
    type: 'image',
    name: path.basename(localFilePath, path.extname(localFilePath)),
    panelId: targetPanel ? targetPanel.id : null,
    clipToPanel: targetPanel ? clipToPanel !== false : false,
    visible: true,
    locked: false,
    x: Math.round(cx),
    y: Math.round(cy),
    width: Math.round(w),
    height: Math.round(h),
    rotation: rotation ?? 0,
    flipX: Boolean(flipX),
    flipY: false,
    opacity: opacity ?? 1,
    assetUrl: uploaded.url,
    assetFilename: uploaded.filename,
    naturalWidth: dims.width,
    naturalHeight: dims.height,
    aspectLocked: true,
  };
}

function buildBubbleItem({ text, style, targetPanel, anchor, tailDirection, width, height, fontSize, fontWeight, clipToPanel, cornerRadius, offsetX, offsetY, settings }) {
  const bStyle = style || 'dialogue';
  const fSize = fontSize ?? (bStyle === 'scream' || bStyle === 'burst' ? 54 : settings.defaultBubbleFontSize ?? 42);
  const fFamily = settings.defaultBubbleFontFamily || 'Comic Neue';
  const lineH = settings.defaultBubbleLineHeight ?? 1.18;
  const padding = settings.defaultBubblePadding ?? 12;
  const strokeW = settings.defaultBubbleStrokeWidth ?? 6;

  // Smart auto-sizing based on text length
  const chars = (text || '').length;
  const autoW =
    bStyle === 'narration' || bStyle === 'double-box'
      ? Math.max(360, Math.min(820, chars * fSize * 0.42 + 120))
      : Math.max(320, Math.min(620, Math.sqrt(Math.max(8, chars)) * fSize * 1.95 + 110));
  const estLines = Math.max(1, Math.ceil((chars * fSize * 0.54) / Math.max(160, autoW * 0.82)));
  const autoH = Math.max(
    bStyle === 'narration' || bStyle === 'double-box' ? 120 : 185,
    Math.min(540, estLines * fSize * lineH + (bStyle === 'scream' || bStyle === 'burst' ? 170 : 115))
  );

  const w = Math.round(width ?? autoW);
  const h = Math.round(height ?? autoH);

  const bb = targetPanel
    ? getPanelBBox(targetPanel)
    : { minX: 125, minY: 125, maxX: 1975, maxY: 2845, width: 1850, height: 2720, cx: PAGE_WIDTH / 2, cy: PAGE_HEIGHT / 2 };

  const padX = Math.min(bb.width * 0.12, 40);
  const padY = Math.min(bb.height * 0.1, 35);
  let cx = bb.cx;
  let cy = bb.cy;
  const anc = anchor || 'top-left';
  if (anc.includes('left')) cx = bb.minX + w / 2 + padX;
  if (anc.includes('right')) cx = bb.maxX - w / 2 - padX;
  if (anc.includes('top')) cy = bb.minY + h / 2 + padY;
  if (anc.includes('bottom')) cy = bb.maxY - h / 2 - padY;

  cx += (offsetX ?? 0) * bb.width;
  cy += (offsetY ?? 0) * bb.height;

  const defaultTailDir =
    bStyle === 'narration' || bStyle === 'double-box' || bStyle === 'burst'
      ? 'none'
      : anc.includes('right')
      ? 'bottom-left'
      : 'bottom-right';
  const tDir = tailDirection || defaultTailDir;
  const hasTail = tDir !== 'none';

  let tailTip = { x: 0, y: Math.round(h * 0.78) };
  if (tDir === 'bottom-left') tailTip = { x: Math.round(-w * 0.3), y: Math.round(h * 0.78) };
  else if (tDir === 'bottom-right') tailTip = { x: Math.round(w * 0.3), y: Math.round(h * 0.78) };
  else if (tDir === 'left') tailTip = { x: Math.round(-w * 0.75), y: Math.round(h * 0.15) };
  else if (tDir === 'right') tailTip = { x: Math.round(w * 0.75), y: Math.round(h * 0.15) };
  else if (tDir === 'top-left') tailTip = { x: Math.round(-w * 0.3), y: Math.round(-h * 0.78) };
  else if (tDir === 'top-right') tailTip = { x: Math.round(w * 0.3), y: Math.round(-h * 0.78) };

  const defaultCorner =
    bStyle === 'dialogue' || bStyle === 'whisper'
      ? settings.defaultBubbleCornerRadius ?? 100
      : bStyle === 'narration'
      ? 6
      : 0;

  return {
    id: uid('bubble'),
    type: 'bubble',
    name: `${bStyle}: ${(text || '').slice(0, 18)}`,
    panelId: targetPanel ? targetPanel.id : null,
    clipToPanel: Boolean(clipToPanel && targetPanel),
    visible: true,
    locked: false,
    x: Math.round(cx),
    y: Math.round(cy),
    width: w,
    height: h,
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 1,
    style: bStyle,
    text,
    fontFamily: fFamily,
    fontSize: fSize,
    lineHeight: lineH,
    fontWeight: fontWeight || (bStyle === 'scream' || bStyle === 'burst' ? 'bold' : 'normal'),
    fontStyle: 'normal',
    textColor: '#111111',
    fillColor: '#ffffff',
    strokeColor: '#111111',
    strokeWidth: strokeW,
    textAlign: 'center',
    hasTail,
    tailTip,
    tailWidth: 46,
    padding,
    cornerRadius: cornerRadius ?? defaultCorner,
  };
}

function makeBlankPage(settings) {
  const m = (settings.marginMm ?? 12.5) * UNITS_PER_MM;
  const stroke = (settings.defaultPanelStrokeMm ?? 0.7) * UNITS_PER_MM;
  return {
    id: uid('page'),
    backgroundColor: '#ffffff',
    panels: [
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
        stroke: settings.defaultPanelStrokeColor || '#111111',
        strokeWidth: stroke,
        showBorder: true,
      },
    ],
    items: [],
  };
}

const server = new McpServer({
  name: 'manga-studio',
  version: '1.0.0',
});

// === 1. list_projects ===
server.tool(
  'list_projects',
  'List all manga projects saved on the connected Manga Studio server (localhost or Raspberry Pi 2B).',
  {},
  async () => {
    const projects = await client.listProjects();
    return {
      content: [{ type: 'text', text: JSON.stringify({ serverUrl: client.baseUrl, projects }, null, 2) }],
    };
  }
);

// === 2. get_project ===
server.tool(
  'get_project',
  'Get project settings, custom fonts, and a page-by-page summary (panel counts & item counts) for a project.',
  {
    projectId: z.string().describe('Project ID from list_projects'),
  },
  async ({ projectId }) => {
    const proj = await client.getProject(projectId);
    const summary = {
      id: proj.id,
      name: proj.name,
      version: proj.version,
      settings: proj.settings,
      customFonts: (proj.customFonts || []).map((f) => f.family),
      pageCount: proj.pages.length,
      pages: proj.pages.map((p, idx) => ({
        pageNumber: idx + 1,
        displayedPageNumber: (proj.settings?.startPageNumber ?? 1) + idx,
        panelCount: p.panels.length,
        itemCount: p.items.length,
        panelNames: p.panels.map((pan) => pan.name),
      })),
    };
    return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }] };
  }
);

// === 3. get_page ===
server.tool(
  'get_page',
  'Inspect all panels (with bounding boxes) and items (images, speech bubbles, text, manpu, SFX) on a specific 1-based page.',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1).describe('1-based page index'),
  },
  async ({ projectId, pageNumber }) => {
    const proj = await client.getProject(projectId);
    const page = proj.pages[pageNumber - 1];
    if (!page) throw new Error(`Page ${pageNumber} does not exist (project has ${proj.pages.length} pages).`);
    const detail = {
      projectId: proj.id,
      pageNumber,
      panels: page.panels.map((p) => ({
        id: p.id,
        name: p.name,
        shape: p.shape,
        bbox: getPanelBBox(p),
        showBorder: p.showBorder,
      })),
      items: page.items.map((it) => ({
        id: it.id,
        type: it.type,
        name: it.name,
        panelId: it.panelId,
        clipToPanel: it.clipToPanel,
        x: it.x,
        y: it.y,
        width: it.width,
        height: it.height,
        text: it.text ? it.text.slice(0, 80) : undefined,
      })),
    };
    return { content: [{ type: 'text', text: JSON.stringify(detail, null, 2) }] };
  }
);

// === 4. ensure_pages ===
server.tool(
  'ensure_pages',
  'Ensure a project has at least targetPageCount pages (e.g., 24), appending blank A4 pages if needed.',
  {
    projectId: z.string(),
    targetPageCount: z.number().int().min(1).max(100),
  },
  async ({ projectId, targetPageCount }) => {
    const proj = await client.getProject(projectId);
    const added = Math.max(0, targetPageCount - proj.pages.length);
    for (let i = 0; i < added; i++) {
      proj.pages.push(makeBlankPage(proj.settings));
    }
    if (added > 0) await client.saveProject(proj);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ projectId, totalPages: proj.pages.length, added }, null, 2),
        },
      ],
    };
  }
);

// === 5. browse_local_images (Visual Contact Sheet Generator!) ===
server.tool(
  'browse_local_images',
  'Scan a local folder of comic backgrounds or character sprites and return a labeled visual thumbnail contact-sheet image + file path manifest so you can visually choose the best image for each sketched panel.',
  {
    folderPath: z.string().describe('Absolute path to local folder containing PNG/JPG/WebP images'),
    recursive: z.boolean().optional().default(true),
    filter: z.string().optional().default('').describe('Optional filename substring filter (e.g. "hero" or "bg")'),
    page: z.number().int().min(1).optional().default(1),
    pageSize: z.number().int().min(1).max(25).optional().default(16),
  },
  async ({ folderPath, recursive, filter, page, pageSize }) => {
    const sheet = await buildContactSheet({ folderPath, recursive, filter, page, pageSize });
    const content = [
      {
        type: 'text',
        text: JSON.stringify(
          {
            folderPath,
            totalFiles: sheet.totalFiles,
            page: sheet.page,
            totalPages: sheet.totalPages,
            items: sheet.items,
          },
          null,
          2
        ),
      },
    ];
    if (sheet.imageBase64) {
      content.push({
        type: 'image',
        data: sheet.imageBase64,
        mimeType: 'image/jpeg',
      });
    }
    return { content };
  }
);

const RowSchema = z.object({
  heightWeight: z.number().positive().optional().default(1).describe('Relative height weight of this tier/row'),
  columns: z
    .array(
      z.object({
        widthWeight: z.number().positive().optional().default(1),
        name: z.string().optional(),
        slantBottomOffset: z
          .number()
          .min(-0.25)
          .max(0.25)
          .optional()
          .describe('Slant the bottom of the right divider (-0.25 to +0.25 of page width) for dynamic angled manga panels'),
        fill: z.string().optional(),
        showBorder: z.boolean().optional(),
        bleed: z.array(z.enum(['top', 'bottom', 'left', 'right', 'all'])).optional(),
      })
    )
    .min(1),
});

// === 6. set_page_panels ===
server.tool(
  'set_page_panels',
  'Set up clean A4 manga panels on a page using high-level row tiers, column splits, and optional angled dividers (automatically obeys the 12.5mm margin and gutter width).',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    rows: z.array(RowSchema).min(1).describe('Top-to-bottom list of rows/tiers'),
    clearExistingItems: z.boolean().optional().default(false),
  },
  async ({ projectId, pageNumber, rows, clearExistingItems }) => {
    const proj = await client.getProject(projectId);
    while (proj.pages.length < pageNumber) proj.pages.push(makeBlankPage(proj.settings));
    const page = proj.pages[pageNumber - 1];

    const panels = buildPanelsFromRows(rows, proj.settings);
    page.panels = panels;
    if (clearExistingItems) {
      page.items = [];
    } else {
      page.items = page.items.map((it) => ({ ...it, panelId: null, clipToPanel: false }));
    }

    const saved = await client.saveProject(proj);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              pageNumber,
              version: saved.version,
              panels: panels.map((p) => ({ id: p.id, name: p.name, bbox: getPanelBBox(p) })),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// === 7. place_image_in_panel ===
server.tool(
  'place_image_in_panel',
  'Upload a local background or character sprite PNG/JPG and place it clipped into a panel with automatic aspect-preserving framing.',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    localFilePath: z.string().describe('Absolute path to the image file on your PC'),
    panelNameOrId: z.string().nullable().optional().describe('Panel name (e.g. "Panel 1") or ID; omit/null for unclipped'),
    fit: z
      .enum(['cover', 'contain', 'character-bottom', 'character-left', 'character-right'])
      .optional()
      .default('cover'),
    scale: z.number().min(0.1).max(4).optional().default(1),
    offsetX: z.number().min(-1).max(1).optional().default(0).describe('Horizontal shift as fraction of panel width'),
    offsetY: z.number().min(-1).max(1).optional().default(0).describe('Vertical shift as fraction of panel height'),
    flipX: z.boolean().optional().default(false),
    rotation: z.number().min(-180).max(180).optional().default(0),
    clipToPanel: z.boolean().optional().default(true),
    layerOrder: z.enum(['front', 'back']).optional().default('front'),
  },
  async (args) => {
    const proj = await client.getProject(args.projectId);
    const page = proj.pages[args.pageNumber - 1];
    if (!page) throw new Error(`Page ${args.pageNumber} not found`);

    const targetPanel = findPanel(page, args.panelNameOrId);
    const [uploaded, dims] = await Promise.all([
      client.uploadLocalImage(proj.id, args.localFilePath),
      getLocalImageDimensions(args.localFilePath),
    ]);

    const item = buildImageItem({
      uploaded,
      dims,
      targetPanel,
      localFilePath: args.localFilePath,
      fit: args.fit,
      scale: args.scale,
      offsetX: args.offsetX,
      offsetY: args.offsetY,
      flipX: args.flipX,
      rotation: args.rotation,
      clipToPanel: args.clipToPanel,
    });

    if (args.layerOrder === 'back') page.items.unshift(item);
    else page.items.push(item);

    const saved = await client.saveProject(proj);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ placed: item.id, name: item.name, panel: targetPanel?.name || null, version: saved.version }, null, 2),
        },
      ],
    };
  }
);

// === 8. add_speech_bubble ===
server.tool(
  'add_speech_bubble',
  'Insert an English speech bubble (dialogue, thought, narration, double-box, scream, whisper, burst) anchored neatly to a panel with auto-sizing and directional tail.',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    text: z.string(),
    style: z
      .enum(['dialogue', 'thought', 'narration', 'double-box', 'scream', 'whisper', 'burst'])
      .optional()
      .default('dialogue'),
    panelNameOrId: z.string().nullable().optional(),
    anchor: z
      .enum([
        'top-left',
        'top-center',
        'top-right',
        'mid-left',
        'center',
        'mid-right',
        'bottom-left',
        'bottom-center',
        'bottom-right',
      ])
      .optional()
      .default('top-left'),
    tailDirection: z
      .enum(['none', 'bottom-left', 'bottom-center', 'bottom-right', 'left', 'right', 'top-left', 'top-right'])
      .optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    fontSize: z.number().optional(),
    fontWeight: z.enum(['normal', 'bold']).optional(),
    cornerRadius: z.number().min(0).max(100).optional(),
    clipToPanel: z.boolean().optional().default(false),
    offsetX: z.number().min(-1).max(1).optional().default(0),
    offsetY: z.number().min(-1).max(1).optional().default(0),
  },
  async (args) => {
    const proj = await client.getProject(args.projectId);
    const page = proj.pages[args.pageNumber - 1];
    if (!page) throw new Error(`Page ${args.pageNumber} not found`);

    const targetPanel = findPanel(page, args.panelNameOrId);
    const bubble = buildBubbleItem({ ...args, targetPanel, settings: proj.settings });
    page.items.push(bubble);
    const saved = await client.saveProject(proj);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ id: bubble.id, style: bubble.style, x: bubble.x, y: bubble.y, version: saved.version }, null, 2),
        },
      ],
    };
  }
);

// === 9. add_free_text ===
server.tool(
  'add_free_text',
  'Add unclipped free text outside or inside panels (e.g., Chapter Title, Scene Caption).',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    text: z.string(),
    x: z.number().optional().default(1050),
    y: z.number().optional().default(220),
    width: z.number().optional().default(1600),
    fontFamily: z.string().optional().default('Anton'),
    fontSize: z.number().optional().default(88),
    textColor: z.string().optional().default('#111111'),
    textAlign: z.enum(['left', 'center', 'right']).optional().default('center'),
  },
  async (args) => {
    const proj = await client.getProject(args.projectId);
    const page = proj.pages[args.pageNumber - 1];
    if (!page) throw new Error(`Page ${args.pageNumber} not found`);

    const item = {
      id: uid('text'),
      type: 'text',
      name: args.text.slice(0, 24),
      panelId: null,
      clipToPanel: false,
      visible: true,
      locked: false,
      x: Math.round(args.x),
      y: Math.round(args.y),
      width: Math.round(args.width),
      height: Math.round(args.fontSize * 1.6),
      rotation: 0,
      flipX: false,
      flipY: false,
      opacity: 1,
      text: args.text,
      fontFamily: args.fontFamily,
      fontSize: args.fontSize,
      lineHeight: 1.15,
      fontWeight: 'bold',
      fontStyle: 'normal',
      textColor: args.textColor,
      strokeColor: '#ffffff',
      strokeWidth: 0,
      textAlign: args.textAlign,
      letterSpacing: 2,
    };
    page.items.push(item);
    const saved = await client.saveProject(proj);
    return {
      content: [{ type: 'text', text: JSON.stringify({ id: item.id, version: saved.version }, null, 2) }],
    };
  }
);

// === 10. batch_layout_page (1-call atomic full-page draft!) ===
server.tool(
  'batch_layout_page',
  'Assemble an entire manga page in ONE atomic save: create panels from rows/columns, upload & place all backgrounds and character sprites (clipped cleanly), and insert all speech bubbles and titles.',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    rows: z.array(RowSchema).min(1).describe('Top-to-bottom panel layout matching the rough sketch'),
    images: z
      .array(
        z.object({
          panelName: z.string().describe('Target panel name (e.g. "Panel 1")'),
          localFilePath: z.string(),
          fit: z
            .enum(['cover', 'contain', 'character-bottom', 'character-left', 'character-right'])
            .optional()
            .default('cover'),
          scale: z.number().optional().default(1),
          offsetX: z.number().optional().default(0),
          offsetY: z.number().optional().default(0),
          flipX: z.boolean().optional().default(false),
          rotation: z.number().optional().default(0),
          clipToPanel: z.boolean().optional().default(true),
        })
      )
      .optional()
      .default([]),
    bubbles: z
      .array(
        z.object({
          panelName: z.string().nullable().optional(),
          text: z.string(),
          style: z
            .enum(['dialogue', 'thought', 'narration', 'double-box', 'scream', 'whisper', 'burst'])
            .optional()
            .default('dialogue'),
          anchor: z
            .enum([
              'top-left',
              'top-center',
              'top-right',
              'mid-left',
              'center',
              'mid-right',
              'bottom-left',
              'bottom-center',
              'bottom-right',
            ])
            .optional()
            .default('top-left'),
          tailDirection: z
            .enum(['none', 'bottom-left', 'bottom-center', 'bottom-right', 'left', 'right', 'top-left', 'top-right'])
            .optional(),
          fontSize: z.number().optional(),
          clipToPanel: z.boolean().optional().default(false),
          offsetX: z.number().optional().default(0),
          offsetY: z.number().optional().default(0),
        })
      )
      .optional()
      .default([]),
    replaceExistingPageContent: z.boolean().optional().default(true),
  },
  async ({ projectId, pageNumber, rows, images, bubbles, replaceExistingPageContent }) => {
    const proj = await client.getProject(projectId);
    while (proj.pages.length < pageNumber) proj.pages.push(makeBlankPage(proj.settings));
    const page = proj.pages[pageNumber - 1];

    const panels = buildPanelsFromRows(rows, proj.settings);
    page.panels = panels;
    if (replaceExistingPageContent) page.items = [];

    // Deduplicate local uploads within the batch
    const uploadCache = new Map();
    const placedImages = [];
    for (const imgSpec of images) {
      const abs = path.resolve(imgSpec.localFilePath);
      if (!uploadCache.has(abs)) {
        const [uploaded, dims] = await Promise.all([
          client.uploadLocalImage(proj.id, abs),
          getLocalImageDimensions(abs),
        ]);
        uploadCache.set(abs, { uploaded, dims });
      }
      const { uploaded, dims } = uploadCache.get(abs);
      const targetPanel = findPanel(page, imgSpec.panelName);
      const item = buildImageItem({
        uploaded,
        dims,
        targetPanel,
        localFilePath: abs,
        fit: imgSpec.fit,
        scale: imgSpec.scale,
        offsetX: imgSpec.offsetX,
        offsetY: imgSpec.offsetY,
        flipX: imgSpec.flipX,
        rotation: imgSpec.rotation,
        clipToPanel: imgSpec.clipToPanel,
      });
      page.items.push(item);
      placedImages.push({ id: item.id, name: item.name, panel: targetPanel?.name || null });
    }

    const placedBubbles = [];
    for (const bSpec of bubbles) {
      const targetPanel = findPanel(page, bSpec.panelName);
      const bubble = buildBubbleItem({
        ...bSpec,
        targetPanel,
        settings: proj.settings,
      });
      page.items.push(bubble);
      placedBubbles.push({ id: bubble.id, panel: targetPanel?.name || null, text: bubble.text.slice(0, 32) });
    }

    const saved = await client.saveProject(proj);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: true,
              pageNumber,
              version: saved.version,
              panelsCreated: panels.length,
              imagesPlaced: placedImages.length,
              bubblesAdded: placedBubbles.length,
              panels: panels.map((p) => p.name),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// === 11. update_item & delete_item ===
server.tool(
  'update_item',
  'Update properties of an existing item on a page (position, size, rotation, flipX, text, fontSize, clipToPanel, etc.).',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    itemId: z.string(),
    patch: z.record(z.any()).describe('Partial fields to merge onto the item'),
  },
  async ({ projectId, pageNumber, itemId, patch }) => {
    const proj = await client.getProject(projectId);
    const page = proj.pages[pageNumber - 1];
    if (!page) throw new Error(`Page ${pageNumber} not found`);
    const idx = page.items.findIndex((i) => i.id === itemId);
    if (idx === -1) throw new Error(`Item ${itemId} not found on page ${pageNumber}`);
    page.items[idx] = { ...page.items[idx], ...patch, id: itemId };
    const saved = await client.saveProject(proj);
    return {
      content: [{ type: 'text', text: JSON.stringify({ updated: itemId, version: saved.version }, null, 2) }],
    };
  }
);

server.tool(
  'delete_item',
  'Remove an item from a page by itemId.',
  {
    projectId: z.string(),
    pageNumber: z.number().int().min(1),
    itemId: z.string(),
  },
  async ({ projectId, pageNumber, itemId }) => {
    const proj = await client.getProject(projectId);
    const page = proj.pages[pageNumber - 1];
    if (!page) throw new Error(`Page ${pageNumber} not found`);
    const before = page.items.length;
    page.items = page.items.filter((i) => i.id !== itemId);
    const saved = await client.saveProject(proj);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ deleted: before - page.items.length, version: saved.version }, null, 2),
        },
      ],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
