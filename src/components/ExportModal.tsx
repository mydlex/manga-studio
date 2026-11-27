import React, { useState } from 'react';
import { Download, FileImage, FileText, X } from 'lucide-react';
import type { Project } from '../types';
import {
  exportBatchPngs,
  exportMultiPagePdf,
  exportSinglePagePng,
} from '../utils/export';

interface ExportModalProps {
  project: Project;
  currentPageIndex: number;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  currentPageIndex,
  onClose,
}) => {
  const totalPages = project.pages.length;
  const [dpi, setDpi] = useState<150 | 300>(300);
  const [fromPage, setFromPage] = useState(1);
  const [toPage, setToPage] = useState(totalPages);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const getPageIndices = () => {
    const start = Math.max(1, Math.min(totalPages, fromPage));
    const end = Math.max(start, Math.min(totalPages, toPage));
    const indices: number[] = [];
    for (let i = start - 1; i < end; i++) indices.push(i);
    return indices;
  };

  const runExport = async (kind: 'current-png' | 'batch-png' | 'pdf') => {
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      if (kind === 'current-png') {
        setProgress({ done: 0, total: 1 });
        await exportSinglePagePng(project, currentPageIndex, dpi);
        setProgress({ done: 1, total: 1 });
      } else if (kind === 'batch-png') {
        const indices = getPageIndices();
        setProgress({ done: 0, total: indices.length });
        await exportBatchPngs(project, indices, dpi, (done, total) => setProgress({ done, total }));
      } else {
        const indices = getPageIndices();
        setProgress({ done: 0, total: indices.length });
        await exportMultiPagePdf(project, indices, dpi, (done, total) => setProgress({ done, total }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={busy ? undefined : onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Export A4 Pages (PNG &amp; PDF)</h3>
          <button className="icon-btn" disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="section-block">
            <div className="section-title">Resolution &amp; Page Range</div>
            <div className="grid-2">
              <label className="num-field">
                <span>DPI</span>
                <select
                  value={dpi}
                  disabled={busy}
                  onChange={(e) => setDpi(Number(e.target.value) as 150 | 300)}
                >
                  <option value={300}>300 DPI — Print Ready (2480×3508)</option>
                  <option value={150}>150 DPI — Fast Draft (1240×1754)</option>
                </select>
              </label>
              <div className="inline-row">
                <label className="num-field" style={{ flex: 1 }}>
                  <span>From</span>
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    disabled={busy}
                    value={fromPage}
                    onChange={(e) => setFromPage(Number(e.target.value) || 1)}
                  />
                </label>
                <label className="num-field" style={{ flex: 1 }}>
                  <span>To</span>
                  <input
                    type="number"
                    min={1}
                    max={totalPages}
                    disabled={busy}
                    value={toPage}
                    onChange={(e) => setToPage(Number(e.target.value) || totalPages)}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="section-block stack-gap">
            <button
              className="btn-primary full-width"
              disabled={busy}
              onClick={() => runExport('pdf')}
            >
              <FileText size={16} />
              Export Print-Ready A4 PDF (Pages {fromPage}–{toPage})
            </button>

            <button
              className="btn-secondary full-width"
              disabled={busy}
              onClick={() => runExport('batch-png')}
            >
              <Download size={16} />
              Batch Export PNGs (Pages {fromPage}–{toPage})
            </button>

            <button
              className="btn-secondary full-width"
              disabled={busy}
              onClick={() => runExport('current-png')}
            >
              <FileImage size={16} />
              Export Current Page #{project.settings.startPageNumber + currentPageIndex} as PNG
            </button>
          </div>

          {progress && (
            <div className="progress-box">
              <div className="progress-label">
                {busy
                  ? `Rendering page ${Math.min(progress.done + 1, progress.total)} of ${progress.total}...`
                  : `Done! Exported ${progress.done} page${progress.done > 1 ? 's' : ''}.`}
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }}
                />
              </div>
            </div>
          )}

          {error && <div className="error-banner">{error}</div>}
        </div>
      </div>
    </div>
  );
};
