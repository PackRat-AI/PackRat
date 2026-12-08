/**
 * Request handler for share links, mounted as Pages Functions in
 * `functions/p/[[path]].ts` and `functions/packs/[[path]].ts` (packratai.com is
 * a Cloudflare Pages project). It runs only for those paths; every other path
 * is served straight from `out/`.
 *
 * Share links — shared posts (`/p/{publicId}`) and shared packs
 * (`/packs/{id}`) — need per-item Open Graph tags in the server response, since
 * link previews never run JavaScript, and a static export cannot produce them.
 * So the Worker fetches the item, takes the exported shell (`/p` or `/packs`),
 * and rewrites its `<head>` with the item's title and description. The item
 * itself is embedded as JSON for the page to render, so the browser makes no
 * API call of its own: the API does not allow the `packratai.com` origin.
 *
 * Invite links (`/packs/join/{token}`) share the `/packs/` prefix but are not
 * packs: they get their own static page that hands the visitor to the app.
 */
import {
  PACK_INVITE_PREFIX,
  PACK_INVITE_SHELL_PATH,
  PACK_INVITE_TITLE,
  parseInviteToken,
} from '../lib/pack-invite';
import {
  parsePackId,
  SHARED_PACK_DATA_ID,
  sharedPackMetaTags,
  sharedPackTitle,
  sharedPackUrl,
  toSharedPack,
} from '../lib/shared-pack';
import {
  type MetaTag,
  parsePublicId,
  renderJsonScript,
  renderMetaTags,
  SHARED_POST_DATA_ID,
  sharedPostMetaTags,
  sharedPostTitle,
  sharedPostUrl,
  toSharedPost,
} from '../lib/shared-post';

// Minimal shapes of the Workers runtime APIs used here. The landing app's
// TypeScript program is a DOM/Next one, so `@cloudflare/workers-types` is not
// loaded globally.
type AssetsFetcher = { fetch: (request: Request) => Promise<Response> };
type RewriterElement = {
  remove: () => void;
  setInnerContent: (content: string) => void;
  append: (content: string, options: { html: boolean }) => void;
};
type Rewriter = {
  on: (selector: string, handlers: { element: (el: RewriterElement) => void }) => Rewriter;
  transform: (response: Response) => Response;
};
declare const HTMLRewriter: { new (): Rewriter };

export type Env = {
  ASSETS: AssetsFetcher;
  /** API origin, e.g. `https://packrat-api.orange-frost-d665.workers.dev`. */
  PACKRAT_API_URL: string;
};

/** Head tags the static shell inherits from the site layout and the Worker replaces per item. */
const REPLACED_HEAD_TAGS = [
  'meta[name="description"]',
  'meta[property^="og:"]',
  'meta[name^="twitter:"]',
  'link[rel="canonical"]',
];

type Payload<T> = { status: 'ok'; value: T } | { status: 'not-found' } | { status: 'error' };

/** One kind of share link: where it lives, where its data comes from, and how it previews. */
type ShareRoute<T> = {
  /** Path prefix the route owns, e.g. `/p/`. */
  prefix: string;
  /** Exported page that renders this kind of link. */
  shellPath: string;
  /** Key the page reads the item from in the embedded payload, e.g. `post`. */
  payloadKey: string;
  dataId: string;
  parseId: (pathname: string) => string | null;
  apiPath: (id: string) => string;
  narrow: (value: unknown) => T | undefined;
  title: (item: T) => string;
  metaTags: (item: T) => MetaTag[];
  canonicalUrl: (id: string) => string;
  unavailableTitle: string;
  label: string;
};

const postRoute: ShareRoute<NonNullable<ReturnType<typeof toSharedPost>>> = {
  prefix: '/p/',
  shellPath: '/p',
  payloadKey: 'post',
  dataId: SHARED_POST_DATA_ID,
  parseId: parsePublicId,
  apiPath: (id) => `/api/feed/public/${id}`,
  narrow: toSharedPost,
  title: sharedPostTitle,
  metaTags: sharedPostMetaTags,
  canonicalUrl: sharedPostUrl,
  unavailableTitle: 'Post not available | PackRat',
  label: 'shared post',
};

const packRoute: ShareRoute<NonNullable<ReturnType<typeof toSharedPack>>> = {
  prefix: '/packs/',
  shellPath: '/packs',
  payloadKey: 'pack',
  dataId: SHARED_PACK_DATA_ID,
  parseId: parsePackId,
  apiPath: (id) => `/api/packs/public/${id}`,
  narrow: toSharedPack,
  title: sharedPackTitle,
  metaTags: sharedPackMetaTags,
  canonicalUrl: sharedPackUrl,
  unavailableTitle: 'Pack not available | PackRat',
  label: 'shared pack',
};

async function fetchItem<T>({
  env,
  route,
  id,
}: {
  env: Env;
  route: ShareRoute<T>;
  id: string;
}): Promise<Payload<T>> {
  try {
    const response = await fetch(`${env.PACKRAT_API_URL}${route.apiPath(id)}`, {
      headers: { Accept: 'application/json' },
    });
    if (response.status === 404) return { status: 'not-found' };
    if (!response.ok) {
      console.error(`${route.label} ${id}: API responded ${response.status}`);
      return { status: 'error' };
    }
    const value = route.narrow(await response.json());
    if (!value) {
      console.error(`${route.label} ${id}: unexpected API response shape`);
      return { status: 'error' };
    }
    return { status: 'ok', value };
  } catch (error) {
    console.error(`${route.label} ${id}: API request failed`, error);
    return { status: 'error' };
  }
}

function statusFor(payload: Payload<unknown>): number {
  if (payload.status === 'not-found') return 404;
  if (payload.status === 'error') return 503;
  return 200;
}

export function rewriteShell<T>({
  shell,
  route,
  id,
  payload,
}: {
  shell: Response;
  route: ShareRoute<T>;
  id: string | null;
  payload: Payload<T>;
}): Response {
  let rewriter = new HTMLRewriter();
  if (payload.status === 'ok' && id) {
    const item = payload.value;
    for (const selector of REPLACED_HEAD_TAGS) {
      rewriter = rewriter.on(selector, { element: (el) => el.remove() });
    }
    rewriter = rewriter
      .on('title', { element: (el) => el.setInnerContent(route.title(item)) })
      .on('head', {
        element: (el) =>
          el.append(
            `${renderMetaTags(route.metaTags(item))}<link rel="canonical" href="${route.canonicalUrl(id)}">`,
            { html: true },
          ),
      });
  } else {
    rewriter = rewriter.on('title', {
      element: (el) => el.setInnerContent(route.unavailableTitle),
    });
  }
  // The page reads `{ status, post }` or `{ status, pack }`.
  const pagePayload =
    payload.status === 'ok' ? { status: 'ok', [route.payloadKey]: payload.value } : payload;
  rewriter = rewriter.on('body', {
    element: (el) =>
      el.append(renderJsonScript({ id: route.dataId, value: pagePayload }), { html: true }),
  });

  const headers = new Headers(shell.headers);
  // The body no longer matches the asset's validators, and a removed or
  // privated item must stop previewing promptly.
  headers.delete('ETag');
  headers.set('Cache-Control', 'public, max-age=60');
  return new Response(rewriter.transform(shell).body, { status: statusFor(payload), headers });
}

async function serve<T>({
  request,
  env,
  route,
}: {
  request: Request;
  env: Env;
  route: ShareRoute<T>;
}): Promise<Response> {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new Request(new URL(route.shellPath, url), request));
  if (!shell.ok) return shell;

  const id = route.parseId(url.pathname);
  const payload: Payload<T> = id ? await fetchItem({ env, route, id }) : { status: 'not-found' };
  return rewriteShell({ shell, route, id, payload });
}

/**
 * An invite link (`/packs/join/{token}`) opened in a browser. Joining happens in the app, so the
 * page only needs its static shell: no API call, and nothing about the pack is revealed.
 */
async function serveInvite({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const url = new URL(request.url);
  const shell = await env.ASSETS.fetch(new Request(new URL(PACK_INVITE_SHELL_PATH, url), request));
  if (!shell.ok) return shell;
  const rewritten = new HTMLRewriter()
    .on('title', { element: (el) => el.setInnerContent(PACK_INVITE_TITLE) })
    .transform(shell);
  const headers = new Headers(shell.headers);
  headers.delete('ETag');
  headers.set('Cache-Control', 'public, max-age=300');
  const status = parseInviteToken(url.pathname) ? 200 : 404;
  return new Response(rewritten.body, { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(PACK_INVITE_PREFIX)) return serveInvite({ request, env });
    if (pathname.startsWith(postRoute.prefix)) return serve({ request, env, route: postRoute });
    if (pathname.startsWith(packRoute.prefix)) return serve({ request, env, route: packRoute });
    return env.ASSETS.fetch(request);
  },
};
