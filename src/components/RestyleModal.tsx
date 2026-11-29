import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Layers,
  Loader2,
  Play,
  PlugZap,
  RefreshCw,
  Sparkles,
  Square,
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
  usedSeed?: number;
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
  const [mode, setMode] = useState<'single' | 'batch'>(initialItem ? 'single' : 'batch');
  const [settings, setSettings] = useState<SdRestyleSettings>(() => loadSavedSdSettings());
  const [caps, setCaps] = useState<SdServerCapabilities | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);

  // Single-image state
  const [singleBusy, setSingleBusy] = useState(false);
  const [singleResult, setSingleResult] = useState<{ dataUrl: string; seed: number } | null>(null);
  const [singleError, setSingleError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  // Unique images across all 26 pages for Batch Restyle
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

  const updateSettings = (patch: Partial<SdRestyleSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSdSettings(next);
      return next;
    });
  };

  const handleConnect = async () => {
    setConnecting(true);
    setConnError(null);
    try {
      const info = await probeSdServer(settings.apiUrl);
      setCaps(info);
      // Auto-select a lineart/canny ControlNet model if available and none selected yet
      if (info.controlNetAvailable && !settings.controlNetModel) {
        const preferred =
          info.controlNetModels.find((m) => /lineart|canny|softedge/i.test(m)) ||
          info.controlNetModels[0];
        if (preferred) updateSettings({ controlNetModel: preferred });
      }
      if (info.controlNetModules.length > 0 && !info.controlNetModules.includes(settings.controlNetModule)) {
        const preferredMod =
          info.controlNetModules.find((m) => /lineart|canny/i.test(m)) || info.controlNetModules[0];
        if (preferredMod) updateSettings({ controlNetModule: preferredMod });
      }
      // Auto-detect a Scott Pilgrim LoRA if the user already downloaded one!
      if (!settings.selectedLora && info.loras.length > 0) {
        const sp = info.loras.find((l) => /scott|pilgrim|omalley/i.test(l));
        if (sp) updateSettings({ selectedLora: sp });
      }
    } catch (err) {
      setCaps(null);
      setConnError(
        err instanceof Error
          ? `${err.message}. Make sure A1111/Forge is running with: --api --cors-allow-origins=*`
          : 'Could not connect to local SD API'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleSwitchModel = async (title: string) => {
    setSwitchingModel(true);
    setConnError(null);
    try {
      await switchSdCheckpoint(settings.apiUrl, title);
      setCaps((prev) => (prev ? { ...prev, activeModel: title } : prev));
    } catch (err) {
      setConnError(err instanceof Error ? err.message : 'Model switch failed');
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleGenerateSingle = async (forceRandomSeed = false) => {
    if (!initialItem || singleBusy) return;
    setSingleBusy(true);
    setSingleError(null);
    try {
      const res = await runImg2ImgRestyle(
        initialItem.assetUrl,
        settings,
        forceRandomSeed ? -1 : settings.seed
      );
      setSingleResult({ dataUrl: res.dataUrl, seed: res.usedSeed });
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
      const file = await dataUrlToPngFile(
        singleResult.dataUrl,
        `${initialItem.name}_restyle.png`
      );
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
      [u.assetUrl]: { ...(prev[u.assetUrl] || { selected: true }), status: 'running', error: undefined },
    }));
    try {
      const res = await runImg2ImgRestyle(
        u.assetUrl,
        settings,
        forceRandom ? -1 : settings.seed
      );
      setBatchStates((prev) => ({
        ...prev,
        [u.assetUrl]: {
          ...(prev[u.assetUrl] || { selected: true }),
          status: 'done',
          resultDataUrl: res.dataUrl,
          usedSeed: res.usedSeed,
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
      for (const u of uniqueImages) {
        if (stopBatchRef.current) break;
        const st = batchStates[u.assetUrl];
        if (!st?.selected) continue;
        await runBatchOne(u, false);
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
    <div className="modal-backdrop" onClick={batchRunning || singleBusy || applying ? undefined : onClose}>
      <div className="modal-card modal-xl" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="inline-row">
            <Sparkles size={17} />
            <h3>Local Stable Diffusion Restyler (A1111 / Forge)</h3>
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
          {/* LEFT COLUMN: SD Connection & Locked Style Settings */}
          <div className="restyle-settings-col">
            <div className="section-block highlight-box">
              <div className="field-label-row">
                <span>Local A1111 / Forge API</span>
                {caps?.ok && <span className="badge-ok">Connected</span>}
              </div>
              <div className="inline-row">
                <input
                  type="text"
                  className="input-full"
                  value={settings.apiUrl}
                  onChange={(e) => updateSettings({ apiUrl: e.target.value })}
                  placeholder="http://127.0.0.1:7860"
                />
                <button
                  className="btn-primary"
                  disabled={connecting}
                  onClick={handleConnect}
                  title="Connect to local A1111/Forge API and fetch models, LoRAs & ControlNet"
                >
                  <PlugZap size={14} /> {connecting ? '...' : 'Connect'}
                </button>
              </div>
              <p className="helper-text">
                Launch Forge/A1111 with <code>--api --cors-allow-origins=*</code> in <code>webui-user.bat</code>.
              </p>
              {connError && <div className="error-banner">{connError}</div>}
            </div>

            {caps && (
              <div className="section-block">
                <div className="field-label">
                  Checkpoint Model {switchingModel ? '(Switching...)' : ''}
                </div>
                <select
                  className="input-full"
                  disabled={switchingModel}
                  value={caps.activeModel}
                  onChange={(e) => handleSwitchModel(e.target.value)}
                >
                  {caps.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="section-block">
              <div className="field-label-row">
                <span>Style LoRA (Scott Pilgrim)</span>
                <button
                  className="btn-xs"
                  onClick={() => updateSettings(SCOTT_PILGRIM_PRESET)}
                >
                  Reset Scott Pilgrim Preset
                </button>
              </div>
              <div className="inline-row">
                {caps && caps.loras.length > 0 ? (
                  <select
                    className="input-full"
                    value={settings.selectedLora}
                    onChange={(e) => updateSettings({ selectedLora: e.target.value })}
                  >
                    <option value="">— No LoRA (Prompt Only) —</option>
                    {caps.loras.map((l) => (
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
                    value={settings.selectedLora}
                    onChange={(e) => updateSettings({ selectedLora: e.target.value })}
                  />
                )}
              </div>
              {settings.selectedLora && (
                <div className="slider-row">
                  <span>Weight</span>
                  <input
                    type="range"
                    min={0.1}
                    max={1.4}
                    step={0.05}
                    value={settings.loraWeight}
                    onChange={(e) => updateSettings({ loraWeight: Number(e.target.value) })}
                  />
                  <span className="val">{settings.loraWeight.toFixed(2)}</span>
                </div>
              )}
            </div>

            <div className="section-block">
              <div className="field-label">Style Prompt (Locked Across All Pages)</div>
              <textarea
                rows={3}
                className="textarea-full"
                value={settings.prompt}
                onChange={(e) => updateSettings({ prompt: e.target.value })}
              />
              <div className="field-label" style={{ marginTop: 6 }}>
                Negative Prompt
              </div>
              <textarea
                rows={2}
                className="textarea-full"
                value={settings.negativePrompt}
                onChange={(e) => updateSettings({ negativePrompt: e.target.value })}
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
                  value={settings.denoisingStrength}
                  onChange={(e) => updateSettings({ denoisingStrength: Number(e.target.value) })}
                />
                <span className="val">{settings.denoisingStrength.toFixed(2)}</span>
              </div>
              <p className="helper-text" style={{ marginTop: 2, marginBottom: 8 }}>
                0.42–0.58 keeps original faces &amp; poses tight while applying strong Scott Pilgrim ink/cel style.
              </p>

              <div className="grid-2">
                <label className="num-field">
                  <span>Steps</span>
                  <NumberInput
                    min={8}
                    max={60}
                    value={settings.steps}
                    onChange={(val) => updateSettings({ steps: val })}
                  />
                </label>
                <label className="num-field">
                  <span>CFG</span>
                  <NumberInput
                    min={1}
                    max={16}
                    step={0.5}
                    value={settings.cfgScale}
                    onChange={(val) => updateSettings({ cfgScale: val })}
                  />
                </label>
                <label className="num-field">
                  <span>Max Px</span>
                  <select
                    value={settings.maxDimension}
                    onChange={(e) => updateSettings({ maxDimension: Number(e.target.value) })}
                  >
                    <option value={768}>768 (SD1.5 / Fast)</option>
                    <option value={1024}>1024 (SDXL 8GB)</option>
                    <option value={1280}>1280 (High Detail)</option>
                  </select>
                </label>
                <label className="num-field">
                  <span>Seed</span>
                  <NumberInput
                    min={-1}
                    max={2147483647}
                    value={settings.seed}
                    onChange={(val) => updateSettings({ seed: val })}
                  />
                </label>
              </div>

              <div className="field-label" style={{ marginTop: 8 }}>
                Sampler
              </div>
              {caps && caps.samplers.length > 0 ? (
                <select
                  className="input-full"
                  value={settings.samplerName}
                  onChange={(e) => updateSettings({ samplerName: e.target.value })}
                >
                  {caps.samplers.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  className="input-full"
                  value={settings.samplerName}
                  onChange={(e) => updateSettings({ samplerName: e.target.value })}
                />
              )}
            </div>

            {/* ControlNet Structural Lock */}
            <div className="section-block highlight-box">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.useControlNet}
                  onChange={(e) => updateSettings({ useControlNet: e.target.checked })}
                />
                <span>
                  <b>ControlNet Pose/Line Lock</b> (recommended for consistency)
                </span>
              </label>
              {settings.useControlNet && (
                <div style={{ marginTop: 8 }}>
                  <div className="field-label">ControlNet Model</div>
                  {caps && caps.controlNetModels.length > 0 ? (
                    <select
                      className="input-full"
                      value={settings.controlNetModel}
                      onChange={(e) => updateSettings({ controlNetModel: e.target.value })}
                    >
                      <option value="">— Select ControlNet Model —</option>
                      {caps.controlNetModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="input-full"
                      placeholder="Click Connect to list ControlNet models"
                      value={settings.controlNetModel}
                      onChange={(e) => updateSettings({ controlNetModel: e.target.value })}
                    />
                  )}
                  <div className="field-label" style={{ marginTop: 6 }}>
                    Preprocessor
                  </div>
                  {caps && caps.controlNetModules.length > 0 ? (
                    <select
                      className="input-full"
                      value={settings.controlNetModule}
                      onChange={(e) => updateSettings({ controlNetModule: e.target.value })}
                    >
                      {caps.controlNetModules.map((mod) => (
                        <option key={mod} value={mod}>
                          {mod}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      className="input-full"
                      value={settings.controlNetModule}
                      onChange={(e) => updateSettings({ controlNetModule: e.target.value })}
                    />
                  )}
                  <div className="slider-row">
                    <span>CN Wt</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1.2}
                      step={0.05}
                      value={settings.controlNetWeight}
                      onChange={(e) => updateSettings({ controlNetWeight: Number(e.target.value) })}
                    />
                    <span className="val">{settings.controlNetWeight.toFixed(2)}</span>
                  </div>
                </div>
              )}
            </div>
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
                      Restyled Preview {singleResult ? `(Seed ${singleResult.seed})` : ''}
                    </div>
                    <div className="compare-img-box">
                      {singleBusy ? (
                        <div className="compare-placeholder">
                          <Loader2 size={28} className="spin" />
                          <span>Generating on your RTX 3070...</span>
                        </div>
                      ) : singleResult ? (
                        <img src={singleResult.dataUrl} alt="Restyled" />
                      ) : (
                        <div className="compare-placeholder">
                          <Sparkles size={24} />
                          <span>Click Generate Preview to test your Scott Pilgrim settings</span>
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
                        <RefreshCw size={14} /> Re-roll Seed
                      </button>
                      <button
                        className="btn-xs"
                        title="Lock this seed for consistent batch restyling"
                        onClick={() => updateSettings({ seed: singleResult.seed })}
                      >
                        Lock Seed #{singleResult.seed}
                      </button>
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
                      {doneCount} / {selectedCount} generated
                    </span>
                  </div>
                  <div className="inline-row">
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
                          <button
                            className="icon-btn"
                            disabled={batchRunning || st.status === 'running'}
                            title="Generate / Re-roll just this image"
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
