import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

// Compile only these pure modules, without a Worker runtime or real AI requests.
function moduleUrl(path, imports = {}) {
  let source = readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const [from, to] of Object.entries(imports)) source = source.replaceAll(`'${from}'`, `'${to}'`);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
}
const sharedUrl = moduleUrl('../functions/_shared.ts');
const { callAi, isAiConfigured, getSettings, encryptAiApiKey, AiUnavailableError, WORKERS_AI_MODEL } = await import(sharedUrl);
const { translateSegments, translateTitles } = await import(moduleUrl('../functions/_translate.ts', { './_shared': sharedUrl }));
const messages = [{ role: 'system', content: 'Translate accurately' }, { role: 'user', content: 'Hello' }];
const completion = (content, finish_reason = 'stop') => ({ choices: [{ finish_reason, message: { content } }] });
const external = { AI_PROVIDER: 'openai', AI_BASE_URL: 'https://example.test/v1/', AI_MODEL: 'external-model', AI_API_KEY: 'test-key' };

test('Gemma binding needs no API key or database and overrides old credentials', async (t) => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('External API must not be called'); });
  const env = { ...external, AI_PROVIDER: 'workers-ai', AI: { async run(model, input) {
    assert.equal(model, WORKERS_AI_MODEL);
    assert.deepEqual(input.messages, messages);
    assert.equal(input.stream, false);
    assert.equal(input.chat_template_kwargs.enable_thinking, false);
    assert.equal(input.max_completion_tokens, 16384);
    return completion('  你好  ');
  } } };
  assert.equal(await callAi(env, messages), '你好');
  assert.equal(await isAiConfigured(env), true);
  const settings = await getSettings(env);
  assert.equal(settings.aiProvider, 'workers-ai');
  assert.equal(settings.aiActiveModel, WORKERS_AI_MODEL);
  assert.equal(settings.aiConfigured, true);
  assert.equal('apiKey' in settings, false);
});

test('AI binding alone selects Workers AI', async () => {
  const env = { AI: { async run() { return completion('hello'); } } };
  assert.equal(await isAiConfigured(env), true);
  assert.equal(await callAi(env, messages), 'hello');
});

test('missing native binding stays unavailable despite old external credentials', async () => {
  const env = { ...external, AI_PROVIDER: 'workers-ai' };
  assert.equal(await isAiConfigured(env), false);
  assert.equal((await getSettings(env)).aiConfigured, false);
  await assert.rejects(callAi(env, messages), AiUnavailableError);
});

test('native service errors propagate without falling back to another provider', async (t) => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected fallback'); });
  const env = { ...external, AI_PROVIDER: 'workers-ai', AI: { async run() { throw new Error('AI quota exceeded'); } } };
  await assert.rejects(callAi(env, messages), /AI quota exceeded/);
});

test('empty or truncated results are rejected instead of being saved as translations', async () => {
  for (const [payload, error] of [[completion(''), /没有返回文本/], [completion('partial', 'length'), /长度上限/], [completion('blocked', 'content_filter'), /未能返回/]]) {
    await assert.rejects(callAi({ AI: { async run() { return payload; } } }, messages), error);
  }
});

test('explicit OpenAI mode still calls the configured endpoint with credentials', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://example.test/v1/chat/completions');
    assert.equal(init.headers.authorization, 'Bearer test-key');
    assert.equal(JSON.parse(init.body).model, 'external-model');
    return Response.json(completion([{ type: 'text', text: '你好' }]));
  });
  const env = { ...external, AI: { async run() { throw new Error('Must not call native binding'); } } };
  assert.equal(await callAi(env, messages), '你好');
  assert.equal((await getSettings(env)).aiProvider, 'openai');
});

test('legacy encrypted key remains usable in OpenAI mode', async (t) => {
  const ciphertext = await encryptAiApiKey('saved-key', 'test-session-secret');
  const row = { ai_base_url: 'https://saved.test/v1', ai_model: 'saved-model', ai_api_key_ciphertext: ciphertext };
  const env = { AI_PROVIDER: 'openai', SESSION_SECRET: 'test-session-secret', DB: { prepare() { return { async first() { return row; } }; } } };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://saved.test/v1/chat/completions');
    assert.equal(init.headers.authorization, 'Bearer saved-key');
    return Response.json(completion('saved provider response'));
  });
  assert.equal(await callAi(env, messages), 'saved provider response');
});

test('numbered paragraph translation and title batching use the native provider', async () => {
  const env = { AI: { async run() { return completion('[[1]] 第一段\n\n[[2]] 第二段'); } } };
  const result = await translateSegments(env, ['First paragraph', 'Second paragraph'], 'zh-CN');
  assert.deepEqual(result, { segments: ['第一段', '第二段'], aligned: true });
  const titles = await translateTitles(env, [{ id: 'a', title: 'First' }, { id: 'b', title: 'Second' }], 'zh-CN');
  assert.deepEqual([...titles], [['a', '第一段'], ['b', '第二段']]);
});

test('incomplete paragraph numbering still falls back to a block translation', async () => {
  let calls = 0;
  const env = { AI: { async run() { return completion(++calls === 1 ? '[[1]] 不完整' : '整块翻译'); } } };
  const result = await translateSegments(env, ['First', 'Second'], 'zh-CN');
  assert.deepEqual(result, { segments: ['整块翻译'], aligned: false });
  assert.equal(calls, 2);
});
