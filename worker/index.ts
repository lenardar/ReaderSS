import { json } from '../functions/_shared';
import type { Env as AppEnv, PageContext, PageHandler } from '../functions/_shared';

import { onRequestPost as assistantPost } from '../functions/api/assistant';
import { onRequestGet as articleGet } from '../functions/api/articles/[id]';
import { onRequestPost as articleStatePost } from '../functions/api/articles/[id]/state';
import { onRequestGet as articlesGet } from '../functions/api/articles';
import { onRequestDelete as feedsDelete, onRequestGet as feedsGet, onRequestPatch as feedsPatch, onRequestPost as feedsPost } from '../functions/api/feeds';
import { onRequestGet as healthGet } from '../functions/api/health';
import { onRequestPost as loginPost } from '../functions/api/login';
import { onRequestPost as logoutPost } from '../functions/api/logout';
import { onRequestPost as markReadPost } from '../functions/api/mark-read';
import { onRequestPost as refreshPost } from '../functions/api/refresh';
import { onRequestGet as sessionGet } from '../functions/api/session';
import { onRequestGet as settingsGet, onRequestPut as settingsPut } from '../functions/api/settings';
import { onRequestPost as translatePost } from '../functions/api/translate';
import { onRequestPost as translateTitlesPost } from '../functions/api/translate-titles';

type WorkerEnv = AppEnv & Env;
type RouteParams = Record<string, string | undefined>;

interface Route {
  method: string;
  match: (pathname: string) => RouteParams | null;
  handler: PageHandler;
}

function exact(method: string, pathname: string, handler: PageHandler): Route {
  return {
    method,
    match: (candidate) => candidate === pathname ? {} : null,
    handler,
  };
}

function articleRoute(method: string, suffix: '' | '/state', handler: PageHandler): Route {
  const pattern = suffix === ''
    ? /^\/api\/articles\/([^/]+)$/
    : /^\/api\/articles\/([^/]+)\/state$/;
  return {
    method,
    match: (pathname) => {
      const result = pathname.match(pattern);
      if (!result?.[1]) return null;
      try {
        return { id: decodeURIComponent(result[1]) };
      } catch {
        return null;
      }
    },
    handler,
  };
}

const ROUTES: Route[] = [
  exact('GET', '/api/health', healthGet),
  exact('GET', '/api/session', sessionGet),
  exact('POST', '/api/login', loginPost),
  exact('POST', '/api/logout', logoutPost),
  exact('GET', '/api/feeds', feedsGet),
  exact('POST', '/api/feeds', feedsPost),
  exact('PATCH', '/api/feeds', feedsPatch),
  exact('DELETE', '/api/feeds', feedsDelete),
  exact('GET', '/api/articles', articlesGet),
  exact('POST', '/api/mark-read', markReadPost),
  exact('POST', '/api/refresh', refreshPost),
  exact('GET', '/api/settings', settingsGet),
  exact('PUT', '/api/settings', settingsPut),
  exact('POST', '/api/translate', translatePost),
  exact('POST', '/api/translate-titles', translateTitlesPost),
  exact('POST', '/api/assistant', assistantPost),
  articleRoute('POST', '/state', articleStatePost),
  articleRoute('GET', '', articleGet),
];

function normalizePath(pathname: string): string {
  if (pathname.length <= 1) return pathname;
  return pathname.replace(/\/+$/, '');
}

function findRoute(method: string, pathname: string): { route: Route; params: RouteParams } | null {
  for (const route of ROUTES) {
    if (route.method !== method) continue;
    const params = route.match(pathname);
    if (params) return { route, params };
  }
  return null;
}

async function handleApi(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const pathname = normalizePath(url.pathname);
  const found = findRoute(request.method.toUpperCase(), pathname);
  if (!found) return json({ ok: false, error: '接口不存在' }, 404);

  const context: PageContext = {
    request,
    env,
    params: found.params,
    waitUntil: (promise) => ctx.waitUntil(promise),
  };

  try {
    return await found.route.handler(context);
  } catch (error) {
    console.error(JSON.stringify({
      event: 'api_error',
      method: request.method,
      path: pathname,
      error: error instanceof Error ? error.message : String(error),
    }));
    return json({ ok: false, error: '服务器内部错误' }, 500);
  }
}

const worker = {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return handleApi(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<WorkerEnv>;

export default worker;
