import React, { useRef, useState } from 'react';
import { Download, FolderOpen, GitMerge, Plus, Trash2, Upload, X } from 'lucide-react';
import type { ProjectSummary } from '../types';
import { getProjectBackupUrl } from '../utils/api';

interface ProjectModalProps {
  currentProjectId: string;
  projects: ProjectSummary[];
  onClose: () => void;
  onCreateProject: (name: string, pageCount: number) => void;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onMergeProject: (sourceId: string) => void;
  onImportBackup: (file: File) => Promise<void>;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  currentProjectId,
  projects,
  onClose,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onMergeProject,
  onImportBackup,
}) => {
  const [newName, setNewName] = useState('My 24-Page Manga');
  const [pageCount, setPageCount] = useState(24);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const otherProjects = projects.filter((p) => p.id !== currentProjectId);

  const handleImportFile = async (file: File) => {
    setImporting(true);
    setImportError(null);
    try {
      await onImportBackup(file);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={importing ? undefined : onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Projects &amp; Backups</h3>
          <button className="icon-btn" disabled={importing} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="section-block">
            <div className="section-title">Create New Project</div>
            <div className="inline-row">
              <input
                type="text"
                className="input-full"
                placeholder="Project name..."
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <label className="num-field" style={{ width: 110 }}>
                <span>Pages</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={pageCount}
                  onChange={(e) => setPageCount(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
              <button
                className="btn-primary"
                onClick={() => {
                  if (!newName.trim()) return;
                  onCreateProject(newName.trim(), pageCount);
                }}
              >
                <Plus size={15} /> Create
              </button>
            </div>
          </div>

          <div className="section-block highlight-box">
            <div className="field-label-row" style={{ marginBottom: 4 }}>
              <span>Restore / Import Full Backup (.manga.zip)</span>
            </div>
            <p className="helper-text" style={{ marginTop: 0, marginBottom: 8 }}>
              Imports a complete project bundle (<code>project.json</code> + all images &amp; custom fonts) as a new project without overwriting existing ones.
            </p>
            <input
              ref={importInputRef}
              type="file"
              accept=".zip,.manga.zip,application/zip"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImportFile(f);
                e.target.value = '';
              }}
            />
            <button
              className="btn-secondary full-width"
              disabled={importing}
              onClick={() => importInputRef.current?.click()}
            >
              <Upload size={15} /> {importing ? 'Importing Backup...' : 'Import .manga.zip Backup'}
            </button>
            {importError && <div className="error-banner">{importError}</div>}
          </div>

          <div className="section-block">
            <div className="section-title">Saved Projects on Disk ({projects.length})</div>
            <div className="project-list">
              {projects.length === 0 && <p className="helper-text">No saved projects yet.</p>}
              {projects.map((p) => (
                <div
                  key={p.id}
                  className={`project-row ${p.id === currentProjectId ? 'current' : ''}`}
                >
                  <div style={{ minWidth: 0 }}>
                    <strong>{p.name}</strong>
                    {p.id === currentProjectId && (
                      <span className="badge" style={{ marginLeft: 8 }}>
                        Open
                      </span>
                    )}
                    <div className="muted-tiny">
                      {p.pageCount} pages • v{p.version} • Updated{' '}
                      {new Date(p.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="inline-row" style={{ flexShrink: 0 }}>
                    <a
                      href={getProjectBackupUrl(p.id)}
                      download
                      className="btn-secondary"
                      style={{ textDecoration: 'none' }}
                      title="Download full portable backup (.manga.zip with JSON, images & fonts)"
                    >
                      <Download size={14} /> Backup
                    </a>
                    {p.id !== currentProjectId && (
                      <button className="btn-secondary" onClick={() => onOpenProject(p.id)}>
                        <FolderOpen size={14} /> Open
                      </button>
                    )}
                    {p.id !== currentProjectId && (
                      <button
                        className="icon-btn danger"
                        title="Delete project"
                        onClick={() => {
                          if (window.confirm(`Delete "${p.name}" permanently?`)) {
                            onDeleteProject(p.id);
                          }
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {otherProjects.length > 0 && (
            <div className="section-block">
              <div className="section-title">Append Pages from Another Project (Team Merge)</div>
              <p className="helper-text" style={{ marginBottom: 6 }}>
                Combine two halves of a chapter (e.g., Pages 1–12 and Pages 13–24) into one project for final PDF export.
              </p>
              <div className="inline-row">
                <select
                  className="input-full"
                  value={mergeSourceId}
                  onChange={(e) => setMergeSourceId(e.target.value)}
                >
                  <option value="">Select project to append...</option>
                  {otherProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.pageCount} pages)
                    </option>
                  ))}
                </select>
                <button
                  className="btn-secondary"
                  disabled={!mergeSourceId}
                  onClick={() => {
                    if (!mergeSourceId) return;
                    onMergeProject(mergeSourceId);
                  }}
                >
                  <GitMerge size={14} /> Append Pages
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
