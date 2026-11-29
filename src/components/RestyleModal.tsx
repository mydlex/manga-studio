import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eye,
  EyeOff,
  ImagePlus,
  Layers,
  Loader2,
  Pin,
  Play,
  PlugZap,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { ImageItem, Panel, Project } from '../types';
import type { BBox } from '../utils/geometry';
import {
  VisibleCropInfo,
  computeVisibleCrop,
  renderVisibleCropDataUrl,
} from '../utils/panelCrop';
import {
  SCOTT_PILGRIM_PRESET,
  SdRestyleSettings,
  SdServerCapabilities,
  dataUrlToPngFile,
  loadSavedSdSettings,
  probeSdServer,
  runImg2ImgRestyle,
  saveSdSettings,
  switchSdCheckpoint,
} from '../utils/sdApi';
import {
  DEFAULT_GEMINI_MODELS,
  DEFAULT_GEMINI_SCOTT_PILGRIM_PROMPT,
  GeminiRestyleSettings,
  GeminiStyleRef,
  fileToCompactDataUrl,
  listGeminiImageModels,
  loadGeminiSettings,
  runGeminiRestyle,
  saveGeminiSettings,
} from '../utils/geminiApi';
import { NumberInput } from './NumberInput';

interface UniqueProjectImage {
  key: string;
  assetUrl: string;
  assetFilename: string;
  name: string;
  pageNumbers: number[];
  usageCount: number;
}

interface PanelImageEntry {
  key: string; // `${pageId}::${item.id}`
  pageId: string;
  pageNumber: number;
  item: ImageItem;
  panel: Panel | null;
  cropInfo: VisibleCropInfo;
}

interface BatchEntryState {
  selected: boolean;
  status: 'idle' | 'running' | 'done' | 'error';
  resultDataUrl?: string;
  metaLabel?: string;
  error?: string;
}

export interface SpecificItemReplacement {
  pageId: string;
  itemId: string;
  file: File;
  fitRect?: BBox;
}

interface RestyleModalProps {
  project: Project;
  initialItem: ImageItem | null;
  onClose: () => void;
  onReplaceSingleItem: (itemId: string, file: File, fitRect?: BBox) => Promise<void>;
  onReplaceSpecificItems: (replacements: SpecificItemReplacement[]) => Promise<void>;
  onReplaceAssetEverywhere: (replacements: Array<{ oldAssetUrl: string; file: File }>) => Promise<void>;
}

const previewThumbCache = new Map<string, string>();

const CropPreviewImg: React.FC<{
  item: ImageItem;
  panel: Panel | null;
  cropToPanel: boolean;
  maxSide: number;
  className?: string;
  alt: string;
}> = ({ item, panel, cropToPanel, maxSide, className, alt }) => {
  const cropInfo = useMemo(() => computeVisibleCrop(item, panel), [item, panel]);
  const shouldCrop = cropToPanel && cropInfo.isCropped;
  const cacheKey = `${item.assetUrl}|${item.x}|${item.y}|${item.width}|${item.height}|${item.rotation}|${item.flipX}|${item.flipY}|${panel?.id || ''}|${Math.round(cropInfo.visibleRect.minX)}_${Math.round(cropInfo.visibleRect.minY)}_${Math.round(cropInfo.visibleRect.width)}_${Math.round(cropInfo.visibleRect.height)}|${maxSide}`;

  const [src, setSrc] = useState<string>(() => {
    if (!shouldCrop) return item.assetUrl;
    return previewThumbCache.get(cacheKey) || item.assetUrl;
  });

  useEffect(() => {
    if (!shouldCrop) {
      setSrc(item.assetUrl);
      return;
    }
    const cached = previewThumbCache.get(cacheKey);
    if (cached) {
      setSrc(cached);
      return;
    }
    let cancelled = false;
    renderVisibleCropDataUrl(item, panel, maxSide, 0.88)
      .then((res) => {
        if (cancelled) return;
        previewThumbCache.set(cacheKey, res.dataUrl);
        setSrc(res.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setSrc(item.assetUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldCrop, cacheKey, item, panel, maxSide]);

  return <img src={src} alt={alt} className={className} />;
};

export const RestyleModal: React.FC<RestyleModalProps> = ({
  project,
  initialItem,
  onClose,
  onReplaceSingleItem,
  onReplaceSpecificItems,
  onReplaceAssetEverywhere,
}) => {
  const [provider, setProvider] = useState<'gemini' | 'sd'>('gemini');
  const [mode, setMode] = useState<'single' | 'batch'>(initialItem ? 'single' : 'batch');
  const [cropToPanel, setCropToPanel] = useState<boolean>(true);

  // === Gemini API state ===
  const [geminiSettings, setGeminiSettings] = useState<GeminiRestyleSettings>(() =>
    loadGeminiSettings()
  );
  const [showApiKey, setShowApiKey] = useState(false);
  const [geminiModels, setGeminiModels] = useState<string[]>(DEFAULT_GEMINI_MODELS);
  const [geminiConnected, setGeminiConnected] = useState(false);
  const [styleRefs, setStyleRefs] = useState<GeminiStyleRef[]>([]);
  const refInputRef = useRef<HTMLInputElement>(null);

  // === Local SD (A1111/Forge) state ===
  const [sdSettings, setSdSettings] = useState<SdRestyleSettings>(() => loadSavedSdSettings());
  const [sdCaps, setSdCaps] = useState<SdServerCapabilities | null>(null);
  const [switchingModel, setSwitchingModel] = useState(false);

  // Shared connection/busy state
  const [connecting, setConnecting] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);

  // Single-image state
  const [singleBusy, setSingleBusy] = useState(false);
  const [singleResult, setSingleResult] = useState<{
    dataUrl: string;
    metaLabel: string;
    seed?: number;
    wasCropped: boolean;
  } | null>(null);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  // Locate the panel for initialItem (for Single Image mode)
  const initialPanel = useMemo<Panel | null>(() => {
    if (!initialItem || !initialItem.panelId) return null;
    for (const pg of project.pages) {
      if (pg.items.some((it) => it.id === initialItem.id)) {
        return pg.panels.find((p) => p.id === initialItem.panelId) || null;
      }
    }
    return null;
  }, [project, initialItem]);

  const initialCropInfo = useMemo<VisibleCropInfo | null>(
    () => (initialItem ? computeVisibleCrop(initialItem, initialPanel) : null),
    [initialItem, initialPanel]
  );

  // Every placed ImageItem across all pages (used when cropToPanel is ON)
  const panelEntries = useMemo<PanelImageEntry[]>(() => {
    const list: PanelImageEntry[] = [];
    project.pages.forEach((pg, idx) => {
      const pageNumber = project.settings.startPageNumber + idx;
      const panelMap = new Map(pg.panels.map((p) => [p.id, p]));
      for (const it of pg.items) {
        if (it.type !== 'image' || !it.assetUrl) continue;
        const panel = it.panelId ? panelMap.get(it.panelId) || null : null;
        const cropInfo = computeVisibleCrop(it, panel);
        list.push({
          key: `${pg.id}::${it.id}`,
          pageId: pg.id,
          pageNumber,
          item: it,
          panel,
          cropInfo,
        });
      }
    });
    return list;
  }, [project]);

  // Unique source asset files across all pages (used when cropToPanel is OFF)
  const uniqueImages = useMemo<UniqueProjectImage[]>(() => {
    const map = new Map<string, UniqueProjectImage>();
    project.pages.forEach((pg, idx) => {
      const pageNum = project.settings.startPageNumber + idx;
      for (const it of pg.items) {
        if (it.type !== 'image' || !it.assetUrl) continue;
        const existing = map.get(it.assetUrl);
        if (existing) {
          if (!existing.pageNumbers.includes(pageNum)) existing.pageNumbers.push(pageNum);
          existing.usageCount += 1;
        } else {
          map.set(it.assetUrl, {
            key: `full::${it.assetUrl}`,
            assetUrl: it.assetUrl,
            assetFilename: it.assetFilename,
            name: it.name,
            pageNumbers: [pageNum],
            usageCount: 1,
          });
        }
      }
    });
    return Array.from(map.values());
  }, [project]);

  const [batchStates, setBatchStates] = useState<Record<string, BatchEntryState>>({});
  const [batchRunning, setBatchRunning] = useState(false);
  const stopBatchRef = useRef(false);

  const getBatchState = (key: string): BatchEntryState =>
    batchStates[key] || { selected: true, status: 'idle' };

  const croppedCountInProject = useMemo(
    () => panelEntries.filter((e) => e.cropInfo.isCropped).length,
    [panelEntries]
  );

  const updateGemini = (patch: Partial<GeminiRestyleSettings>) => {
    setGeminiSettings((prev) => {
      const next = { ...prev, ...patch };
      saveGeminiSettings(next);
      return next;
    });
  };

  const updateSd = (patch: Partial<SdRestyleSettings>) => {
    setSdSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSdSettings(next);
      return next;
    });
  };

  const handleCheckGemini = async () => {
    setConnecting(true);
    setConnError(null);
    try {
      const models = await listGeminiImageModels(geminiSettings.apiKey);
      setGeminiModels(models);
      setGeminiConnected(true);
      if (models.length > 0 && !models.includes(geminiSettings.model)) {
        updateGemini({ model: models[0] });
      }
    } catch (err) {
      setGeminiConnected(false);
      setConnError(err instanceof Error ? err.message : 'Gemini API check failed');
    } finally {
      setConnecting(false);
    }
  };

  const handleAddStyleRefFiles = async (files: File[]) => {
    const remaining = Math.max(0, 3 - styleRefs.length);
    const chosen = files.slice(0, remaining);
    const added: GeminiStyleRef[] = [];
    for (const f of chosen) {
      try {
        const dataUrl = await fileToCompactDataUrl(f, 1024);
        added.push({
          id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: f.name.replace(/\.[^.]+$/, ''),
          dataUrl,
        });
      } catch {
        // skip unreadable file
      }
    }
    if (added.length > 0) setStyleRefs((prev) => [...prev, ...added].slice(0, 3));
  };

  const pinDataUrlAsStyleRef = (dataUrl: string, label: string) => {
    setStyleRefs((prev) => {
      const next = [...prev, { id: `ref-${Date.now()}`, name: label, dataUrl }];
      return next.slice(-3);
    });
  };

  const handleConnectSd = async () => {
    setConnecting(true);
    setConnError(null);
    try {
      const info = await probeSdServer(sdSettings.apiUrl);
      setSdCaps(info);
      if (info.controlNetAvailable && !sdSettings.controlNetModel) {
        const preferred =
          info.controlNetModels.find((m) => /lineart|canny|softedge/i.test(m)) ||
          info.controlNetModels[0];
        if (preferred) updateSd({ controlNetModel: preferred });
      }
      if (
        info.controlNetModules.length > 0 &&
        !info.controlNetModules.includes(sdSettings.controlNetModule)
      ) {
        const preferredMod =
          info.controlNetModules.find((m) => /lineart|canny/i.test(m)) || info.controlNetModules[0];
        if (preferredMod) updateSd({ controlNetModule: preferredMod });
      }
      if (!sdSettings.selectedLora && info.loras.length > 0) {
        const sp = info.loras.find((l) => /scott|pilgrim|omalley/i.test(l));
        if (sp) updateSd({ selectedLora: sp });
      }
    } catch (err) {
      setSdCaps(null);
      setConnError(
        err instanceof Error
          ? `${err.message}. Launch Forge/A1111 with: --api --cors-allow-origins=*`
          : 'Could not connect to local SD API'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSwitchSdModel = async (title: string) => {
    setSwitchingModel(true);
    setConnError(null);
    try {
      await switchSdCheckpoint(sdSettings.apiUrl, title);
      setSdCaps((prev) => (prev ? { ...prev, activeModel: title } : prev));
    } catch (err) {
      setConnError(err instanceof Error ? err.message : 'Model switch failed');
    } finally {
      setSwitchingModel(false);
    }
  };

  const runRestyleOnce = async (
    sourceUrlOrDataUrl: string,
    forceRandomSeed = false
  ): Promise<{ dataUrl: string; metaLabel: string; seed?: number }> => {
    if (provider === 'gemini') {
      const res = await runGeminiRestyle(sourceUrlOrDataUrl, geminiSettings, styleRefs);
      return {
        dataUrl: res.dataUrl,
        metaLabel: `${geminiSettings.model} • ${res.aspectRatioUsed}`,
      };
    }
    const res = await runImg2ImgRestyle(
      sourceUrlOrDataUrl,
      sdSettings,
      forceRandomSeed ? -1 : sdSettings.seed
    );
    return {
      dataUrl: res.dataUrl,
      metaLabel: `Seed ${res.usedSeed}`,
      seed: res.usedSeed,
    };
  };

  const handleGenerateSingle = async (forceRandomSeed = false) => {
    if (!initialItem || singleBusy) return;
    setSingleBusy(true);
    setSingleError(null);
    try {
      const useCrop = Boolean(cropToPanel && initialCropInfo?.isCropped);
      const sourceUrl = useCrop
        ? (await renderVisibleCropDataUrl(initialItem, initialPanel, 1536, 0.93)).dataUrl
        : initialItem.assetUrl;
      const res = await runRestyleOnce(sourceUrl, forceRandomSeed);
      setSingleResult({
        ...res,
        metaLabel: useCrop ? `${res.metaLabel} • Panel Crop` : res.metaLabel,
        wasCropped: useCrop,
      });
    } catch (err) {
      setSingleError(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setSingleBusy(false);
    }
  };

  const handleApplySingle = async (everywhere: boolean) => {
    if (!initialItem || !singleResult || applying) return;
    setApplying(true);
    try {
      const file = await dataUrlToPngFile(singleResult.dataUrl, `${initialItem.name}_restyle.png`);
      if (everywhere && !singleResult.wasCropped) {
        await onReplaceAssetEverywhere([{ oldAssetUrl: initialItem.assetUrl, file }]);
      } else {
        const fitRect =
          singleResult.wasCropped && initialCropInfo?.isCropped
            ? initialCropInfo.visibleRect
            : undefined;
        await onReplaceSingleItem(initialItem.id, file, fitRect);
      }
      onClose();
    } catch (err) {
      setSingleError(err instanceof Error ? err.message : 'Failed to upload restyled image');
    } finally {
      setApplying(false);
    }
  };

  const runBatchEntry = async (
    key: string,
    getSourceUrl: () => Promise<string>,
    cropTag: string | null,
    forceRandom = false
  ) => {
    setBatchStates((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] || { selected: true }),
        status: 'running',
        error: undefined,
      },
    }));
    try {
      const sourceUrl = await getSourceUrl();
      const res = await runRestyleOnce(sourceUrl, forceRandom);
      setBatchStates((prev) => ({
        ...prev,
        [key]: {
          ...(prev[key] || { selected: true }),
          status: 'done',
          resultDataUrl: res.dataUrl,
          metaLabel: cropTag ? `${res.metaLabel} • ${cropTag}` : res.metaLabel,
        },
      }));
    } catch (err) {
      setBatchStates((prev) => ({
        ...prev,
        [key]: {
          ...(prev[key] || { selected: true }),
          status: 'error',
          error: err instanceof Error ? err.message : 'Failed',
        },
      }));
    }
  };

  const activeKeys = cropToPanel
    ? panelEntries.map((e) => e.key)
    : uniqueImages.map((u) => u.key);

  const handleStartBatch = async () => {
    if (batchRunning) return;
    stopBatchRef.current = false;
    setBatchRunning(true);
    try {
      let processed = 0;
      if (cropToPanel) {
        for (const entry of panelEntries) {
          if (stopBatchRef.current) break;
          if (!getBatchState(entry.key).selected) continue;
          if (processed > 0 && provider === 'gemini' && geminiSettings.delayMs > 0) {
            await new Promise((r) => setTimeout(r, geminiSettings.delayMs));
            if (stopBatchRef.current) break;
          }
          await runBatchEntry(
            entry.key,
            async () =>
              entry.cropInfo.isCropped
                ? (await renderVisibleCropDataUrl(entry.item, entry.panel, 1536, 0.93)).dataUrl
                : entry.item.assetUrl,
            entry.cropInfo.isCropped ? `Cropped ${entry.cropInfo.visiblePercent}%` : null,
            false
          );
          processed++;
        }
      } else {
        for (const u of uniqueImages) {
          if (stopBatchRef.current) break;
          if (!getBatchState(u.key).selected) continue;
          if (processed > 0 && provider === 'gemini' && geminiSettings.delayMs > 0) {
            await new Promise((r) => setTimeout(r, geminiSettings.delayMs));
            if (stopBatchRef.current) break;
          }
          await runBatchEntry(u.key, async () => u.assetUrl, null, false);
          processed++;
        }
      }
    } finally {
      setBatchRunning(false);
    }
  };

  const approvedPanelEntries = panelEntries.filter((e) => {
    const st = getBatchState(e.key);
    return st.selected && Boolean(st.resultDataUrl);
  });

  const approvedFullEntries = uniqueImages.filter((u) => {
    const st = getBatchState(u.key);
    return st.selected && Boolean(st.resultDataUrl);
  });

  const approvedCount = cropToPanel ? approvedPanelEntries.length : approvedFullEntries.length;

  const handleApplyAllBatch = async () => {
    if (approvedCount === 0 || applying) return;
    setApplying(true);
    try {
      if (cropToPanel) {
        const replacements: SpecificItemReplacement[] = [];
        for (const entry of approvedPanelEntries) {
          const dataUrl = batchStates[entry.key].resultDataUrl!;
          const file = await dataUrlToPngFile(
            dataUrl,
            `${entry.item.name}_p${entry.pageNumber}_restyle.png`
          );
          replacements.push({
            pageId: entry.pageId,
            itemId: entry.item.id,
            file,
            fitRect: entry.cropInfo.isCropped ? entry.cropInfo.visibleRect : undefined,
          });
        }
        await onReplaceSpecificItems(replacements);
      } else {
        const replacements: Array<{ oldAssetUrl: string; file: File }> = [];
        for (const u of approvedFullEntries) {
          const dataUrl = batchStates[u.key].resultDataUrl!;
          const file = await dataUrlToPngFile(dataUrl, `${u.name}_restyle.png`);
          replacements.push({ oldAssetUrl: u.assetUrl, file });
        }
        await onReplaceAssetEverywhere(replacements);
      }
      onClose();
    } catch (err) {
      setConnError(err instanceof Error ? err.message : 'Failed to apply batch images');
    } finally {
      setApplying(false);
    }
  };

  const doneCount = activeKeys.filter((k) => getBatchState(k).status === 'done').length;
  const selectedCount = activeKeys.filter((k) => getBatchState(k).selected).length;

  return (
    <div
      className="modal-backdrop"
      onClick={batchRunning || singleBusy || applying ? undefined : onClose}
    >
      <div className="modal-card modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="inline-row">
            <Sparkles size={17} />
            <h3>AI Art-Style Restyler</h3>
            <div className="segmented-tabs" style={{ marginLeft: 8 }}>
              <button
                className={provider === 'gemini' ? 'active' : ''}
                disabled={batchRunning || singleBusy}
                onClick={() => {
                  setProvider('gemini');
                  setConnError(null);
                }}
              >
                Gemini API
              </button>
              <button
                className={provider === 'sd' ? 'active' : ''}
                disabled={batchRunning || singleBusy}
                onClick={() => {
                  setProvider('sd');
                  setConnError(null);
                }}
              >
                Local SD (Forge)
              </button>
            </div>
          </div>

          <div className="inline-row">
            {initialItem && (
              <div className="segmented-tabs">
                <button
                  className={mode === 'single' ? 'active' : ''}
                  disabled={batchRunning}
                  onClick={() => setMode('single')}
                >
                  This Image
                </button>
                <button
                  className={mode === 'batch' ? 'active' : ''}
                  disabled={singleBusy}
                  onClick={() => setMode('batch')}
                >
                  Batch All ({cropToPanel ? panelEntries.length : uniqueImages.length})
                </button>
              </div>
            )}
            <button
              className="icon-btn"
              disabled={batchRunning || singleBusy || applying}
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="restyle-body">
          {/* LEFT COLUMN: Provider Settings */}
          <div className="restyle-settings-col">
            {/* Shared Panel-Crop Toggle */}
            <div className="section-block highlight-box">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={cropToPanel}
                  disabled={batchRunning || singleBusy}
                  onChange={(e) => {
                    setCropToPanel(e.target.checked);
                    setSingleResult(null);
                  }}
                />
                <span className="inline-row" style={{ gap: 5 }}>
                  <Crop size={13} />
                  <b>Crop to visible panel area</b>
                </span>
              </label>
              <p className="helper-text" style={{ marginTop: 4, marginBottom: 0 }}>
                {cropToPanel
                  ? `Sends only the zoomed/visible crop inside each panel (${croppedCountInProject} cropped panel${croppedCountInProject === 1 ? '' : 's'} detected) for sharper close-ups & exact framing.`
                  : 'Sends full uncropped source files and preserves existing transform/zoom.'}
              </p>
            </div>

            {provider === 'gemini' ? (
              <>
                <div className="section-block highlight-box">
                  <div className="field-label-row">
                    <span>Gemini API Key (AI Studio)</span>
                    {geminiConnected && <span className="badge-ok">Verified</span>}
                  </div>
                  <div className="inline-row">
                    <div className="lock-input-wrap" style={{ flex: 1 }}>
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        className="input-full"
                        placeholder="AIza..."
                        value={geminiSettings.apiKey}
                        onChange={(e) => updateGemini({ apiKey: e.target.value })}
                      />
                      <button
                        type="button"
                        className="icon-btn lock-eye-btn"
                        onClick={() => setShowApiKey((v) => !v)}
                      >
                        {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <button
                      className="btn-primary"
                      disabled={connecting || !geminiSettings.apiKey.trim()}
                      onClick={handleCheckGemini}
                      title="Verify key and load available Gemini image models"
                    >
                      <PlugZap size={14} /> {connecting ? '...' : 'Verify'}
                    </button>
                  </div>
                  <p className="helper-text">
                    Saved only in your browser&apos;s <code>localStorage</code> (never uploaded to server). Flash image models cost roughly ~$0.04/image.
                  </p>
                  {connError && <div className="error-banner">{connError}</div>}
                </div>

                <div className="section-block">
                  <div className="field-label">Gemini Image Model</div>
                  <select
                    className="input-full"
                    value={geminiSettings.model}
                    onChange={(e) => updateGemini({ model: e.target.value })}
                  >
                    {Array.from(new Set([geminiSettings.model, ...geminiModels])).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Pinned Style Reference Images */}
                <div className="section-block highlight-box">
                  <div className="field-label-row">
                    <span>Style References ({styleRefs.length}/3)</span>
                    <input
                      ref={refInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length > 0) handleAddStyleRefFiles(files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      className="btn-xs"
                      disabled={styleRefs.length >= 3}
                      onClick={() => refInputRef.current?.click()}
                    >
                      <ImagePlus size={12} /> + Add Ref
                    </button>
                  </div>
                  <p className="helper-text" style={{ marginTop: 0, marginBottom: 8 }}>
                    Upload 1–2 Scott Pilgrim style examples—or click <b>Pin as Style Ref</b> on your first great output—so all 26 pages share identical ink weight &amp; colors!
                  </p>
                  {styleRefs.length > 0 && (
                    <div className="ref-thumb-row">
                      {styleRefs.map((ref) => (
                        <div key={ref.id} className="ref-thumb-card">
                          <img src={ref.dataUrl} alt={ref.name} />
                          <button
                            className="ref-remove-btn"
                            title="Remove reference"
                            onClick={() =>
                              setStyleRefs((prev) => prev.filter((r) => r.id !== ref.id))
                            }
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="section-block">
                  <div className="field-label-row">
                    <span>Restyle Instruction</span>
                    <button
                      className="btn-xs"
                      onClick={() => updateGemini({ prompt: DEFAULT_GEMINI_SCOTT_PILGRIM_PROMPT })}
                    >
                      Scott Pilgrim Preset
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    className="textarea-full"
                    value={geminiSettings.prompt}
                    onChange={(e) => updateGemini({ prompt: e.target.value })}
                  />
                </div>

                <div className="section-block">
                  <div className="grid-2">
                    <label className="num-field">
                      <span>Aspect</span>
                      <select
                        value={geminiSettings.aspectRatioMode}
                        onChange={(e) =>
                          updateGemini({
                            aspectRatioMode: e.target
                              .value as GeminiRestyleSettings['aspectRatioMode'],
                          })
                        }
                      >
                        <option value="auto">Auto (Match Panel)</option>
                        <option value="1:1">1:1</option>
                        <option value="4:3">4:3</option>
                        <option value="3:4">3:4</option>
                        <option value="3:2">3:2</option>
                        <option value="2:3">2:3</option>
                        <option value="16:9">16:9</option>
                        <option value="9:16">9:16</option>
                        <option value="5:4">5:4</option>
                        <option value="4:5">4:5</option>
                      </select>
                    </label>
                    <label className="num-field">
                      <span>Delay ms</span>
                      <NumberInput
                        min={0}
                        max={15000}
                        step={250}
                        value={geminiSettings.delayMs}
                        onChange={(val) => updateGemini({ delayMs: val })}
                      />
                    </label>
                  </div>
                </div>
              </>
            ) : (
              /* === LOCAL SD (A1111 / FORGE) SETTINGS === */
              <>
                <div className="section-block highlight-box">
                  <div className="field-label-row">
                    <span>Local A1111 / Forge API</span>
                    {sdCaps?.ok && <span className="badge-ok">Connected</span>}
                  </div>
                  <div className="inline-row">
                    <input
                      type="text"
                      className="input-full"
                      value={sdSettings.apiUrl}
                      onChange={(e) => updateSd({ apiUrl: e.target.value })}
                      placeholder="http://127.0.0.1:7860"
                    />
                    <button
                      className="btn-primary"
                      disabled={connecting}
                      onClick={handleConnectSd}
                    >
                      <PlugZap size={14} /> {connecting ? '...' : 'Connect'}
                    </button>
                  </div>
                  <p className="helper-text">
                    Launch Forge/A1111 with <code>--api --cors-allow-origins=*</code>.
                  </p>
                  {connError && <div className="error-banner">{connError}</div>}
                </div>

                {sdCaps && (
                  <div className="section-block">
                    <div className="field-label">
                      Checkpoint Model {switchingModel ? '(Switching...)' : ''}
                    </div>
                    <select
                      className="input-full"
                      disabled={switchingModel}
                      value={sdCaps.activeModel}
                      onChange={(e) => handleSwitchSdModel(e.target.value)}
                    >
                      {sdCaps.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="section-block">
                  <div className="field-label-row">
                    <span>Style LoRA</span>
                    <button className="btn-xs" onClick={() => updateSd(SCOTT_PILGRIM_PRESET)}>
                      Reset Preset
                    </button>
                  </div>
                  {sdCaps && sdCaps.loras.length > 0 ? (
                    <select
                      className="input-full"
                      value={sdSettings.selectedLora}
                      onChange={(e) => updateSd({ selectedLora: e.target.value })}
                    >
                      <option value="">— No LoRA —</option>
                      {sdCaps.loras.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="input-full"
                      placeholder="LoRA filename (or click Connect)"
                      value={sdSettings.selectedLora}
                      onChange={(e) => updateSd({ selectedLora: e.target.value })}
                    />
                  )}
                  {sdSettings.selectedLora && (
                    <div className="slider-row">
                      <span>Weight</span>
                      <input
                        type="range"
                        min={0.1}
                        max={1.4}
                        step={0.05}
                        value={sdSettings.loraWeight}
                        onChange={(e) => updateSd({ loraWeight: Number(e.target.value) })}
                      />
                      <span className="val">{sdSettings.loraWeight.toFixed(2)}</span>
                    </div>
                  )}
                </div>

                <div className="section-block">
                  <div className="field-label">Prompt</div>
                  <textarea
                    rows={3}
                    className="textarea-full"
                    value={sdSettings.prompt}
                    onChange={(e) => updateSd({ prompt: e.target.value })}
                  />
                  <div className="field-label" style={{ marginTop: 6 }}>
                    Negative Prompt
                  </div>
                  <textarea
                    rows={2}
                    className="textarea-full"
                    value={sdSettings.negativePrompt}
                    onChange={(e) => updateSd({ negativePrompt: e.target.value })}
                  />
                </div>

                <div className="section-block">
                  <div className="slider-row">
                    <span>Denoise</span>
                    <input
                      type="range"
                      min={0.2}
                      max={0.85}
                      step={0.02}
                      value={sdSettings.denoisingStrength}
                      onChange={(e) => updateSd({ denoisingStrength: Number(e.target.value) })}
                    />
                    <span className="val">{sdSettings.denoisingStrength.toFixed(2)}</span>
                  </div>
                  <div className="grid-2" style={{ marginTop: 8 }}>
                    <label className="num-field">
                      <span>Steps</span>
                      <NumberInput
                        min={8}
                        max={60}
                        value={sdSettings.steps}
                        onChange={(val) => updateSd({ steps: val })}
                      />
                    </label>
                    <label className="num-field">
                      <span>CFG</span>
                      <NumberInput
                        min={1}
                        max={16}
                        step={0.5}
                        value={sdSettings.cfgScale}
                        onChange={(val) => updateSd({ cfgScale: val })}
                      />
                    </label>
                    <label className="num-field">
                      <span>Max Px</span>
                      <select
                        value={sdSettings.maxDimension}
                        onChange={(e) => updateSd({ maxDimension: Number(e.target.value) })}
                      >
                        <option value={768}>768 (SD1.5)</option>
                        <option value={1024}>1024 (SDXL 8GB)</option>
                        <option value={1280}>1280 (High)</option>
                      </select>
                    </label>
                    <label className="num-field">
                      <span>Seed</span>
                      <NumberInput
                        min={-1}
                        max={2147483647}
                        value={sdSettings.seed}
                        onChange={(val) => updateSd({ seed: val })}
                      />
                    </label>
                  </div>
                </div>

                <div className="section-block highlight-box">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={sdSettings.useControlNet}
                      onChange={(e) => updateSd({ useControlNet: e.target.checked })}
                    />
                    <span>
                      <b>ControlNet Pose/Line Lock</b>
                    </span>
                  </label>
                  {sdSettings.useControlNet && (
                    <div style={{ marginTop: 8 }}>
                      <div className="field-label">ControlNet Model</div>
                      {sdCaps && sdCaps.controlNetModels.length > 0 ? (
                        <select
                          className="input-full"
                          value={sdSettings.controlNetModel}
                          onChange={(e) => updateSd({ controlNetModel: e.target.value })}
                        >
                          <option value="">— Select ControlNet —</option>
                          {sdCaps.controlNetModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          className="input-full"
                          placeholder="Click Connect to list ControlNets"
                          value={sdSettings.controlNetModel}
                          onChange={(e) => updateSd({ controlNetModel: e.target.value })}
                        />
                      )}
                      <div className="slider-row">
                        <span>CN Wt</span>
                        <input
                          type="range"
                          min={0.1}
                          max={1.2}
                          step={0.05}
                          value={sdSettings.controlNetWeight}
                          onChange={(e) => updateSd({ controlNetWeight: Number(e.target.value) })}
                        />
                        <span className="val">{sdSettings.controlNetWeight.toFixed(2)}</span>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* RIGHT COLUMN: Single Preview OR Batch 26-Page Queue */}
          <div className="restyle-preview-col">
            {mode === 'single' && initialItem && (
              <>
                <div className="restyle-compare-grid">
                  <div className="compare-card">
                    <div className="compare-label">
                      <span>Original ({initialItem.name})</span>
                      {cropToPanel && initialCropInfo?.isCropped ? (
                        <span className="badge-ok" style={{ marginLeft: 8 }}>
                          Panel Crop • {initialCropInfo.visiblePercent}% visible
                        </span>
                      ) : (
                        <span className="badge" style={{ marginLeft: 8 }}>
                          Full Image
                        </span>
                      )}
                    </div>
                    <div className="compare-img-box">
                      <CropPreviewImg
                        item={initialItem}
                        panel={initialPanel}
                        cropToPanel={cropToPanel}
                        maxSide={768}
                        alt="Original"
                      />
                    </div>
                  </div>
                  <div className="compare-card">
                    <div className="compare-label">
                      Restyled Preview {singleResult ? `(${singleResult.metaLabel})` : ''}
                    </div>
                    <div className="compare-img-box">
                      {singleBusy ? (
                        <div className="compare-placeholder">
                          <Loader2 size={28} className="spin" />
                          <span>
                            {provider === 'gemini'
                              ? `Generating with ${geminiSettings.model}...`
                              : 'Generating on local GPU...'}
                          </span>
                        </div>
                      ) : singleResult ? (
                        <img src={singleResult.dataUrl} alt="Restyled" />
                      ) : (
                        <div className="compare-placeholder">
                          <Sparkles size={24} />
                          <span>
                            Click Generate Preview to test your Scott Pilgrim style before batching all pages
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {singleError && <div className="error-banner">{singleError}</div>}

                <div className="restyle-actions-bar">
                  <button
                    className="btn-primary"
                    disabled={singleBusy || applying}
                    onClick={() => handleGenerateSingle(false)}
                  >
                    <Sparkles size={15} /> {singleBusy ? 'Generating...' : 'Generate Preview'}
                  </button>
                  {singleResult && (
                    <>
                      <button
                        className="btn-secondary"
                        disabled={singleBusy || applying}
                        onClick={() => handleGenerateSingle(true)}
                      >
                        <RefreshCw size={14} /> Retry
                      </button>
                      {provider === 'gemini' && (
                        <button
                          className="btn-xs"
                          title="Pin this generated result as a Style Reference for all remaining pages!"
                          onClick={() =>
                            pinDataUrlAsStyleRef(singleResult.dataUrl, `${initialItem.name} ref`)
                          }
                        >
                          <Pin size={12} /> Pin as Style Ref
                        </button>
                      )}
                      {provider === 'sd' && singleResult.seed !== undefined && (
                        <button
                          className="btn-xs"
                          onClick={() => updateSd({ seed: singleResult.seed! })}
                        >
                          Lock Seed #{singleResult.seed}
                        </button>
                      )}
                      <div style={{ flex: 1 }} />
                      <button
                        className={singleResult.wasCropped ? 'btn-accent' : 'btn-secondary'}
                        disabled={applying}
                        onClick={() => handleApplySingle(false)}
                      >
                        <Check size={14} /> Replace This Panel
                      </button>
                      {!singleResult.wasCropped && (
                        <button
                          className="btn-accent"
                          disabled={applying}
                          onClick={() => handleApplySingle(true)}
                        >
                          <Layers size={14} /> Replace Everywhere
                        </button>
                      )}
                    </>
                  )}
                </div>
              </>
            )}

            {mode === 'batch' && (
              <>
                <div className="batch-toolbar">
                  <div className="inline-row">
                    <strong>
                      {cropToPanel
                        ? `${panelEntries.length} Panel Images Across ${project.pages.length} Pages`
                        : `${uniqueImages.length} Unique Source Files Across ${project.pages.length} Pages`}
                    </strong>
                    <span className="badge">
                      {doneCount} / {selectedCount} done
                    </span>
                  </div>
                  <div className="inline-row">
                    <button
                      className="btn-xs"
                      disabled={batchRunning}
                      onClick={() => {
                        const allOn = selectedCount === activeKeys.length;
                        setBatchStates((prev) => {
                          const next = { ...prev };
                          for (const k of activeKeys) {
                            next[k] = {
                              ...(next[k] || { status: 'idle' }),
                              selected: !allOn,
                            };
                          }
                          return next;
                        });
                      }}
                    >
                      {selectedCount === activeKeys.length ? 'Unselect All' : 'Select All'}
                    </button>
                    {!batchRunning ? (
                      <button
                        className="btn-primary"
                        disabled={selectedCount === 0 || applying}
                        onClick={handleStartBatch}
                      >
                        <Play size={14} /> Restyle Selected ({selectedCount})
                      </button>
                    ) : (
                      <button
                        className="btn-danger"
                        onClick={() => {
                          stopBatchRef.current = true;
                        }}
                      >
                        <Square size={14} /> Stop After Current
                      </button>
                    )}
                    <button
                      className="btn-accent"
                      disabled={approvedCount === 0 || batchRunning || applying}
                      onClick={handleApplyAllBatch}
                    >
                      <Check size={14} />{' '}
                      {applying ? 'Uploading...' : `Apply ${approvedCount} to Project`}
                    </button>
                  </div>
                </div>

                {activeKeys.length === 0 ? (
                  <div className="compare-placeholder" style={{ flex: 1 }}>
                    <span>No images found in this project yet.</span>
                  </div>
                ) : cropToPanel ? (
                  <div className="batch-list">
                    {panelEntries.map((entry) => {
                      const st = getBatchState(entry.key);
                      return (
                        <div key={entry.key} className="batch-row">
                          <input
                            type="checkbox"
                            checked={st.selected}
                            disabled={batchRunning}
                            onChange={(e) =>
                              setBatchStates((prev) => ({
                                ...prev,
                                [entry.key]: { ...st, selected: e.target.checked },
                              }))
                            }
                          />
                          <CropPreviewImg
                            item={entry.item}
                            panel={entry.panel}
                            cropToPanel={true}
                            maxSide={180}
                            className="batch-thumb"
                            alt={entry.item.name}
                          />
                          <div className="batch-meta">
                            <strong>
                              P{entry.pageNumber}
                              {entry.cropInfo.panelName ? ` • ${entry.cropInfo.panelName}` : ''} —{' '}
                              {entry.item.name}
                            </strong>
                            <div className="muted-tiny">
                              {entry.cropInfo.isCropped
                                ? `Panel Crop (${entry.cropInfo.visiblePercent}% visible)`
                                : 'Full Image'}
                              {st.metaLabel ? ` • ${st.metaLabel}` : ''}
                            </div>
                            {st.error && <div className="muted-err">{st.error}</div>}
                          </div>
                          <div className="batch-result-slot">
                            {st.status === 'running' && <Loader2 size={20} className="spin" />}
                            {st.resultDataUrl && (
                              <img src={st.resultDataUrl} alt="Restyled" className="batch-thumb" />
                            )}
                            {st.status === 'idle' && <span className="muted-tiny">Pending</span>}
                          </div>
                          {provider === 'gemini' && st.resultDataUrl && (
                            <button
                              className="icon-btn"
                              title="Pin this output as a Style Reference for remaining images"
                              onClick={() =>
                                pinDataUrlAsStyleRef(
                                  st.resultDataUrl!,
                                  `P${entry.pageNumber} ${entry.item.name}`
                                )
                              }
                            >
                              <Pin size={14} />
                            </button>
                          )}
                          <button
                            className="icon-btn"
                            disabled={batchRunning || st.status === 'running'}
                            title="Generate / Retry just this panel"
                            onClick={() =>
                              runBatchEntry(
                                entry.key,
                                async () =>
                                  entry.cropInfo.isCropped
                                    ? (
                                        await renderVisibleCropDataUrl(
                                          entry.item,
                                          entry.panel,
                                          1536,
                                          0.93
                                        )
                                      ).dataUrl
                                    : entry.item.assetUrl,
                                entry.cropInfo.isCropped
                                  ? `Cropped ${entry.cropInfo.visiblePercent}%`
                                  : null,
                                true
                              )
                            }
                          >
                            <RefreshCw size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="batch-list">
                    {uniqueImages.map((u) => {
                      const st = getBatchState(u.key);
                      return (
                        <div key={u.key} className="batch-row">
                          <input
                            type="checkbox"
                            checked={st.selected}
                            disabled={batchRunning}
                            onChange={(e) =>
                              setBatchStates((prev) => ({
                                ...prev,
                                [u.key]: { ...st, selected: e.target.checked },
                              }))
                            }
                          />
                          <img src={u.assetUrl} alt={u.name} className="batch-thumb" />
                          <div className="batch-meta">
                            <strong>{u.name}</strong>
                            <div className="muted-tiny">
                              Pages: {u.pageNumbers.join(', ')} ({u.usageCount}×)
                              {st.metaLabel ? ` • ${st.metaLabel}` : ''}
                            </div>
                            {st.error && <div className="muted-err">{st.error}</div>}
                          </div>
                          <div className="batch-result-slot">
                            {st.status === 'running' && <Loader2 size={20} className="spin" />}
                            {st.resultDataUrl && (
                              <img src={st.resultDataUrl} alt="Restyled" className="batch-thumb" />
                            )}
                            {st.status === 'idle' && <span className="muted-tiny">Pending</span>}
                          </div>
                          {provider === 'gemini' && st.resultDataUrl && (
                            <button
                              className="icon-btn"
                              title="Pin this output as a Style Reference for remaining images"
                              onClick={() => pinDataUrlAsStyleRef(st.resultDataUrl!, `${u.name} ref`)}
                            >
                              <Pin size={14} />
                            </button>
                          )}
                          <button
                            className="icon-btn"
                            disabled={batchRunning || st.status === 'running'}
                            title="Generate / Retry just this image"
                            onClick={() => runBatchEntry(u.key, async () => u.assetUrl, null, true)}
                          >
                            <RefreshCw size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
