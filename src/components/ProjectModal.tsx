import React, { useState } from 'react';
import { FolderOpen, GitMerge, Plus, Trash2, X } from 'lucide-react';
import type { ProjectSummary } from '../types';

interface ProjectModalProps {
  currentProjectId: string;
  projects: ProjectSummary[];
  onClose: () => void;
  onCreateProject: (name: string, pageCount: number) => void;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onMergeProject: (sourceId: string) => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  currentProjectId,
  projects,
  onClose,
  onCreateProject,
  onOpenProject,
  onDeleteProject,
  onMergeProject,
}) => {
  const [newName, setNewName] = useState('My 24-Page Manga');
  const [pageCount, setPageCount] = useState(24);
  const [mergeSourceId, setMergeSourceId] = useState('');

  const otherProjects = projects.filter((p) => p.id !== currentProjectId);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Projects</h3>
          <button className="icon-btn" onClick={onClose}>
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

          <div className="section-block">
            <div className="section-title">Saved Projects on Disk ({projects.length})</div>
            <div className="project-list">
              {projects.length === 0 && <p className="helper-text">No saved projects yet.</p>}
              {projects.map((p) => (
                <div
                  key={p.id}
                  className={`project-row ${p.id === currentProjectId ? 'current' : ''}`}
                >
                  <div>
                    <strong>{p.name}</strong>
                    {p.id === currentProjectId && <span className="badge" style={{ marginLeft: 8 }}>Open</span>}
                    <div className="muted-tiny">
                      {p.pageCount} pages • v{p.version} • Updated {new Date(p.updatedAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="inline-row">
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
                Great for splitting a 24-page manga between teammates (e.g., Pages 1–12 and Pages 13–24) and combining them into one project for final PDF export.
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
