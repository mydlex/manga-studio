import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Authenticated HTTP client for Manga Studio (works with both localhost and remote RPi 2B + APP_PASSWORD).
 */
export class MangaStudioClient {
  constructor(baseUrl, password = '') {
    this.baseUrl = (baseUrl || 'http://127.0.0.1:3001').replace(/\/+$/, '');
    this.password = (password || '').trim();
    this.cookieHeader = '';
  }

  async ensureAuth() {
    const statusRes = await fetch(`${this.baseUrl}/api/auth/status`, {
      headers: this.cookieHeader ? { Cookie: this.cookieHeader } : {},
    });
    if (!statusRes.ok) {
      throw new Error(`Cannot reach Manga Studio at ${this.baseUrl} (HTTP ${statusRes.status})`);
    }
    const status = await statusRes.json();
    if (!status.authRequired || status.authenticated) return;

    if (!this.password) {
      throw new Error(
        `Manga Studio at ${this.baseUrl} requires a password. Set MANGA_STUDIO_PASSWORD in mcp_config.json.`
      );
    }

    const loginRes = await fetch(`${this.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: this.password }),
    });
    if (!loginRes.ok) {
      const errBody = await loginRes.text();
      throw new Error(`Login failed (HTTP ${loginRes.status}): ${errBody}`);
    }

    const setCookie = loginRes.headers.get('set-cookie');
    if (setCookie) {
      this.cookieHeader = setCookie.split(';')[0];
    }
  }

  async request(method, apiPath, options = {}) {
    await this.ensureAuth();
    const headers = { ...(options.headers || {}) };
    if (this.cookieHeader) headers.Cookie = this.cookieHeader;

    let res = await fetch(`${this.baseUrl}${apiPath}`, {
      method,
      headers,
      body: options.body,
    });

    // Retry once if session cookie expired
    if (res.status === 401 && this.password) {
      this.cookieHeader = '';
      await this.ensureAuth();
      if (this.cookieHeader) headers.Cookie = this.cookieHeader;
      res = await fetch(`${this.baseUrl}${apiPath}`, {
        method,
        headers,
        body: options.body,
      });
    }

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`API ${method} ${apiPath} failed (HTTP ${res.status}): ${txt}`);
    }
    return res.json();
  }

  async listProjects() {
    const data = await this.request('GET', '/api/projects');
    return data.projects || [];
  }

  async getProject(projectId) {
    return this.request('GET', `/api/projects/${encodeURIComponent(projectId)}`);
  }

  async createProject(project) {
    return this.request('POST', '/api/projects', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(project),
    });
  }

  async saveProject(project, force = false) {
    const q = force ? '?force=true' : '';
    return this.request('PUT', `/api/projects/${encodeURIComponent(project.id)}${q}`, {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(project),
    });
  }

  async uploadLocalImage(projectId, localFilePath) {
    const absPath = path.resolve(localFilePath);
    const buf = await fs.readFile(absPath);
    const filename = path.basename(absPath);
    return this.request('POST', `/api/projects/${encodeURIComponent(projectId)}/assets`, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Filename': encodeURIComponent(filename),
      },
      body: buf,
    });
  }
}
