export interface GeminiStyleRef {
  id: string;
  name: string;
  dataUrl: string; // compact JPEG/PNG data URL
}

export interface GeminiRestyleSettings {
  apiKey: string;
  model: string;
  prompt: string;
  aspectRatioMode: 'auto' | '1:1' | '3:2' | '2:3' | '4:3' | '3:4' | '16:9' | '9:16' | '4:5' | '5:4';
  delayMs: number; // polite pause between batch requests to avoid RPM limits
}

export const GEMINI_SETTINGS_KEY = 'manga-studio-gemini-restyle-v1';

export const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image-preview',
  'gemini-3.1-flash-image',
  'gemini-3-pro-image-preview',
];

export const DEFAULT_GEMINI_SCOTT_PILGRIM_PROMPT =
  'Redraw the target comic panel in the exact Scott Pilgrim graphic novel art style (Bryan Lee O\'Malley style): bold clean black ink outlines with consistent weight, expressive simplified comic faces, vivid flat cel shading, crisp graphic novel color palette, and subtle comic print feel. Strictly preserve the exact scene composition, camera framing, character poses, outfits, expressions, and background layout of the target panel. Do NOT add any text, speech bubbles, captions, borders, or sound effects.';

export function loadGeminiSettings(): GeminiRestyleSettings {
  const defaults: GeminiRestyleSettings = {
    apiKey: '',
    model: 'gemini-2.5-flash-image',
    prompt: DEFAULT_GEMINI_SCOTT_PILGRIM_PROMPT,
    aspectRatioMode: 'auto',
    delayMs: 1500,
  };
  try {
    const raw = localStorage.getItem(GEMINI_SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function saveGeminiSettings(settings: GeminiRestyleSettings): void {
  try {
    localStorage.setItem(GEMINI_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

const SUPPORTED_RATIOS: Array<{ label: string; ratio: number }> = [
  { label: '1:1', ratio: 1 },
  { label: '5:4', ratio: 5 / 4 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '3:4', ratio: 3 / 4 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '2:3', ratio: 2 / 3 },
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '21:9', ratio: 21 / 9 },
];

export function pickClosestAspectRatio(width: number, height: number): string {
  const target = width / Math.max(1, height);
  let best = SUPPORTED_RATIOS[0];
  let bestDiff = Infinity;
  for (const r of SUPPORTED_RATIOS) {
    const diff = Math.abs(Math.log(target / r.ratio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = r;
    }
  }
  return best.label;
}

export async function listGeminiImageModels(apiKey: string): Promise<string[]> {
  const key = apiKey.trim();
  if (!key) throw new Error('Enter your Gemini API key first');
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': key },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`API key check failed (HTTP ${res.status}): ${txt.slice(0, 180)}`);
  }
  const data: { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> } =
    await res.json();
  const found = (data.models || [])
    .map((m) => (m.name || '').replace(/^models\//, ''))
    .filter((id) => /image/i.test(id) && /gemini/i.test(id));
  const merged = Array.from(new Set([...found, ...DEFAULT_GEMINI_MODELS]));
  return merged;
}

/**
 * Loads an image URL or data URL and resizes it cleanly (max 1536px) to JPEG/PNG base64 for fast API upload.
 */
async function prepareImageBase64(
  srcUrl: string,
  maxSide = 1536
): Promise<{ base64: string; mimeType: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Failed to load image: ${srcUrl}`));
    el.src = srcUrl;
  });

  const natW = img.naturalWidth || 1024;
  const natH = img.naturalHeight || 1024;
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const w = Math.max(64, Math.round(natW * scale));
  const h = Math.max(64, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const comma = dataUrl.indexOf(',');
  return {
    base64: dataUrl.slice(comma + 1),
    mimeType: 'image/jpeg',
    width: natW,
    height: natH,
  };
}

export async function fileToCompactDataUrl(file: File, maxSide = 1024): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const prep = await prepareImageBase64(url, maxSide);
    return `data:${prep.mimeType};base64,${prep.base64}`;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error('Invalid reference image data URL');
  return { mimeType: match[1], base64: match[2] };
}

export interface GeminiRestyleResult {
  dataUrl: string;
  aspectRatioUsed: string;
  note?: string;
}

export async function runGeminiRestyle(
  sourceAssetUrl: string,
  settings: GeminiRestyleSettings,
  styleRefs: GeminiStyleRef[]
): Promise<GeminiRestyleResult> {
  const apiKey = settings.apiKey.trim();
  if (!apiKey) {
    throw new Error('Please paste your Gemini API key (from Google AI Studio).');
  }

  const target = await prepareImageBase64(sourceAssetUrl, 1536);
  const aspectRatio =
    settings.aspectRatioMode === 'auto'
      ? pickClosestAspectRatio(target.width, target.height)
      : settings.aspectRatioMode;

  const parts: Array<Record<string, unknown>> = [];

  if (styleRefs.length > 0) {
    parts.push({
      text: `STYLE REFERENCE IMAGE${styleRefs.length > 1 ? 'S' : ''}: Match the exact comic art style, line thickness, face/eye design, ink shading, and color palette of the following reference image${styleRefs.length > 1 ? 's' : ''}:`,
    });
    for (const ref of styleRefs) {
      const parsed = parseDataUrlParts(ref.dataUrl);
      parts.push({
        inlineData: {
          mimeType: parsed.mimeType,
          data: parsed.base64,
        },
      });
    }
    parts.push({
      text: 'TARGET PANEL IMAGE TO REDRAW (keep exact composition, characters, poses, camera angle, and background layout of THIS image, rendered strictly in the reference art style above):',
    });
  } else {
    parts.push({
      text: 'TARGET PANEL IMAGE TO REDRAW:',
    });
  }

  parts.push({
    inlineData: {
      mimeType: target.mimeType,
      data: target.base64,
    },
  });

  parts.push({
    text: settings.prompt.trim() || DEFAULT_GEMINI_SCOTT_PILGRIM_PROMPT,
  });

  const modelId = (settings.model || 'gemini-2.5-flash-image').trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelId
  )}:generateContent`;

  const body = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig: {
        aspectRatio,
      },
    },
  });

  // Up to 3 attempts with polite backoff on HTTP 429 rate limits
  let lastError = 'Gemini API request failed';
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body,
    });

    if (res.status === 429 && attempt < 2) {
      await new Promise((r) => setTimeout(r, (attempt + 1) * 4000));
      continue;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      lastError = `Gemini API error (HTTP ${res.status}): ${errText.slice(0, 260)}`;
      throw new Error(lastError);
    }

    const json: {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            inlineData?: { mimeType?: string; data?: string };
            inline_data?: { mime_type?: string; data?: string };
          }>;
        };
        finishReason?: string;
      }>;
    } = await res.json();

    const respParts = json.candidates?.[0]?.content?.parts || [];
    let imgDataUrl: string | null = null;
    const textNotes: string[] = [];

    for (const p of respParts) {
      const inline = p.inlineData || (p.inline_data ? { mimeType: p.inline_data.mime_type, data: p.inline_data.data } : null);
      if (inline?.data) {
        const mime = inline.mimeType || 'image/png';
        imgDataUrl = `data:${mime};base64,${inline.data}`;
      } else if (p.text) {
        textNotes.push(p.text);
      }
    }

    if (!imgDataUrl) {
      const reason = json.candidates?.[0]?.finishReason || 'NO_IMAGE';
      throw new Error(
        `Gemini did not return an image (${reason}). ${textNotes.join(' ').slice(0, 180)}`
      );
    }

    return {
      dataUrl: imgDataUrl,
      aspectRatioUsed: aspectRatio,
      note: textNotes.join(' ').trim() || undefined,
    };
  }

  throw new Error(lastError);
}
