import type { Project, ProjectSummary } from '../types';

export interface SaveConflictError extends Error {
  isConflict: true;
  serverVersion: number;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error('Failed to list projects');
  const data = await res.json();
  return data.projects || [];
}

export async function createProject(project: Project): Promise<Project> {
  const res = await fetch('/api/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  if (!res.ok) throw new Error('Failed to create project');
  return res.json();
}

export async function loadProject(id: string): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error('Failed to load project');
  return res.json();
}

export async function saveProject(
  project: Project,
  force = false
): Promise<{ version: number; updatedAt: string }> {
  const url = `/api/projects/${encodeURIComponent(project.id)}${force ? '?force=true' : ''}`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(project),
  });
  if (res.status === 409) {
    const data = await res.json();
    const err = new Error(data.error || 'Version conflict') as SaveConflictError;
    err.isConflict = true;
    err.serverVersion = data.serverVersion;
    throw err;
  }
  if (!res.ok) throw new Error('Failed to save project');
  return res.json();
}

export async function deleteProject(id: string): Promise<void> {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete project');
}

export async function uploadAsset(
  projectId: string,
  file: File
): Promise<{ filename: string; originalName: string; url: string }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/assets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!res.ok) throw new Error('Failed to upload image');
  return res.json();
}

export async function uploadFont(
  projectId: string,
  file: File
): Promise<{ filename: string; originalName: string; url: string }> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/fonts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name),
    },
    body: file,
  });
  if (!res.ok) throw new Error('Failed to upload font');
  return res.json();
}

export async function mergeProjectPages(
  targetProjectId: string,
  sourceProjectId: string
): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(targetProjectId)}/merge-pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceProjectId }),
  });
  if (!res.ok) throw new Error('Failed to merge pages');
  return res.json();
}
