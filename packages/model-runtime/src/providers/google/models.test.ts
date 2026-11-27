// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { LobeGoogleAI } from './index';

afterEach(() => vi.unstubAllGlobals());

it('reads all Google catalog pages before returning a snapshot', async () => {
  const fetch = vi
    .fn<(url: string) => Promise<Response>>()
    .mockResolvedValueOnce(
      Response.json({ models: [{ name: 'models/gemini-first' }], nextPageToken: 'page/2' }),
    )
    .mockResolvedValueOnce(Response.json({ models: [{ name: 'models/gemini-second' }] }));
  vi.stubGlobal('fetch', fetch);

  const models = await new LobeGoogleAI({ apiKey: 'test-key' }).models({ requireComplete: true });
  expect(models.map(({ id }) => id)).toEqual(['gemini-first', 'gemini-second']);
  expect(new URL(fetch.mock.calls[1][0]).searchParams.get('pageToken')).toBe('page/2');
});

it('falls back to model-bank context window when Google endpoint omits token limits', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(
      Response.json({
        models: [
          { displayName: 'Gemini 4 Neon', name: 'models/ai-studio/gemini-4-neon' },
          {
            displayName: 'DeepSeek V4.1 Flash 1017',
            name: 'models/fastai/deepseek-v4.1-flash-1017',
          },
        ],
      }),
    ),
  );

  const models = await new LobeGoogleAI({ apiKey: 'test-key' }).models();
  expect(models[0]).toMatchObject({
    contextWindowTokens: 1_048_576,
    id: 'ai-studio/gemini-4-neon',
  });
  expect(models[1]).toMatchObject({
    contextWindowTokens: 1_000_000,
    id: 'fastai/deepseek-v4.1-flash-1017',
    vision: true,
  });
});

it('enriches Magpie Gemini catalog metadata without changing the set of IDs', async () => {
  const id = 'ai-studio/gemini-4-neon';
  const fetch = vi
    .fn<(url: string, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(
      Response.json({
        models: [
          { description: 'Gemini 4 Neon via magpie', name: `models/${id}` },
          { description: 'Regular model', name: 'models/regular' },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        data: [
          {
            context_length: 500_000,
            created_at: '2025-01-01T00:00:00Z',
            id,
            magpie_label: 'Gemini 4 Neon · Google AI Studio',
            max_output_tokens: 32_768,
            modalities: { input: ['text'] },
            pricing: { prompt: '0.000003' },
            reasoning: false,
            reasoning_levels: [],
          },
          { id: 'gateway-only-model', magpie_label: 'Gateway-only model' },
          { id: 'regular', kind: 'image', magpie_label: 'Unrelated image' },
        ],
      }),
    );
  vi.stubGlobal('fetch', fetch);

  const runtime = new LobeGoogleAI({ apiKey: 'test-key', baseURL: 'https://gateway.example' });
  const models = await runtime.models();
  expect(models.map(({ id }) => id)).toEqual([id, 'regular']);
  expect(models[1]).toMatchObject({ description: 'Regular model', type: 'chat' });
  expect(models[0]).toMatchObject({
    contextWindowTokens: 500_000,
    id,
    maxOutput: 32_768,
    pricing: { units: [expect.objectContaining({ name: 'textInput', rate: 3 })] },
    reasoning: false,
    releasedAt: '2026-11-18',
    vision: false,
  });
  expect(fetch.mock.calls[1]).toEqual([
    'https://gateway.example/v1/models',
    expect.objectContaining({ redirect: 'error' }),
  ]);
});

it('keeps Gemini fields when the matching Magpie row does not provide them', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          models: [
            { description: 'Route via magpie', name: 'models/route', outputTokenLimit: 8192 },
          ],
        }),
      )
      .mockResolvedValueOnce(Response.json({ data: [{ id: 'route', magpie_label: 'Route' }] })),
  );
  const [result] = await new LobeGoogleAI({ apiKey: 'test-key' }).models();
  expect(result).toMatchObject({ description: 'Route via magpie', maxOutput: 8192 });
});

it('rejects an incomplete Magpie metadata snapshot before syncing the Google catalog', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ models: [{ description: 'Route via magpie', name: 'models/route' }] }),
      )
      .mockResolvedValueOnce(Response.json({ data: [] })),
  );
  await expect(
    new LobeGoogleAI({ apiKey: 'test-key' }).models({ requireComplete: true }),
  ).rejects.toThrow('Incomplete Magpie model metadata');
});

it('rejects a Google catalog if the next page cannot be fetched', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ models: [], nextPageToken: 'next' }))
      .mockResolvedValueOnce(new Response(null, { status: 503 })),
  );
  await expect(
    new LobeGoogleAI({ apiKey: 'test-key' }).models({ requireComplete: true }),
  ).rejects.toThrow('503');
});

it('aborts Google catalog pagination when the page limit is exceeded', async () => {
  let page = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      page += 1;
      return Response.json({ models: [], nextPageToken: `token-${page}` });
    }),
  );
  await expect(
    new LobeGoogleAI({ apiKey: 'test-key' }).models({ requireComplete: true }),
  ).rejects.toThrow('Google model catalog exceeded page limit');
  expect(page).toBe(100);
});
