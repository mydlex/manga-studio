import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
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
import type { ImageItem, Project } from '../types';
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
  assetUrl: string;
  assetFilename: string;
  name: string;
  pageNumbers: number[];
  usageCount: number;
}

interface BatchEntryState {
  selected: boolean;
  status: 'idle' | 'running' | 'done' | 'error';
  resultDataUrl?: string;
  metaLabel?: string;
  error?: string;
}

interface RestyleModalProps {
  project: Project;
  initialItem: ImageItem | null;
  onClose: () => void;
  onReplaceSingleItem: (itemId: string, file: File) => Promise<void>;
  onReplaceAssetEverywhere: (replacements: Array<{ oldAssetUrl: string; file: File }>) => Promise<void>;
}

export const RestyleModal: React.FC<RestyleModalProps> = ({
  project,
  initialItem,
  onClose,
  onReplaceSingleItem,
  onReplaceAssetEverywhere,
}) => {
  const [provider, setProvider] = useState<'gemini' | 'sd'>('gemini');
  const [mode, setMode] = useState<'single' | 'batch'>(initialItem ? 'single' : 'batch');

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
  } | null>(null);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  // Unique images across all pages for Batch Restyle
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

  const [batchStates, setBatchStates] = useState<Record<string, BatchEntryState>>(() => {
    const init: Record<string, BatchEntryState> = {};
    for (const u of uniqueImages) {
      init[u.assetUrl] = { selected: true, status: 'idle' };
    }
    return init;
  });
  const [batchRunning, setBatchRunning] = useState(false);
  const stopBatchRef = useRef(false);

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
      const next = [
        ...prev,
        { id: `ref-${Date.now()}`, name: label, dataUrl },
      ];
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
    assetUrl: string,
    forceRandomSeed = false
  ): Promise<{ dataUrl: string; metaLabel: string; seed?: number }> => {
    if (provider === 'gemini') {
      const res = await runGeminiRestyle(assetUrl, geminiSettings, styleRefs);
      return {
        dataUrl: res.dataUrl,
        metaLabel: `${geminiSettings.model} • ${res.aspectRatioUsed}`,
      };
    }
    const res = await runImg2ImgRestyle(
      assetUrl,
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
      const res = await runRestyleOnce(initialItem.assetUrl, forceRandomSeed);
      setSingleResult(res);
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
      if (everywhere) {
        await onReplaceAssetEverywhere([{ oldAssetUrl: initialItem.assetUrl, file }]);
      } else {
        await onReplaceSingleItem(initialItem.id, file);
      }
      onClose();
    } catch (err) {
      setSingleError(err instanceof Error ? err.message : 'Failed to upload restyled image');
    } finally {
      setApplying(false);
    }
  };

  const runBatchOne = async (u: UniqueProjectImage, forceRandom = false) => {
    setBatchStates((prev) => ({
      ...prev,
      [u.assetUrl]: {
        ...(prev[u.assetUrl] || { selected: true }),
        status: 'running',
        error: undefined,
      },
    }));
    try {
      const res = await runRestyleOnce(u.assetUrl, forceRandom);
      setBatchStates((prev) => ({
        ...prev,
        [u.assetUrl]: {
          ...(prev[u.assetUrl] || { selected: true }),
          status: 'done',
          resultDataUrl: res.dataUrl,
          metaLabel: res.metaLabel,
        },
      }));
    } catch (err) {
      setBatchStates((prev) => ({
        ...prev,
        [u.assetUrl]: {
          ...(prev[u.assetUrl] || { selected: true }),
          status: 'error',
          error: err instanceof Error ? err.message : 'Failed',
        },
      }));
    }
  };

  const handleStartBatch = async () => {
    if (batchRunning) return;
    stopBatchRef.current = false;
    setBatchRunning(true);
    try {
      let processed = 0;
      for (const u of uniqueImages) {
        if (stopBatchRef.current) break;
        const st = batchStates[u.assetUrl];
        if (!st?.selected) continue;
        if (processed > 0 && provider === 'gemini' && geminiSettings.delayMs > 0) {
          await new Promise((r) => setTimeout(r, geminiSettings.delayMs));
          if (stopBatchRef.current) break;
        }
        await runBatchOne(u, false);
        processed++;
      }
    } finally {
      setBatchRunning(false);
    }
  };

  const approvedBatchEntries = uniqueImages.filter(
    (u) => batchStates[u.assetUrl]?.selected && batchStates[u.assetUrl]?.resultDataUrl
  );

  const handleApplyAllBatch = async () => {
    if (approvedBatchEntries.length === 0 || applying) return;
    setApplying(true);
    try {
      const replacements: Array<{ oldAssetUrl: string; file: File }> = [];
      for (const u of approvedBatchEntries) {
        const dataUrl = batchStates[u.assetUrl].resultDataUrl!;
        const file = await dataUrlToPngFile(dataUrl, `${u.name}_restyle.png`);
        replacements.push({ oldAssetUrl: u.assetUrl, file });
      }
      await onReplaceAssetEverywhere(replacements);
      onClose();
    } catch (err) {
      setConnError(err instanceof Error ? err.message : 'Failed to apply batch images');
    } finally {
      setApplying(false);
    }
  };

  const doneCount = uniqueImages.filter((u) => batchStates[u.assetUrl]?.status === 'done').length;
  const selectedCount = uniqueImages.filter((u) => batchStates[u.assetUrl]?.selected).length;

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
                  Batch All ({uniqueImages.length})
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

                {/* Pinned Style Reference Images (Secret to 26-Page Consistency!) */}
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
                    <div className="compare-label">Original ({initialItem.name})</div>
                    <div className="compare-img-box">
                      <img src={initialItem.assetUrl} alt="Original" />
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
                        className="btn-secondary"
                        disabled={applying}
                        onClick={() => handleApplySingle(false)}
                      >
                        <Check size={14} /> Replace This Panel
                      </button>
                      <button
                        className="btn-accent"
                        disabled={applying}
                        onClick={() => handleApplySingle(true)}
                      >
                        <Layers size={14} /> Replace Everywhere
                      </button>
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
                      {uniqueImages.length} Unique Images Across {project.pages.length} Pages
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
                        const allOn = selectedCount === uniqueImages.length;
                        setBatchStates((prev) => {
                          const next = { ...prev };
                          for (const u of uniqueImages) {
                            next[u.assetUrl] = {
                              ...(next[u.assetUrl] || { status: 'idle' }),
                              selected: !allOn,
                            };
                          }
                          return next;
                        });
                      }}
                    >
                      {selectedCount === uniqueImages.length ? 'Unselect All' : 'Select All'}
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
                      disabled={approvedBatchEntries.length === 0 || batchRunning || applying}
                      onClick={handleApplyAllBatch}
                    >
                      <Check size={14} />{' '}
                      {applying
                        ? 'Uploading...'
                        : `Apply ${approvedBatchEntries.length} to Project`}
                    </button>
                  </div>
                </div>

                {uniqueImages.length === 0 ? (
                  <div className="compare-placeholder" style={{ flex: 1 }}>
                    <span>No images found in this project yet.</span>
                  </div>
                ) : (
                  <div className="batch-list">
                    {uniqueImages.map((u) => {
                      const st = batchStates[u.assetUrl] || { selected: true, status: 'idle' };
                      return (
                        <div key={u.assetUrl} className="batch-row">
                          <input
                            type="checkbox"
                            checked={st.selected}
                            disabled={batchRunning}
                            onChange={(e) =>
                              setBatchStates((prev) => ({
                                ...prev,
                                [u.assetUrl]: { ...st, selected: e.target.checked },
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
                            onClick={() => runBatchOne(u, true)}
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
