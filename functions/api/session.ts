import { isAiConfigured, isAuthConfigured, isAuthenticated, json } from '../_shared';
import type { PageHandler } from '../_shared';

export const onRequestGet: PageHandler = async ({ request, env }) => json({
  authenticated: await isAuthenticated(request, env),
  setupRequired: !isAuthConfigured(env),
  // Lets the client hide translation and assistant controls entirely rather than
  // offering buttons that can only fail, and stops the scroll-driven title
  // translation from firing a request per screenful into a 503.
  aiConfigured: await isAiConfigured(env),
});
