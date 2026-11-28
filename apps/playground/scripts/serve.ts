/**
 * A local static server for the playground (D25.9). It serves only the page,
 * the playground's own build, the built output of the packages the page needs
 * and the bundle of the Player's container reader (D79.7), the runtime build
 * artifact, and the media `scripts/media.ts` makes into a
 * directory Git ignores (D32.10) — nothing else in the repository, and never a
 * path outside those directories.
 *
 *   node --run build && node --experimental-strip-types apps/playground/scripts/serve.ts
 */
import { readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** Where `scripts/media.ts` writes the playground's media; `.kadrion-cache/` is ignored by Git. */
export const MEDIA_DIRECTORY = '.kadrion-cache/playground-media';

/** URL prefix → directory under the repository root. */
export const ROUTES: Readonly<Record<string, string>> = {
  '/app/': 'apps/playground/dist',
  '/pkg/ai-sdk/': 'packages/ai-sdk/dist',
  '/pkg/editor-sdk/': 'packages/editor-sdk/dist',
  '/pkg/editor-session/': 'packages/editor-session/dist',
  '/pkg/player/': 'packages/player/dist',
  '/pkg/renderer-dom/': 'packages/renderer-dom/dist',
  '/pkg/runtime/': 'packages/runtime/dist',
  '/pkg/schema/': 'packages/schema/dist',
  '/pkg/test-fixtures/': 'packages/test-fixtures/dist',
  // The Player's container reader, its installed bundle (D79.7).
  '/vendor/mediabunny/': 'packages/player/node_modules/mediabunny/dist/bundles',
  '/media/': MEDIA_DIRECTORY,
};

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
};

/**
 * The page's own policy. The render page is a `srcdoc` of this page and
 * inherits it, so it must admit inline script and style and `data:` images
 * (D23.6, D25.2), `data:` fonts for the fonts of Custom HTML (D78), and
 * `data:` scripts for its script assets (D94.3); `connect-src 'self'` lets
 * the page fetch the artifact.
 */
export const PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline' data:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  'font-src data:',
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** The file for a request path, or `null` for anything that is not served. */
export function resolveRequest(pathname: string): string | null {
  if (pathname === '/') return join(repoRoot, 'apps', 'playground', 'index.html');
  for (const [prefix, directory] of Object.entries(ROUTES)) {
    if (!pathname.startsWith(prefix)) continue;
    const rest = pathname.slice(prefix.length);
    if (rest === '' || rest.includes('\\') || rest.split('/').includes('..')) return null;
    const base = join(repoRoot, ...directory.split('/'));
    const file = normalize(join(base, ...rest.split('/')));
    if (!file.startsWith(base + sep)) return null;
    if (!(extname(file) in TYPES)) return null;
    return file;
  }
  return null;
}

/** The server of the page, not yet listening; the showcase test runs this one (D32.10). */
export function createPlaygroundServer(): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const file = request.method === 'GET' ? resolveRequest(url.pathname) : null;
    if (file === null || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    response
      .writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'content-security-policy': PAGE_POLICY,
        'cache-control': 'no-store',
      })
      .end(readFileSync(file));
  });
}

function serve(port: number): void {
  createPlaygroundServer().listen(port, '127.0.0.1', () => {
    console.log(`Kadrion playground on http://127.0.0.1:${String(port)}/`);
  });
}

const invokedPath = process.argv[1];
if (
  invokedPath !== undefined &&
  normalize(invokedPath).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
) {
  serve(Number(process.env.PORT ?? '4520'));
}
