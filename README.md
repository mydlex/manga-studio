# Manga Studio

**A lightweight, self-hostable A4 manga & comic page layout, panel clipping, speech lettering, manpu (漫符), and curved SFX studio.**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React + TypeScript](https://img.shields.io/badge/React_18-TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Docker Multi-Arch](https://img.shields.io/badge/Docker-amd64%20%7C%20arm64%20%7C%20arm%2Fv7%20(RPi%202B)-2496ED?logo=docker&logoColor=white)](Dockerfile.rpi2b)

Manga Studio is designed for creators who already prepare their backgrounds and character sprites in Photoshop/CSP/Blender and want a fast, dedicated tool to lay out multi-page A4 comics—handling panel slicing, multi-image clipping, pop-out elements, speech bubbles with curvable tails, manga manpu symbols, curved SFX lettering, and print-ready 300 DPI PNG + A4 PDF batch exports.

---

## Screenshots

### Full A4 Workspace, Dynamic Panels & Split Inspector
![Manga Studio Workspace Overview](docs/screenshots/workspace-overview.png)

### Vector Manpu (漫符) Library & Curvable Speech Bubble Tails
![Manpu Library and Curvable Speech Bubbles](docs/screenshots/manpu-and-bubbles.png)

### Bendable SFX Text with Size Ramps & Per-Letter Tweaks
![SFX Curve and Lettering Controls](docs/screenshots/sfx-lettering.png)

---

## Key Features

### Exact A4 Page Setup & Multi-Page Management
- **Print-accurate A4 canvas** (`210 × 297 mm`) with **1.25 cm (`12.5 mm`) margins** on all four sides and a toggleable cyan margin guide.
- **Book-style alternating outer-corner footer page numbers** (Left-to-Right odd = bottom-right, even = bottom-left), plus Right-to-Left manga, centered, hidden, configurable start page number, and per-page hide toggles for cover/chapter pages.
- **Multi-page navigator** built for full-length chapters (24+ pages): batch-add pages, duplicate, reorder, delete, and merge pages from a teammate's project.

### Flexible Panel Creation & Gutter-Linked Resizing
- **Custom Grid generator** (`Rows × Cols`, e.g., `5 × 1` five-tier manga pages) plus quick classic layout presets.
- **Knife Slice tool (`K`)**: drag horizontally, vertically, or diagonally across any panel to split it with an exact parallel gutter (`Shift` snaps to 0° / 45° / 90°).
- **Floating shapes**: draw Rectangles, Circles/Ellipses, and Custom Polygons (including bleed panels extending past the margins).
- **Pro panel reshaping**:
  - Drag any **side/edge** in any direction (`Shift` locks H/V) with **automatic neighbor-gutter linking** so adjacent panels resize together while preserving the exact gap (`Ctrl` unlinks temporarily).
  - Drag corner nodes with **auto-snapping & live alignment guides** to other panel nodes and page margins.
  - Click green **`+`** edge midpoints to insert corners; hold **`Alt`** to display red **`−`** delete buttons on nodes (or right-click a node).

### Multi-Image Clipping & Pop-Out Layering
- **Drag & drop multiple images** (backgrounds + transparent character sprites) directly from File Explorer onto any panel.
- **Free transform**: move (`Shift` locks H/V, auto-snaps to panel borders), resize with or without aspect-ratio lock, rotate (`Shift` snaps 15°), flip H/V, **Fill Panel / Fit Inside**, and **Restore Original Aspect Ratio**.
- **Per-item `Clip to Panel` toggle**: unclip any speech bubble, character sprite, manpu, or SFX so it dramatically bursts over panel borders—or check `Clip to Panel` to auto-detect the panel underneath (or interactively click the target panel on the page).
- **Multi-select (`Shift + Click` or box-drag marquee)**: move, nudge, align, duplicate, delete, or clip multiple items together.

### Speech Bubbles, Free Text, Fonts & Manpu (漫符)
- **7 vector speech bubble styles**: Dialogue, Monologue/Thought Cloud, Narration Box, Double Narration, Screaming, Whisper, and Shock Burst—with **adjustable corner roundness (`0%–100%`)**, **adjustable text padding**, and **curvable Bézier tails** (drag the orange tip and purple curve handle to route tails cleanly around characters).
- **Drag & drop presets**: drag bubbles, manpu, free text, or SFX straight from the left sidebar onto the exact spot on your page.
- **30+ recolorable vector Manpu** covering character expressions (`!`, `!!`, `?`, `!?`, `?!`, shock crowns, frustration scribble, dizzy stars/spiral, sweat spray arc, blush hatch, halo shine rays, double anger, `Zzz...`, happy flowers, cross bandage, gloom lines), movement/gestures (hand/arm swing, small body jolt, walking step, shiver, quick dash, fast puff), and action backgrounds (radial focus lines, horizontal speed lines, impact flash)—plus upload your own custom PNG/SVG manpu.
- **Offline bundled + custom fonts**: 6 comic & SFX fonts bundled offline (`Comic Neue`, `Patrick Hand`, `Bangers`, `Anton`, `Bungee`, `Permanent Marker`) + upload your own `.ttf` / `.otf` / `.woff2` font files (automatically embedded into PNG & PDF exports).

### Bendable SFX Text & Global Batch Overrides
- **SFX Text tool**: starts straight and uniform, with draggable Bézier curve handles, auto or manual letter spacing, size ramps (`Small → Large`, `Large → Small`, `Arch`, `Valley`), per-letter scale/rotation/offset overrides, and clean manga outline presets.
- **Global Defaults & Batch Override**: update panel border thickness/color or speech bubble font, size, line height, border width, padding, and roundness across the current page or **all pages at once**.
- **Photoshop-style split right sidebar**: independent scrollable **Properties** (top) and **Page Layers** (bottom) with a draggable resize bar, collapsible panel folders, color-coded type badges (`IMG`, `BUB`, `TXT`, `SFX`, `MNP`), and auto-expand/scroll to the selected item.

### AI Art-Style Restyler (Gemini API & Local Stable Diffusion)
- **Gemini API Image Editing (`gemini-2.5-flash-image` / `gemini-3.1-flash-image`)**: Paste your Google AI Studio API key (kept locally in browser `localStorage`), pin 1–3 **Style Reference Images** so all pages share identical line weight & color palette, auto-match panel aspect ratios, and restyle single panels or **batch-restyle every unique image across all pages** with automatic rate-limit retry.
- **Local Stable Diffusion (A1111 / Forge)**: Also supports connecting directly to a local Automatic1111/Forge instance (`--api --cors-allow-origins=*`) with checkpoint/LoRA pickers and ControlNet pose locking.

### Batch Export, Backups & Password Lock
- **300 DPI PNGs** (`2480 × 3508 px`) and **print-ready multi-page A4 PDF** export (single page, page range, or all pages—rendered client-side with all images and fonts embedded).
- **1-Click `.manga.zip` Backup & Restore**: download any project as a single portable `.manga.zip` archive (packaging `project.json`, all `assets/`, and custom `fonts/` with zero base64 bloat) and import it back into any Manga Studio instance.
- **Optional Password Lock (`APP_PASSWORD`)**: set the `APP_PASSWORD` environment variable when hosting on a public domain to protect all API routes & assets behind a 30-day HMAC-signed `HttpOnly` cookie with brute-force rate limiting and a top-bar Logout button (leave unset on local PC for instant open).
- **Local disk storage** with SHA-256 deduplicated image assets (`data/projects/<id>/`), optimistic version conflict detection (`HTTP 409`), and **Append Pages from Another Project** so two creators can split a chapter and merge into one PDF.

---

## Quick Start (Local PC)

### Prerequisites
- [Node.js 20+](https://nodejs.org/)

### Install & Run
```bash
git clone https://github.com/mydlex/manga-studio.git
cd manga-studio
npm install
npm run build
npm start
```
Open **`http://localhost:3001`** in your browser.

- **Windows 1-Click Standalone Window:** Double-click `MangaStudio.bat` to start the server and open Manga Studio in a clean borderless desktop app window (via Edge/Chrome `--app` mode).
- **Development Mode (hot reload):**
  ```bash
  npm run dev
  ```
  Opens the Vite client at `http://localhost:5173` proxying `/api` to the local Node server on port `3001`.

---

## Self-Hosting with Docker (Including Raspberry Pi 2B `linux/arm/v7`)

Manga Studio is architected so **~99% of rendering, interaction, and 300 DPI PNG/PDF export happens in each user's browser**, while the backend (`server/index.mjs`) is a **zero-dependency Node.js file server** using only **~25–45 MB RAM**. That makes it effortless to host for a small team on a **Raspberry Pi 2 Model B (1 GB RAM, ARMv7)** behind Cloudflare Tunnel or Tailscale.

### Option A — Pull the Prebuilt Multi-Arch Image (Easiest on RPi 2B)
GitHub Actions automatically builds and publishes images for `linux/arm/v7` (RPi 2B), `linux/arm64` (RPi 3/4/5), and `linux/amd64`:

```yaml
# docker-compose.yml
services:
  manga-studio:
    image: ghcr.io/mydlex/manga-studio:latest
    container_name: manga-studio
    restart: unless-stopped
    ports:
      - "3001:3001"
    environment:
      - PORT=3001
      - DATA_DIR=/data
      # Optional: set APP_PASSWORD to require a password on public domains (30-day signed cookie)
      - APP_PASSWORD=your-secret-password
    volumes:
      - ./data:/data
```
```bash
docker compose up -d
```

### Option B — Build Prebuilt Bundle Directly on RPi 2B (Fast, Zero Pi Compilation)
Avoid running TypeScript/Vite bundling on a 1 GB RPi 2B by building `dist/` once on your PC:

1. On your PC:
   ```bash
   npm install
   npm run build
   ```
2. Copy `dist/`, `server/`, `package.json`, `Dockerfile.rpi2b`, and `docker-compose.yml` to your Raspberry Pi 2B.
3. On your Raspberry Pi 2B:
   ```bash
   docker build -f Dockerfile.rpi2b -t manga-studio:rpi2b .
   docker run -d --name manga-studio --restart unless-stopped \
     -p 3001:3001 -v $(pwd)/data:/data manga-studio:rpi2b
   ```

Point your Cloudflare Tunnel / reverse proxy to `http://localhost:3001`.

> **Team Tip:** When two people collaborate on a 24-page manga, either work on separate projects (e.g., Pages 1–12 and 13–24) and combine them via **Projects → Append Pages**, or edit the same project with built-in version conflict warnings before overwriting.

---

## AI-Assisted Comic Layout via MCP Server

Manga Studio includes a built-in **Model Context Protocol (MCP)** server (`mcp/index.mjs`) so agentic AI assistants (Antigravity, Claude Desktop, Cursor, etc.) can read your rough comic sketch + dialogue script, visually browse your local sprite/background folders via auto-generated **thumbnail contact sheets**, and lay out panels, clipped images, and speech bubbles directly onto your local PC or remote Raspberry Pi 2B Manga Studio server!

### 1. Install MCP Dependencies (on your PC)
```bash
cd mcp
npm install
```

### 2. Configure Your AI Client (`mcp_config.json`)
Add to `~/.gemini/config/mcp_config.json` (Antigravity) or your MCP client config:
```json
{
  "mcpServers": {
    "manga-studio": {
      "command": "node",
      "args": ["x:/Projects/manga-studio/mcp/index.mjs"],
      "env": {
        "MANGA_STUDIO_URL": "https://comic.yourdomain.com",
        "MANGA_STUDIO_PASSWORD": "your-app-password"
      }
    }
  }
}
```
*(For local PC usage, set `MANGA_STUDIO_URL` to `http://127.0.0.1:3001` and leave `MANGA_STUDIO_PASSWORD` empty.)*

### 3. Available MCP Tools
- `list_projects` / `get_project` / `get_page` / `ensure_pages`
- `browse_local_images` — generates a labeled 4×4 thumbnail contact sheet JPEG + path manifest so the AI can visually pick the right background & character expression for each sketched panel
- `set_page_panels` — builds clean A4 row/column/slanted panel layouts respecting your exact margins & gutters
- `place_image_in_panel` — uploads local PNG/JPG sprites & backgrounds with exact aspect-ratio framing (`cover`, `contain`, `character-bottom`, `character-left`, `character-right`)
- `add_speech_bubble` / `add_free_text` — auto-sized English bubbles with directional tails
- `batch_layout_page` — lays out an entire page (panels + images + bubbles) in a single atomic save
- `update_item` / `delete_item` — surgical tweaks

After the AI finishes drafting a page, click the **Reload** icon (↻) next to Save in Manga Studio's top bar to pull the changes immediately and add your final framing, manpu, and SFX!

---

## Keyboard Shortcuts & Canvas Controls

| Action | Shortcut / Control |
|---|---|
| Zoom canvas | **Mouse Wheel** (zooms toward cursor) |
| Pan canvas | **Middle-Click + Drag** or **Hold `Space` + Drag** (or `H` tool) |
| Select / Knife / Pan tool | `V` / `K` / `H` |
| Lock horizontal/vertical move | **Hold `Shift`** while dragging item(s) or panel side |
| Snap Knife cut to 0° / 45° / 90° | **Hold `Shift`** while slicing |
| Toggle aspect-ratio lock | **Hold `Shift`** while dragging image corner |
| Multi-select items | **`Shift + Click`** or **box-drag** across canvas |
| Select a locked layer on canvas | **Hold `Ctrl` + Click** (locked layers are click-through by default!) |
| Delete panel corner node | **Hold `Alt`** (turns nodes into red `−`) and click, or **Right-Click** node |
| Unlink neighbor panel gutter | **Hold `Ctrl`** while dragging a panel side |
| Bypass snapping temporarily | **Hold `Alt`** while dragging |
| Context menu | **Right-Click** any item or panel |
| Quick-edit bubble / text / SFX | **Double-Click** on canvas |
| Nudge selected item(s) | **Arrow Keys** (`Shift + Arrow` for larger step) |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`) |
| Copy / Paste across pages | `Ctrl+C` / `Ctrl+V` (or Right-Click → Copy / Paste Here) |
| Duplicate / Delete / Save | `Ctrl+D` / `Del` / `Ctrl+S` |

---

## Project Structure

```text
manga-studio/
├── server/
│   └── index.mjs              # Zero-dependency Node.js REST API + static file server
├── src/
│   ├── components/
│   │   ├── MangaCanvas.tsx    # Interactive A4 SVG canvas, gizmos, snapping & context menu
│   │   ├── PageSvgContent.tsx # Pure SVG renderer shared by live editor & 300 DPI export
│   │   ├── LeftSidebar.tsx    # Panels, custom grid, bubbles, manpu library & pages tabs
│   │   ├── InspectorPanel.tsx # Split Properties + collapsible Page Layers panel
│   │   ├── GlobalSettingsModal.tsx # Global defaults & batch override modal
│   │   ├── ProjectModal.tsx   # Project manager + team page merge
│   │   ├── ExportModal.tsx    # Batch 300 DPI PNG & print-ready A4 PDF exporter
│   │   └── NumberInput.tsx    # Smooth uncontrolled-draft numeric input
│   ├── utils/
│   │   ├── geometry.ts        # Sutherland-Hodgman polygon slicing, grids & hit-testing
│   │   ├── bubbles.ts         # Procedural speech bubbles, curvable tails & text wrapping
│   │   ├── manpu.ts           # Built-in recolorable SVG manpu library
│   │   ├── sfx.ts             # Cubic Bézier arc-length SFX glyph placement & size ramps
│   │   ├── export.ts          # Font/image-embedding SVG → 300 DPI Canvas PNG & jsPDF
│   │   └── api.ts             # Backend REST client with optimistic lock handling
│   ├── App.tsx                # Workspace state, undo/redo history & shortcuts
│   ├── types.ts               # Project, Page, Panel & CanvasItem schemas
│   └── styles.css             # Dark studio theme
├── docs/screenshots/          # README screenshots
├── Dockerfile                 # Multi-stage Docker build
├── Dockerfile.rpi2b           # Prebuilt fast-deploy Dockerfile for Raspberry Pi 2B (arm/v7)
├── docker-compose.yml         # Docker Compose configuration with /data volume
├── .github/workflows/
│   └── docker-rpi.yml         # Multi-arch Docker build (arm/v7, arm64, amd64) → GHCR
└── MangaStudio.bat            # Windows 1-click standalone window launcher
```

---

## Contributing

Contributions, bug reports, and new SVG manpu presets are welcome!
1. Fork the repository and create a feature branch (`git checkout -b feat/my-feature`).
2. Run `npm run dev` to test locally and `npm run build` to verify TypeScript & bundling.
3. Open a Pull Request describing your changes.

## License

Released under the [MIT License](LICENSE).
