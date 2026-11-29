import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { extractZipFromFile, streamZipToResponse } from './zip.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';

// Optional password lock (set APP_PASSWORD env var in Docker to protect public hosting)
const APP_PASSWORD = (process.env.APP_PASSWORD || '').trim();
const AUTH_ENABLED = APP_PASSWORD.length > 0;
const SESSION_COOKIE_NAME = 'ms_session';
const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60; // 30 days
const AUTH_SECRET_KEY = AUTH_ENABLED
  ? crypto.createHash('sha256').update(`manga-studio-session-v1:${APP_PASSWORD}`).digest()
  : null;

const MAX_JSON_BYTES = 50 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB (streamed directly to disk)

// Simple in-memory login rate limiter (10 failed attempts / 10 min per IP)
const failedLogins = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 10;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function isSafeSegment(seg) {
  return typeof seg === 'string' && /^[a-zA-Z0-9._-]+$/.test(seg) && !seg.includes('..');
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function signSessionToken(expiresMs) {
  const payload = String(expiresMs);
  const sig = crypto.createHmac('sha256', AUTH_SECRET_KEY).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!AUTH_ENABLED || !token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot === -1) return false;
  const payload = token.slice(0, dot);
  const sigHex = token.slice(dot + 1);
  const expiresMs = Number(payload);
  if (!Number.isFinite(expiresMs) || expiresMs < Date.now()) return false;

  const expectedHex = crypto.createHmac('sha256', AUTH_SECRET_KEY).update(payload).digest('hex');
  const a = Buffer.from(sigHex, 'utf-8');
  const b = Buffer.from(expectedHex, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthenticated(req) {
  if (!AUTH_ENABLED) return true;
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[SESSION_COOKIE_NAME]);
}

function checkPasswordMatch(candidate) {
  if (typeof candidate !== 'string') return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(APP_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

function getClientIp(req) {
  const fwd = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function isRateLimited(ip) {
  const now = Date.now();
  const rec = failedLogins.get(ip);
  if (!rec) return false;
  if (now - rec.firstAt > RATE_WINDOW_MS) {
    failedLogins.delete(ip);
    return false;
  }
  return rec.count >= RATE_MAX_ATTEMPTS;
}

function recordFailedLogin(ip) {
  const now = Date.now();
  const rec = failedLogins.get(ip);
  if (!rec || now - rec.firstAt > RATE_WINDOW_MS) {
    failedLogins.set(ip, { count: 1, firstAt: now });
  } else {
    rec.count += 1;
  }
}

function buildCookieHeader(req, value, maxAgeSec) {
  const isHttps =
    req.headers['x-forwarded-proto'] === 'https' ||
    Boolean(req.headers['cf-visitor'] && String(req.headers['cf-visitor']).includes('https'));
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

async function readBodyBuffer(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function streamRequestToFile(req, destPath, maxBytes) {
  let total = 0;
  const limiter = new Transform({
    transform(chunk, _enc, cb) {
      total += chunk.length;
      if (total > maxBytes) {
        cb(new Error('PAYLOAD_TOO_LARGE'));
      } else {
        cb(null, chunk);
      }
    },
  });
  const ws = createWriteStream(destPath);
  try {
    await pipeline(req, limiter, ws);
  } catch (err) {
    await fs.rm(destPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function ensureDirs() {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
}

function projectPath(id) {
  return path.join(PROJECTS_DIR, id);
}

async function listProjects() {
  await ensureDirs();
  const entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
  const list = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !isSafeSegment(entry.name)) continue;
    const jsonFile = path.join(PROJECTS_DIR, entry.name, 'project.json');
    try {
      const raw = await fs.readFile(jsonFile, 'utf-8');
      const data = JSON.parse(raw);
      list.push({
        id: data.id || entry.name,
        name: data.name || entry.name,
        updatedAt: data.updatedAt || new Date().toISOString(),
        version: data.version || 1,
        pageCount: Array.isArray(data.pages) ? data.pages.length : 0,
      });
    } catch {
      // skip invalid folder
    }
  }
  list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return list;
}

async function serveFile(res, filePath, immutable = false) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) return false;
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    createReadStream(filePath).pipe(res);
    return true;
  } catch {
    return false;
  }
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, dataDir: DATA_DIR, authRequired: AUTH_ENABLED });
  }

  // === Auth Endpoints ===
  if (pathname === '/api/auth/status' && method === 'GET') {
    return sendJson(res, 200, {
      authRequired: AUTH_ENABLED,
      authenticated: isAuthenticated(req),
    });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    if (!AUTH_ENABLED) {
      return sendJson(res, 200, { ok: true, authRequired: false });
    }
    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      return sendJson(res, 429, { error: 'Too many failed attempts. Please wait 10 minutes.' });
    }
    const buf = await readBodyBuffer(req, 8192);
    let body = {};
    try {
      body = JSON.parse(buf.toString('utf-8'));
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON' });
    }
    if (!checkPasswordMatch(body.password)) {
      recordFailedLogin(ip);
      return sendJson(res, 401, { error: 'Incorrect password' });
    }
    failedLogins.delete(ip);
    const expiresMs = Date.now() + SESSION_MAX_AGE_SEC * 1000;
    const token = signSessionToken(expiresMs);
    return sendJson(
      res,
      200,
      { ok: true, authenticated: true },
      { 'Set-Cookie': buildCookieHeader(req, token, SESSION_MAX_AGE_SEC) }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': buildCookieHeader(req, '', 0) }
    );
  }

  // Enforce authentication for all other /api/* endpoints when APP_PASSWORD is set
  if (!isAuthenticated(req)) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  // GET /api/projects
  if (pathname === '/api/projects' && method === 'GET') {
    const projects = await listProjects();
    return sendJson(res, 200, { projects });
  }

  // POST /api/projects
  if (pathname === '/api/projects' && method === 'POST') {
    const buf = await readBodyBuffer(req, MAX_JSON_BYTES);
    const payload = JSON.parse(buf.toString('utf-8'));
    const id = isSafeSegment(payload.id)
      ? payload.id
      : `proj-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const dir = projectPath(id);
    await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
    await fs.mkdir(path.join(dir, 'fonts'), { recursive: true });
    const now = new Date().toISOString();
    const project = {
      ...payload,
      id,
      version: 1,
      updatedAt: now,
    };
    await fs.writeFile(path.join(dir, 'project.json'), JSON.stringify(project, null, 2), 'utf-8');
    return sendJson(res, 201, project);
  }

  // POST /api/projects/import-backup — stream .manga.zip to disk & restore one entry at a time (low RAM!)
  if (pathname === '/api/projects/import-backup' && method === 'POST') {
    await ensureDirs();
    const tmpZip = path.join(
      DATA_DIR,
      `.tmp-import-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.zip`
    );
    const newId = `proj-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const dir = projectPath(newId);
    const assetsDir = path.join(dir, 'assets');
    const fontsDir = path.join(dir, 'fonts');

    try {
      await streamRequestToFile(req, tmpZip, MAX_BACKUP_BYTES);
      await fs.mkdir(assetsDir, { recursive: true });
      await fs.mkdir(fontsDir, { recursive: true });

      let projectJsonText = null;
      try {
        await extractZipFromFile(tmpZip, async (entryName, data) => {
          if (entryName === 'project.json' || entryName.endsWith('/project.json')) {
            projectJsonText = data.toString('utf-8');
            return;
          }
          const normalized = entryName.replace(/^[^/]+\/(?=(assets|fonts)\/)/, '');
          if (normalized.startsWith('assets/')) {
            const fname = normalized.slice('assets/'.length);
            if (isSafeSegment(fname)) {
              await fs.writeFile(path.join(assetsDir, fname), data);
            }
          } else if (normalized.startsWith('fonts/')) {
            const fname = normalized.slice('fonts/'.length);
            if (isSafeSegment(fname)) {
              await fs.writeFile(path.join(fontsDir, fname), data);
            }
          }
        });
      } catch {
        await fs.rm(dir, { recursive: true, force: true });
        return sendJson(res, 400, { error: 'Invalid or corrupted .manga.zip backup file' });
      }

      if (!projectJsonText) {
        await fs.rm(dir, { recursive: true, force: true });
        return sendJson(res, 400, { error: 'Backup ZIP does not contain project.json' });
      }

      let parsed;
      try {
        parsed = JSON.parse(projectJsonText);
      } catch {
        await fs.rm(dir, { recursive: true, force: true });
        return sendJson(res, 400, { error: 'Invalid project.json inside backup' });
      }

      const oldId = typeof parsed.id === 'string' ? parsed.id : '';
      let rewritten = parsed;
      if (oldId) {
        const oldPrefix = `/api/projects/${oldId}/`;
        const newPrefix = `/api/projects/${newId}/`;
        rewritten = JSON.parse(JSON.stringify(parsed).split(oldPrefix).join(newPrefix));
      }

      const restored = {
        ...rewritten,
        id: newId,
        version: 1,
        updatedAt: new Date().toISOString(),
      };
      await fs.writeFile(path.join(dir, 'project.json'), JSON.stringify(restored, null, 2), 'utf-8');
      return sendJson(res, 201, restored);
    } finally {
      await fs.rm(tmpZip, { force: true }).catch(() => {});
    }
  }

  // Match /api/projects/:id...
  const parts = pathname.split('/').filter(Boolean); // ['api', 'projects', id, ...]
  if (parts[0] === 'api' && parts[1] === 'projects' && parts[2]) {
    const id = parts[2];
    if (!isSafeSegment(id)) {
      return sendJson(res, 400, { error: 'Invalid project id' });
    }
    const dir = projectPath(id);
    const jsonFile = path.join(dir, 'project.json');

    // /api/projects/:id
    if (parts.length === 3) {
      if (method === 'GET') {
        try {
          const raw = await fs.readFile(jsonFile, 'utf-8');
          return sendJson(res, 200, JSON.parse(raw));
        } catch {
          return sendJson(res, 404, { error: 'Project not found' });
        }
      }

      if (method === 'PUT') {
        const buf = await readBodyBuffer(req, MAX_JSON_BYTES);
        const incoming = JSON.parse(buf.toString('utf-8'));
        const force = urlObj.searchParams.get('force') === 'true';

        let currentVersion = 0;
        try {
          const existingRaw = await fs.readFile(jsonFile, 'utf-8');
          const existing = JSON.parse(existingRaw);
          currentVersion = Number(existing.version || 1);
        } catch {
          await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
          await fs.mkdir(path.join(dir, 'fonts'), { recursive: true });
        }

        const expectedVersion = Number(incoming.version || 0);
        if (!force && currentVersion > 0 && expectedVersion > 0 && expectedVersion < currentVersion) {
          return sendJson(res, 409, {
            error: 'Version conflict: project was updated elsewhere',
            serverVersion: currentVersion,
          });
        }

        const nextVersion = currentVersion + 1;
        const updatedAt = new Date().toISOString();
        const saved = {
          ...incoming,
          id,
          version: nextVersion,
          updatedAt,
        };
        const tmpFile = `${jsonFile}.tmp`;
        await fs.writeFile(tmpFile, JSON.stringify(saved, null, 2), 'utf-8');
        await fs.rename(tmpFile, jsonFile);
        return sendJson(res, 200, { version: nextVersion, updatedAt });
      }

      if (method === 'DELETE') {
        await fs.rm(dir, { recursive: true, force: true });
        return sendJson(res, 200, { deleted: true });
      }
    }

    // GET /api/projects/:id/backup — stream full .manga.zip one file at a time (low RAM on RPi 2B!)
    if (parts[3] === 'backup' && parts.length === 4 && method === 'GET') {
      let projectName = id;
      try {
        const rawText = await fs.readFile(jsonFile, 'utf-8');
        const parsed = JSON.parse(rawText);
        if (parsed.name) projectName = parsed.name;
      } catch {
        return sendJson(res, 404, { error: 'Project not found' });
      }

      const fileEntries = [{ name: 'project.json', filePath: jsonFile }];
      for (const sub of ['assets', 'fonts']) {
        const subDir = path.join(dir, sub);
        try {
          const files = await fs.readdir(subDir);
          for (const fname of files) {
            if (!isSafeSegment(fname)) continue;
            const full = path.join(subDir, fname);
            const stat = await fs.stat(full);
            if (!stat.isFile()) continue;
            fileEntries.push({ name: `${sub}/${fname}`, filePath: full });
          }
        } catch {
          // ignore missing subdir
        }
      }

      const safeName =
        String(projectName)
          .replace(/[^a-zA-Z0-9._-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 60) || id;

      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeName}.manga.zip"`,
        'Cache-Control': 'no-store',
      });
      await streamZipToResponse(res, fileEntries);
      return;
    }

    // /api/projects/:id/assets
    if (parts[3] === 'assets' && parts.length === 4 && method === 'POST') {
      const buf = await readBodyBuffer(req, MAX_UPLOAD_BYTES);
      const origName = decodeURIComponent(String(req.headers['x-filename'] || 'image.png'));
      const rawExt = path.extname(origName).toLowerCase();
      const ext = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(rawExt) ? rawExt : '.png';
      const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
      const filename = `${hash}${ext}`;
      const assetsDir = path.join(dir, 'assets');
      await fs.mkdir(assetsDir, { recursive: true });
      const target = path.join(assetsDir, filename);
      if (!existsSync(target)) {
        await fs.writeFile(target, buf);
      }
      return sendJson(res, 201, {
        filename,
        originalName: origName,
        url: `/api/projects/${id}/assets/${filename}`,
      });
    }

    // GET /api/projects/:id/assets/:filename
    if (parts[3] === 'assets' && parts.length === 5 && method === 'GET') {
      const filename = parts[4];
      if (!isSafeSegment(filename)) return sendJson(res, 400, { error: 'Invalid filename' });
      const ok = await serveFile(res, path.join(dir, 'assets', filename), true);
      if (!ok) return sendJson(res, 404, { error: 'Asset not found' });
      return;
    }

    // /api/projects/:id/fonts
    if (parts[3] === 'fonts' && parts.length === 4 && method === 'POST') {
      const buf = await readBodyBuffer(req, MAX_UPLOAD_BYTES);
      const origName = decodeURIComponent(String(req.headers['x-filename'] || 'custom.ttf'));
      const rawExt = path.extname(origName).toLowerCase();
      const ext = ['.ttf', '.otf', '.woff', '.woff2'].includes(rawExt) ? rawExt : '.ttf';
      const base = path.basename(origName, rawExt).replace(/[^a-zA-Z0-9_-]/g, '_') || 'font';
      const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
      const filename = `${base}-${hash}${ext}`;
      const fontsDir = path.join(dir, 'fonts');
      await fs.mkdir(fontsDir, { recursive: true });
      await fs.writeFile(path.join(fontsDir, filename), buf);
      return sendJson(res, 201, {
        filename,
        originalName: origName,
        url: `/api/projects/${id}/fonts/${filename}`,
      });
    }

    // GET /api/projects/:id/fonts/:filename
    if (parts[3] === 'fonts' && parts.length === 5 && method === 'GET') {
      const filename = parts[4];
      if (!isSafeSegment(filename)) return sendJson(res, 400, { error: 'Invalid filename' });
      const ok = await serveFile(res, path.join(dir, 'fonts', filename), true);
      if (!ok) return sendJson(res, 404, { error: 'Font not found' });
      return;
    }

    // POST /api/projects/:id/merge-pages
    if (parts[3] === 'merge-pages' && parts.length === 4 && method === 'POST') {
      const buf = await readBodyBuffer(req, MAX_JSON_BYTES);
      const { sourceProjectId } = JSON.parse(buf.toString('utf-8'));
      if (!isSafeSegment(sourceProjectId)) return sendJson(res, 400, { error: 'Invalid source project id' });

      const srcDir = projectPath(sourceProjectId);
      const srcProject = JSON.parse(await fs.readFile(path.join(srcDir, 'project.json'), 'utf-8'));
      const destProject = JSON.parse(await fs.readFile(jsonFile, 'utf-8'));

      for (const sub of ['assets', 'fonts']) {
        const fromSub = path.join(srcDir, sub);
        const toSub = path.join(dir, sub);
        await fs.mkdir(toSub, { recursive: true });
        try {
          const files = await fs.readdir(fromSub);
          for (const f of files) {
            if (!isSafeSegment(f)) continue;
            const destFile = path.join(toSub, f);
            if (!existsSync(destFile)) {
              await fs.copyFile(path.join(fromSub, f), destFile);
            }
          }
        } catch {
          // ignore missing subdir
        }
      }

      const srcPrefix = `/api/projects/${sourceProjectId}/`;
      const destPrefix = `/api/projects/${id}/`;
      const rewriteUrls = (obj) => JSON.parse(JSON.stringify(obj).split(srcPrefix).join(destPrefix));

      const importedPages = rewriteUrls(srcProject.pages || []).map((p, idx) => ({
        ...p,
        id: `page-${Date.now()}-${idx}-${crypto.randomBytes(2).toString('hex')}`,
      }));

      const existingFontFiles = new Set((destProject.customFonts || []).map((f) => f.filename));
      const importedFonts = rewriteUrls(srcProject.customFonts || []).filter(
        (f) => !existingFontFiles.has(f.filename)
      );

      const updated = {
        ...destProject,
        pages: [...(destProject.pages || []), ...importedPages],
        customFonts: [...(destProject.customFonts || []), ...importedFonts],
        version: Number(destProject.version || 1) + 1,
        updatedAt: new Date().toISOString(),
      };
      await fs.writeFile(jsonFile, JSON.stringify(updated, null, 2), 'utf-8');
      return sendJson(res, 200, updated);
    }
  }

  return sendJson(res, 404, { error: 'API route not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }

    if (existsSync(DIST_DIR)) {
      const reqPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(DIST_DIR, safePath);
      if (fullPath.startsWith(DIST_DIR)) {
        const served = await serveFile(res, fullPath, reqPath.startsWith('/assets/'));
        if (served) return;
      }
      const servedIndex = await serveFile(res, path.join(DIST_DIR, 'index.html'), false);
      if (servedIndex) return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Manga Studio API server is running. Start the Vite dev client or run `npm run build` first.');
  } catch (err) {
    if (err && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { error: 'File too large' });
      return;
    }
    console.error('[server error]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: 'Internal server error' });
    }
  }
});

// Allow long-running streaming backup uploads/downloads on slow connections
server.requestTimeout = 0;

await ensureDirs();
server.listen(PORT, HOST, () => {
  console.log(`Manga Studio server listening at http://${HOST}:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}`);
  console.log(`Password lock: ${AUTH_ENABLED ? 'ENABLED (30-day signed cookie)' : 'disabled (set APP_PASSWORD to enable)'}`);
});
