// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { LobeReplicateAI } from './index';

const { mockSsrfSafeFetch } = vi.hoisted(() => ({ mockSsrfSafeFetch: vi.fn() }));
vi.mock('@lobechat/ssrf-safe-fetch', () => ({ ssrfSafeFetch: mockSsrfSafeFetch }));

describe('LobeReplicateAI createImage', () => {
  it('releases the unread body when a local reference image fails to download', async () => {
    const cancel = vi.fn();
    mockSsrfSafeFetch.mockResolvedValue(
      new Response(new ReadableStream({ cancel, pull: () => new Promise(() => {}) }), {
        status: 502,
      }),
    );
    const runtime = new LobeReplicateAI({ apiKey: 'test-key' });

    await expect(
      runtime.createImage({
        model: 'black-forest-labs/flux-kontext-pro',
        params: { imageUrl: 'http://127.0.0.1:3010/f/image.png', prompt: 'a cat' },
      } as any),
    ).rejects.toThrow();

    expect(mockSsrfSafeFetch).toHaveBeenCalledWith('http://127.0.0.1:3010/f/image.png');
    expect(cancel).toHaveBeenCalled();
  });
});

describe('LobeReplicateAI models', () => {
  it('caps each search query to one page even under requireComplete and throws on query failure', async () => {
    const runtime = new LobeReplicateAI({ apiKey: 'test-key' });
    let pagesRead = 0;

    (runtime as any).client = {
      models: { search: vi.fn((q: string) => q) },
      paginate: vi.fn(() => ({
        async *[Symbol.asyncIterator]() {
          pagesRead += 1;
          yield [{ latest_version: null, name: `model-${pagesRead}`, owner: 'org' }];
          pagesRead += 100;
          yield [{ latest_version: null, name: 'should-not-read-second-page', owner: 'org' }];
        },
      })),
    };

    const markComplete = vi.fn();
    const models = await runtime.models({ markComplete, requireComplete: true });
    expect(pagesRead).toBe(6);
    expect(markComplete).not.toHaveBeenCalled();
    expect(models.some((m) => m.id === 'org/should-not-read-second-page')).toBe(false);

    (runtime as any).client.paginate = vi.fn(() => ({
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error('upstream 503')),
      }),
    }));

    await expect(runtime.models({ requireComplete: true })).rejects.toThrow();
  });
});
