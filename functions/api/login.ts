import { checkReaderCredentials, createSessionCookie, isAuthConfigured, json } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestPost: PageHandler = async ({ request, env }) => {
  if (!isAuthConfigured(env)) {
    return json({ ok: false, error: '阅读器认证尚未配置' }, 503);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: '需要 JSON 请求体' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ ok: false, error: '请求体格式不正确' }, 400);
  const input = body as Record<string, unknown>;
  const username = typeof input.username === 'string' ? input.username : '';
  const password = typeof input.password === 'string' ? input.password : '';
  if (!username || !password) {
    return json({ ok: false, error: '请输入账号和密码' }, 400);
  }
  // One message for both cases — saying which half was wrong tells an attacker
  // whether the account name exists.
  if (!(await checkReaderCredentials(env, username, password))) {
    return json({ ok: false, error: '账号或密码不正确' }, 401);
  }
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  headers.append('set-cookie', await createSessionCookie(env, request));
  return new Response(JSON.stringify({ ok: true }), { headers });
};
