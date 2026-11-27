import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsPDF } from 'jspdf';
import { A4_HEIGHT_MM, A4_WIDTH_MM, PAGE_HEIGHT, PAGE_WIDTH, Page, Project } from '../types';
import { PageSvgContent } from '../components/PageSvgContent';

const assetDataUrlCache = new Map<string, string>();
let embeddedFontCssCache: { key: string; css: string } | null = null;

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function fetchAsDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url;
  if (assetDataUrlCache.has(url)) return assetDataUrlCache.get(url)!;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}`);
  const blob = await res.blob();
  const dataUrl = await blobToDataUrl(blob);
  assetDataUrlCache.set(url, dataUrl);
  return dataUrl;
}

/**
 * Collects all @font-face rules currently loaded in document.styleSheets plus custom project fonts,
 * converts their font files to base64 data URLs, and returns a self-contained CSS block for SVG export.
 */
async function buildEmbeddedFontCss(project: Project): Promise<string> {
  const cacheKey = project.customFonts.map((f) => f.filename).join('|');
  if (embeddedFontCssCache && embeddedFontCssCache.key === cacheKey) {
    return embeddedFontCssCache.css;
  }

  const rules: string[] = [];

  // 1. Scan loaded stylesheets for bundled @fontsource font faces
  for (const sheet of Array.from(document.styleSheets)) {
    let cssRules: CSSRuleList;
    try {
      cssRules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(cssRules)) {
      if (rule instanceof CSSFontFaceRule) {
        const text = rule.cssText;
        const urlMatch = text.match(/url\(["']?([^"')]+)["']?\)/);
        if (!urlMatch) continue;
        const rawUrl = urlMatch[1];
        try {
          const resolvedUrl = new URL(rawUrl, sheet.href || window.location.href).href;
          const dataUrl = await fetchAsDataUrl(resolvedUrl);
          rules.push(text.replace(urlMatch[0], `url("${dataUrl}")`));
        } catch {
          // ignore unfetchable font
        }
      }
    }
  }

  // 2. Embed custom uploaded fonts explicitly
  for (const cf of project.customFonts) {
    try {
      const dataUrl = await fetchAsDataUrl(cf.url);
      rules.push(`@font-face { font-family: "${cf.family}"; src: url("${dataUrl}"); }`);
    } catch {
      // skip
    }
  }

  const css = rules.join('\n');
  embeddedFontCssCache = { key: cacheKey, css };
  return css;
}

/**
 * Replaces all image asset URLs on a cloned Page with base64 data URLs so SVG->Canvas never taints.
 */
async function inlinePageImages(page: Page): Promise<Page> {
  const cloned: Page = JSON.parse(JSON.stringify(page));
  await Promise.all(
    cloned.items.map(async (item) => {
      if (item.type === 'image' && item.assetUrl) {
        try {
          item.assetUrl = await fetchAsDataUrl(item.assetUrl);
        } catch {
          // keep original if failed
        }
      } else if (item.type === 'manpu' && item.customUrl) {
        try {
          item.customUrl = await fetchAsDataUrl(item.customUrl);
        } catch {
          // keep
        }
      }
    })
  );
  return cloned;
}

export async function renderPageToCanvas(
  project: Project,
  pageIndex: number,
  dpi = 300
): Promise<HTMLCanvasElement> {
  const page = project.pages[pageIndex];
  if (!page) throw new Error(`Page ${pageIndex + 1} not found`);

  const pxWidth = Math.round((A4_WIDTH_MM / 25.4) * dpi); // 2480 at 300 DPI
  const pxHeight = Math.round((A4_HEIGHT_MM / 25.4) * dpi); // 3508 at 300 DPI

  const [inlinedPage, fontCss] = await Promise.all([
    inlinePageImages(page),
    buildEmbeddedFontCss(project),
  ]);

  const innerMarkup = renderToStaticMarkup(
    React.createElement(PageSvgContent, {
      page: inlinedPage,
      pageIndex,
      settings: project.settings,
      interactive: false,
    })
  );

  const svgString = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pxWidth}" height="${pxHeight}" viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">`,
    fontCss ? `<defs><style><![CDATA[${fontCss}]]></style></defs>` : '',
    innerMarkup,
    `</svg>`,
  ].join('');

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = (err) => reject(err);
      el.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = pxWidth;
    canvas.height = pxHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = page.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, pxWidth, pxHeight);
    ctx.drawImage(img, 0, 0, pxWidth, pxHeight);
    return canvas;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function sanitizeFileBase(name: string): string {
  return (name || 'manga').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'manga';
}

export async function exportSinglePagePng(
  project: Project,
  pageIndex: number,
  dpi = 300
): Promise<void> {
  const canvas = await renderPageToCanvas(project, pageIndex, dpi);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
  });
  const num = String(project.settings.startPageNumber + pageIndex).padStart(2, '0');
  triggerDownload(blob, `${sanitizeFileBase(project.name)}_p${num}.png`);
}

export async function exportBatchPngs(
  project: Project,
  pageIndices: number[],
  dpi = 300,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const base = sanitizeFileBase(project.name);
  for (let i = 0; i < pageIndices.length; i++) {
    const idx = pageIndices[i];
    const canvas = await renderPageToCanvas(project, idx, dpi);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png');
    });
    const num = String(project.settings.startPageNumber + idx).padStart(2, '0');
    triggerDownload(blob, `${base}_p${num}.png`);
    onProgress?.(i + 1, pageIndices.length);
    // Short breathing pause so browser doesn't drop rapid sequential downloads
    await new Promise((r) => setTimeout(r, 220));
  }
}

export async function exportMultiPagePdf(
  project: Project,
  pageIndices: number[],
  dpi = 300,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  for (let i = 0; i < pageIndices.length; i++) {
    const idx = pageIndices[i];
    if (i > 0) pdf.addPage('a4', 'portrait');
    const canvas = await renderPageToCanvas(project, idx, dpi);
    // High-quality JPEG inside PDF keeps 24-page 300 DPI PDF manageable (~15-35MB instead of 250MB)
    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    pdf.addImage(imgData, 'JPEG', 0, 0, A4_WIDTH_MM, A4_HEIGHT_MM, undefined, 'FAST');
    onProgress?.(i + 1, pageIndices.length);
    await new Promise((r) => setTimeout(r, 30));
  }

  pdf.save(`${sanitizeFileBase(project.name)}_A4.pdf`);
}
