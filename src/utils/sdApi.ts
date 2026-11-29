export interface SdRestyleSettings {
  apiUrl: string; // e.g. http://127.0.0.1:7860
  prompt: string;
  negativePrompt: string;
  selectedLora: string;
  loraWeight: number;
  denoisingStrength: number; // 0.3..0.85
  steps: number;
  cfgScale: number;
  samplerName: string;
  maxDimension: number; // 768 (SD1.5) or 1024 (SDXL) — safe for 8GB RTX 3070
  seed: number; // -1 = random, >= 0 = fixed seed
  useControlNet: boolean;
  controlNetModule: string; // e.g. lineart_standard / canny / softedge_hed
  controlNetModel: string;
  controlNetWeight: number;
}

export const SD_SETTINGS_STORAGE_KEY = 'manga-studio-sd-restyle-v1';

export const SCOTT_PILGRIM_PRESET: Omit<SdRestyleSettings, 'apiUrl' | 'selectedLora' | 'controlNetModel'> = {
  prompt:
    'scott pilgrim comic book art style, bryan lee omalley style, bold clean black ink outlines, expressive comic faces, flat vivid cel shading, subtle comic halftone texture, crisp graphic novel illustration, consistent line weight',
  negativePrompt:
    'photorealistic, 3d render, cgi, blurry, painterly, oil painting, watercolor, messy sketch, muddy colors, extra limbs, deformed face, watermark, text, speech bubble',
  loraWeight: 0.85,
  denoisingStrength: 0.52,
  steps: 24,
  cfgScale: 7,
  samplerName: 'DPM++ 2M',
  maxDimension: 1024,
  seed: -1,
  useControlNet: true,
  controlNetModule: 'lineart_standard (from white bg & black line)',
  controlNetWeight: 0.65,
};

export function loadSavedSdSettings(): SdRestyleSettings {
  const defaults: SdRestyleSettings = {
    apiUrl: 'http://127.0.0.1:7860',
    selectedLora: '',
    controlNetModel: '',
    ...SCOTT_PILGRIM_PRESET,
  };
  try {
    const raw = localStorage.getItem(SD_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function saveSdSettings(settings: SdRestyleSettings): void {
  try {
    localStorage.setItem(SD_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota
  }
}

export interface SdServerCapabilities {
  ok: boolean;
  models: string[];
  activeModel: string;
  loras: string[];
  samplers: string[];
  controlNetAvailable: boolean;
  controlNetModels: string[];
  controlNetModules: string[];
}

function cleanBase(url: string): string {
  return (url || 'http://127.0.0.1:7860').trim().replace(/\/+$/, '');
}

export async function probeSdServer(apiUrl: string): Promise<SdServerCapabilities> {
  const base = cleanBase(apiUrl);
  const [modelsRes, optsRes, lorasRes, samplersRes] = await Promise.all([
    fetch(`${base}/sdapi/v1/sd-models`),
    fetch(`${base}/sdapi/v1/options`),
    fetch(`${base}/sdapi/v1/loras`).catch(() => null),
    fetch(`${base}/sdapi/v1/samplers`).catch(() => null),
  ]);

  if (!modelsRes.ok) {
    throw new Error(`A1111/Forge returned HTTP ${modelsRes.status}`);
  }

  const modelsJson: Array<{ title?: string; model_name?: string }> = await modelsRes.json();
  const optsJson: { sd_model_checkpoint?: string } = optsRes.ok ? await optsRes.json() : {};
  const lorasJson: Array<{ name?: string; alias?: string }> =
    lorasRes && lorasRes.ok ? await lorasRes.json() : [];
  const samplersJson: Array<{ name?: string }> =
    samplersRes && samplersRes.ok ? await samplersRes.json() : [];

  // Optional ControlNet probe
  let controlNetAvailable = false;
  let controlNetModels: string[] = [];
  let controlNetModules: string[] = [];
  try {
    const [cnModelsRes, cnModsRes] = await Promise.all([
      fetch(`${base}/controlnet/model_list`),
      fetch(`${base}/controlnet/module_list`),
    ]);
    if (cnModelsRes.ok) {
      const m = await cnModelsRes.json();
      controlNetModels = Array.isArray(m.model_list) ? m.model_list : [];
      controlNetAvailable = controlNetModels.length > 0;
    }
    if (cnModsRes.ok) {
      const mod = await cnModsRes.json();
      controlNetModules = Array.isArray(mod.module_list) ? mod.module_list : [];
    }
  } catch {
    controlNetAvailable = false;
  }

  return {
    ok: true,
    models: modelsJson.map((m) => m.title || m.model_name || '').filter(Boolean),
    activeModel: optsJson.sd_model_checkpoint || '',
    loras: lorasJson.map((l) => l.name || l.alias || '').filter(Boolean),
    samplers: samplersJson.map((s) => s.name || '').filter(Boolean),
    controlNetAvailable,
    controlNetModels,
    controlNetModules,
  };
}

export async function switchSdCheckpoint(apiUrl: string, checkpointTitle: string): Promise<void> {
  const base = cleanBase(apiUrl);
  const res = await fetch(`${base}/sdapi/v1/options`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sd_model_checkpoint: checkpointTitle }),
  });
  if (!res.ok) throw new Error(`Failed to switch model (HTTP ${res.status})`);
}

/**
 * Fetches an image URL and renders it to an RGB PNG data URL sized safely for 8GB VRAM
 * (multiples of 64, preserving original aspect ratio).
 */
async function prepareInitImage(
  assetUrl: string,
  maxDimension: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Could not load source image: ${assetUrl}`));
    el.src = assetUrl;
  });

  const natW = img.naturalWidth || 800;
  const natH = img.naturalHeight || 800;
  const scale = Math.min(1, maxDimension / Math.max(natW, natH));
  // Round to nearest multiple of 64 (min 256)
  const targetW = Math.max(256, Math.round((natW * scale) / 64) * 64);
  const targetH = Math.max(256, Math.round((natH * scale) / 64) * 64);

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: targetW,
    height: targetH,
  };
}

export interface RestyleResult {
  dataUrl: string;
  usedSeed: number;
  width: number;
  height: number;
}

export async function runImg2ImgRestyle(
  assetUrl: string,
  settings: SdRestyleSettings,
  overrideSeed?: number
): Promise<RestyleResult> {
  const base = cleanBase(settings.apiUrl);
  const prepared = await prepareInitImage(assetUrl, settings.maxDimension);

  const loraTag =
    settings.selectedLora && !settings.prompt.includes(`<lora:${settings.selectedLora}:`)
      ? `<lora:${settings.selectedLora}:${settings.loraWeight.toFixed(2)}>, `
      : '';
  const fullPrompt = `${loraTag}${settings.prompt}`;

  const payload: Record<string, unknown> = {
    init_images: [prepared.dataUrl],
    prompt: fullPrompt,
    negative_prompt: settings.negativePrompt,
    denoising_strength: settings.denoisingStrength,
    steps: settings.steps,
    cfg_scale: settings.cfgScale,
    sampler_name: settings.samplerName || 'DPM++ 2M',
    width: prepared.width,
    height: prepared.height,
    seed: overrideSeed !== undefined ? overrideSeed : settings.seed,
    batch_size: 1,
    n_iter: 1,
  };

  if (settings.useControlNet && settings.controlNetModel) {
    payload.alwayson_scripts = {
      controlnet: {
        args: [
          {
            enabled: true,
            input_image: prepared.dataUrl,
            module: settings.controlNetModule || 'canny',
            model: settings.controlNetModel,
            weight: settings.controlNetWeight,
            resize_mode: 'Crop and Resize',
            control_mode: 'Balanced',
            pixel_perfect: true,
          },
        ],
      },
    };
  }

  const res = await fetch(`${base}/sdapi/v1/img2img`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`SD img2img failed (HTTP ${res.status}): ${txt.slice(0, 220)}`);
  }

  const json: { images?: string[]; info?: string } = await res.json();
  if (!json.images || json.images.length === 0) {
    throw new Error('SD returned no images');
  }

  let usedSeed = settings.seed;
  if (json.info) {
    try {
      const parsedInfo = JSON.parse(json.info);
      if (typeof parsedInfo.seed === 'number') usedSeed = parsedInfo.seed;
    } catch {
      // ignore
    }
  }

  const rawImg = json.images[0];
  const dataUrl = rawImg.startsWith('data:') ? rawImg : `data:image/png;base64,${rawImg}`;
  return {
    dataUrl,
    usedSeed,
    width: prepared.width,
    height: prepared.height,
  };
}

export async function dataUrlToPngFile(dataUrl: string, filename: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename, { type: 'image/png' });
}
