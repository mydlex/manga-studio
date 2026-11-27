import React, { useState } from 'react';
import { Check, Layers, Settings2, X } from 'lucide-react';
import {
  BUNDLED_FONTS,
  CustomFont,
  PageNumberMode,
  ProjectSettings,
} from '../types';
import { NumberInput } from './NumberInput';

export interface BubbleOverrideFields {
  fontFamily: boolean;
  fontSize: boolean;
  lineHeight: boolean;
  strokeWidth: boolean;
  padding: boolean;
  cornerRadius: boolean;
}

interface GlobalSettingsModalProps {
  settings: ProjectSettings;
  customFonts: CustomFont[];
  pageCount: number;
  currentPageNumber: number;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<ProjectSettings>) => void;
  onBatchOverridePanels: (scope: 'page' | 'project') => void;
  onBatchOverrideBubbles: (scope: 'page' | 'project', fields: BubbleOverrideFields) => void;
}

export const GlobalSettingsModal: React.FC<GlobalSettingsModalProps> = ({
  settings,
  customFonts,
  pageCount,
  currentPageNumber,
  onClose,
  onUpdateSettings,
  onBatchOverridePanels,
  onBatchOverrideBubbles,
}) => {
  const [bubbleFields, setBubbleFields] = useState<BubbleOverrideFields>({
    fontFamily: true,
    fontSize: false,
    lineHeight: true,
    strokeWidth: true,
    padding: true,
    cornerRadius: false,
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  const allFonts = [
    ...BUNDLED_FONTS.map((f) => ({ label: f.label, family: f.family })),
    ...customFonts.map((f) => ({ label: `${f.name} (Custom)`, family: f.family })),
  ];

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 2600);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="inline-row">
            <Settings2 size={17} />
            <h3>Global Defaults &amp; Batch Override</h3>
          </div>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {feedback && (
            <div className="success-banner">
              <Check size={15} /> {feedback}
            </div>
          )}

          {/* PANEL DEFAULTS & BATCH OVERRIDE */}
          <div className="section-block highlight-box">
            <div className="section-title">Panels, Margins &amp; Borders</div>
            <div className="grid-2">
              <label className="num-field">
                <span>A4 Margin (mm)</span>
                <NumberInput
                  step={0.5}
                  min={0}
                  max={40}
                  value={settings.marginMm}
                  onChange={(val) => onUpdateSettings({ marginMm: val })}
                />
              </label>
              <label className="num-field">
                <span>Default Gutter (mm)</span>
                <NumberInput
                  step={0.5}
                  min={0}
                  max={20}
                  value={settings.defaultGutterMm}
                  onChange={(val) => onUpdateSettings({ defaultGutterMm: val })}
                />
              </label>
              <label className="num-field">
                <span>Border Width (mm)</span>
                <NumberInput
                  step={0.1}
                  min={0}
                  max={4}
                  value={settings.defaultPanelStrokeMm}
                  onChange={(val) => onUpdateSettings({ defaultPanelStrokeMm: val })}
                />
              </label>
              <label className="num-field">
                <span>Border Color</span>
                <input
                  type="color"
                  style={{ height: 22, cursor: 'pointer' }}
                  value={settings.defaultPanelStrokeColor || '#111111'}
                  onChange={(e) => onUpdateSettings({ defaultPanelStrokeColor: e.target.value })}
                />
              </label>
            </div>
            <div className="inline-row" style={{ marginTop: 10 }}>
              <button
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => {
                  onBatchOverridePanels('page');
                  notify(`Updated all panel borders on Page ${currentPageNumber}`);
                }}
              >
                <Layers size={14} /> Apply Border to Page {currentPageNumber}
              </button>
              <button
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => {
                  onBatchOverridePanels('project');
                  notify(`Updated all panel borders across all ${pageCount} pages`);
                }}
              >
                Apply Border to ALL {pageCount} Pages
              </button>
            </div>
          </div>

          {/* SPEECH BUBBLE DEFAULTS & BATCH OVERRIDE */}
          <div className="section-block highlight-box">
            <div className="section-title">Speech Bubble Defaults &amp; Override</div>
            <div className="grid-2">
              <label className="num-field">
                <span>Font</span>
                <select
                  value={settings.defaultBubbleFontFamily || 'Comic Neue'}
                  onChange={(e) => onUpdateSettings({ defaultBubbleFontFamily: e.target.value })}
                >
                  {allFonts.map((f) => (
                    <option key={f.family} value={f.family}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="num-field">
                <span>Font Size</span>
                <NumberInput
                  min={12}
                  max={220}
                  value={settings.defaultBubbleFontSize ?? 42}
                  onChange={(val) => onUpdateSettings({ defaultBubbleFontSize: val })}
                />
              </label>
              <label className="num-field">
                <span>Line Height</span>
                <NumberInput
                  step={0.05}
                  min={0.85}
                  max={2.4}
                  value={settings.defaultBubbleLineHeight ?? 1.18}
                  onChange={(val) => onUpdateSettings({ defaultBubbleLineHeight: val })}
                />
              </label>
              <label className="num-field">
                <span>Border Width</span>
                <NumberInput
                  min={0}
                  max={24}
                  value={settings.defaultBubbleStrokeWidth ?? 6}
                  onChange={(val) => onUpdateSettings({ defaultBubbleStrokeWidth: val })}
                />
              </label>
              <label className="num-field">
                <span>Text Padding</span>
                <NumberInput
                  min={0}
                  max={120}
                  value={settings.defaultBubblePadding ?? 12}
                  onChange={(val) => onUpdateSettings({ defaultBubblePadding: val })}
                />
              </label>
              <label className="num-field">
                <span>Corner Round %</span>
                <NumberInput
                  min={0}
                  max={100}
                  value={settings.defaultBubbleCornerRadius ?? 100}
                  onChange={(val) => onUpdateSettings({ defaultBubbleCornerRadius: val })}
                />
              </label>
            </div>

            <div className="field-label" style={{ marginTop: 10 }}>
              Choose which properties to overwrite when clicking Apply:
            </div>
            <div className="checkbox-grid-3">
              {(
                [
                  ['fontFamily', 'Font'],
                  ['fontSize', 'Font Size'],
                  ['lineHeight', 'Line Height'],
                  ['strokeWidth', 'Border Width'],
                  ['padding', 'Padding'],
                  ['cornerRadius', 'Roundness'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={bubbleFields[key]}
                    onChange={(e) =>
                      setBubbleFields((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="inline-row" style={{ marginTop: 10 }}>
              <button
                className="btn-secondary"
                style={{ flex: 1 }}
                onClick={() => {
                  onBatchOverrideBubbles('page', bubbleFields);
                  notify(`Updated bubbles on Page ${currentPageNumber}`);
                }}
              >
                Apply to Page {currentPageNumber} Bubbles
              </button>
              <button
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => {
                  onBatchOverrideBubbles('project', bubbleFields);
                  notify(`Updated bubbles across all ${pageCount} pages`);
                }}
              >
                Apply to ALL {pageCount} Pages
              </button>
            </div>
          </div>

          {/* FOOTER DEFAULTS */}
          <div className="section-block">
            <div className="section-title">Footer Page Numbering (Live Across All Pages)</div>
            <div className="grid-2">
              <label className="num-field">
                <span>Position</span>
                <select
                  value={settings.pageNumberMode}
                  onChange={(e) =>
                    onUpdateSettings({ pageNumberMode: e.target.value as PageNumberMode })
                  }
                >
                  <option value="outer-ltr">Outer Corners (LTR Book)</option>
                  <option value="outer-rtl">Outer Corners (RTL Manga)</option>
                  <option value="center">Centered</option>
                  <option value="hidden">Hidden</option>
                </select>
              </label>
              <label className="num-field">
                <span>Start Page #</span>
                <NumberInput
                  min={0}
                  max={999}
                  value={settings.startPageNumber}
                  onChange={(val) => onUpdateSettings({ startPageNumber: val })}
                />
              </label>
              <label className="num-field">
                <span>Footer Font</span>
                <select
                  value={settings.footerFontFamily}
                  onChange={(e) => onUpdateSettings({ footerFontFamily: e.target.value })}
                >
                  {allFonts.map((f) => (
                    <option key={f.family} value={f.family}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="num-field">
                <span>Footer Size</span>
                <NumberInput
                  min={12}
                  max={100}
                  value={settings.footerFontSize}
                  onChange={(val) => onUpdateSettings({ footerFontSize: val })}
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
