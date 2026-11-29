import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function scanImages(dir, recursive, out = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) await scanImages(full, recursive, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (IMAGE_EXTS.has(ext)) out.push(full);
    }
  }
  return out;
}

/**
 * Generates a labeled thumbnail contact-sheet JPEG so multimodal AI agents
 * can visually inspect 16-25 local sprites/backgrounds in a single tool call.
 */
export async function buildContactSheet({
  folderPath,
  recursive = true,
  filter = '',
  page = 1,
  pageSize = 16,
}) {
  const absRoot = path.resolve(folderPath);
  let files = await scanImages(absRoot, recursive);
  files.sort((a, b) => a.localeCompare(b));

  if (filter && filter.trim()) {
    const needle = filter.trim().toLowerCase();
    files = files.filter((f) => path.relative(absRoot, f).toLowerCase().includes(needle));
  }

  const clampedPageSize = Math.max(1, Math.min(25, Math.round(pageSize)));
  const totalFiles = files.length;
  const totalPages = Math.max(1, Math.ceil(totalFiles / clampedPageSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.round(page)));
  const startIdx = (safePage - 1) * clampedPageSize;
  const slice = files.slice(startIdx, startIdx + clampedPageSize);

  if (slice.length === 0) {
    return {
      totalFiles: 0,
      page: 1,
      totalPages: 1,
      items: [],
      imageBase64: null,
    };
  }

  const cols = slice.length <= 4 ? slice.length : slice.length <= 9 ? 3 : slice.length <= 16 ? 4 : 5;
  const rows = Math.ceil(slice.length / cols);
  const cellW = 280;
  const thumbH = 220;
  const labelH = 44;
  const cellH = thumbH + labelH;
  const pad = 10;

  const sheetW = cols * cellW + (cols + 1) * pad;
  const sheetH = rows * cellH + (rows + 1) * pad;

  const composites = [];
  const manifest = [];

  for (let i = 0; i < slice.length; i++) {
    const filePath = slice[i];
    const relPath = path.relative(absRoot, filePath);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + pad);
    const y = pad + row * (cellH + pad);
    const indexNum = startIdx + i + 1;

    let width = 0;
    let height = 0;
    let thumbBuf = null;
    try {
      const meta = await sharp(filePath).metadata();
      width = meta.width || 0;
      height = meta.height || 0;
      thumbBuf = await sharp(filePath)
        .resize(cellW - 12, thumbH - 12, {
          fit: 'contain',
          background: { r: 226, g: 232, b: 240, alpha: 1 },
        })
        .flatten({ background: { r: 226, g: 232, b: 240 } })
        .png()
        .toBuffer();
    } catch {
      thumbBuf = null;
    }

    const displayName =
      relPath.length > 32 ? '…' + relPath.slice(-31) : relPath;

    const tileSvg = Buffer.from(
      `<svg width="${cellW}" height="${cellH}" xmlns="http://www.w3.org/2000/svg">
        <rect x="0" y="0" width="${cellW}" height="${cellH}" rx="8" fill="#1e293b" stroke="#475569" stroke-width="2"/>
        <rect x="6" y="6" width="${cellW - 12}" height="${thumbH - 12}" rx="4" fill="#e2e8f0"/>
        <rect x="8" y="8" width="42" height="24" rx="5" fill="#2563eb"/>
        <text x="29" y="24" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="bold">#${indexNum}</text>
        <text x="10" y="${thumbH + 18}" fill="#f8fafc" font-family="sans-serif" font-size="13" font-weight="bold">${escapeXml(displayName)}</text>
        <text x="10" y="${thumbH + 35}" fill="#94a3b8" font-family="sans-serif" font-size="11">${width}×${height}</text>
      </svg>`
    );

    composites.push({ input: tileSvg, left: x, top: y });
    if (thumbBuf) {
      composites.push({ input: thumbBuf, left: x + 6, top: y + 6 });
      // Re-stamp index badge on top of thumbnail
      const badgeSvg = Buffer.from(
        `<svg width="46" height="26" xmlns="http://www.w3.org/2000/svg">
          <rect x="0" y="0" width="46" height="26" rx="5" fill="#2563eb"/>
          <text x="23" y="18" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="bold">#${indexNum}</text>
        </svg>`
      );
      composites.push({ input: badgeSvg, left: x + 10, top: y + 10 });
    }

    manifest.push({
      index: indexNum,
      relativePath: relPath,
      filePath,
      width,
      height,
    });
  }

  const sheetBuf = await sharp({
    create: {
      width: sheetW,
      height: sheetH,
      channels: 3,
      background: { r: 15, g: 23, b: 42 },
    },
  })
    .composite(composites)
    .jpeg({ quality: 82 })
    .toBuffer();

  return {
    totalFiles,
    page: safePage,
    totalPages,
    items: manifest,
    imageBase64: sheetBuf.toString('base64'),
  };
}

export async function getLocalImageDimensions(filePath) {
  const meta = await sharp(path.resolve(filePath)).metadata();
  return {
    width: meta.width || 800,
    height: meta.height || 800,
  };
}
