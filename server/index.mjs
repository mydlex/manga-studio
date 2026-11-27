import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data'));
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';

const MAX_JSON_BYTES = 25 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;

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

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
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
    return sendJson(res, 200, { ok: true, dataDir: DATA_DIR });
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
    const id = isSafeSegment(payload.id) ? payload.id : `proj-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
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

    // POST /api/projects/:id/merge-pages (combine pages from another project, e.g., teammate's half)
    if (parts[3] === 'merge-pages' && parts.length === 4 && method === 'POST') {
      const buf = await readBodyBuffer(req, MAX_JSON_BYTES);
      const { sourceProjectId } = JSON.parse(buf.toString('utf-8'));
      if (!isSafeSegment(sourceProjectId)) return sendJson(res, 400, { error: 'Invalid source project id' });

      const srcDir = projectPath(sourceProjectId);
      const srcProject = JSON.parse(await fs.readFile(path.join(srcDir, 'project.json'), 'utf-8'));
      const destProject = JSON.parse(await fs.readFile(jsonFile, 'utf-8'));

      // Copy assets & fonts from source into destination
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
      const importedFonts = rewriteUrls(srcProject.customFonts || []).filter((f) => !existingFontFiles.has(f.filename));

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

    // Serve built frontend in production (dist/)
    if (existsSync(DIST_DIR)) {
      const reqPath = urlObj.pathname === '/' ? '/index.html' : urlObj.pathname;
      const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      const fullPath = path.join(DIST_DIR, safePath);
      if (fullPath.startsWith(DIST_DIR)) {
        const served = await serveFile(res, fullPath, reqPath.startsWith('/assets/'));
        if (served) return;
      }
      // SPA fallback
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

await ensureDirs();
server.listen(PORT, HOST, () => {
  console.log(`Manga Studio server listening at http://${HOST}:${PORT}`);
  console.log(`Data directory: ${DATA_DIR}`);
});
