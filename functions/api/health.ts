import { isAiConfigured, json } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestGet: PageHandler = async ({ env }) => json({
  ok: true,
  service: 'readerss',
  database: Boolean(env.DB),
  ai: await isAiConfigured(env),
});
