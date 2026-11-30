import { clearSessionCookie } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestPost: PageHandler = async ({ request }) => {
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  headers.append('set-cookie', clearSessionCookie(request));
  return new Response(JSON.stringify({ ok: true }), { headers });
};
