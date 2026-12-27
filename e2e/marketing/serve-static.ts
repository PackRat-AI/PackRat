#!/usr/bin/env bun
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv: string[]): { dir: string; port: number } {
  let dir = '';
  let port = 4173;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--dir' && next) {
      dir = path.resolve(next);
      i += 1;
    } else if (arg === '--port' && next) {
      port = Number(next);
      i += 1;
    }
  }
  if (!dir) {
    throw new Error('Usage: bun serve-static.ts --dir <outDir> --port <port>');
  }
  return { dir, port };
}

const MIME_OVERRIDES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const LEADING_SLASHES = /^\/+/;

function resolveFile(rootDir: string, rawPathname: string): string | null {
  const cleanPath = rawPathname.replace(LEADING_SLASHES, '');
  const candidates =
    cleanPath === ''
      ? ['index.html']
      : [cleanPath, `${cleanPath}.html`, path.join(cleanPath, 'index.html')];

  for (const rel of candidates) {
    const candidate = path.resolve(rootDir, rel);
    if (!candidate.startsWith(rootDir)) continue;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

const { dir, port } = parseArgs(Bun.argv.slice(2));

const server = Bun.serve({
  port,
  hostname: '127.0.0.1',
  fetch(req) {
    const url = new URL(req.url);
    const pathname = decodeURIComponent(url.pathname);
    const filePath = resolveFile(dir, pathname);

    if (!filePath) {
      return new Response('Not Found', { status: 404 });
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_OVERRIDES[ext];
    const file = Bun.file(filePath);
    return contentType
      ? new Response(file, { headers: { 'content-type': contentType } })
      : new Response(file);
  },
});

console.log(`Serving ${dir} at http://127.0.0.1:${server.port}`);
