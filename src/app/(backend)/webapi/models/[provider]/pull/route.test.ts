// @vitest-environment node
import { ChatErrorType } from '@lobechat/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { auth } from '@/auth';
import { isProviderConfigAdmin } from '@/database/utils/providerConfigOwner';
import { initModelRuntimeForRequest } from '@/server/modules/AgentRuntime/llmRelay/oneShot';

import { POST } from './route';

vi.mock('@/app/(backend)/middleware/auth/utils', () => ({
  checkAuthMethod: vi.fn(),
}));

vi.mock('@/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn().mockResolvedValue(null),
    },
  },
}));

vi.mock('@/database/utils/providerConfigOwner', () => ({
  isProviderConfigAdmin: vi.fn(),
}));

vi.mock('@/server/modules/AgentRuntime/llmRelay/oneShot', () => ({
  initModelRuntimeForRequest: vi.fn(),
}));

vi.mock('@/server/modules/AgentRuntime/llmRelay/requestScope', () => ({
  runRouteWithLlmRelayRequest: vi.fn((_req, _userId, fn) => fn()),
}));

vi.mock('../../../_utils/workspace', () => ({
  resolveValidWorkspaceIdFromRequest: vi.fn().mockResolvedValue(undefined),
}));

describe('POST /webapi/models/[provider]/pull', () => {
  beforeEach(() => {
    vi.mocked(auth.api.getSession).mockResolvedValue({
      session: {} as any,
      user: { id: 'member-1' } as any,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('rejects non-admin users with 403 before touching the provider runtime', async () => {
    vi.mocked(isProviderConfigAdmin).mockResolvedValueOnce(false);
    const request = new Request('https://test.com/webapi/models/ollama/pull', {
      body: JSON.stringify({ model: 'llama3.1' }),
      method: 'POST',
    });

    const response = await POST(request, { params: Promise.resolve({ provider: 'ollama' }) });
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body).toMatchObject({ errorType: ChatErrorType.Forbidden });
    expect(initModelRuntimeForRequest).not.toHaveBeenCalled();
  });

  it('allows the admin to pull models from the provider runtime', async () => {
    vi.mocked(isProviderConfigAdmin).mockResolvedValueOnce(true);
    const pullModel = vi.fn().mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.mocked(initModelRuntimeForRequest).mockResolvedValueOnce({ pullModel } as any);
    const request = new Request('https://test.com/webapi/models/ollama/pull', {
      body: JSON.stringify({ model: 'llama3.1' }),
      method: 'POST',
    });

    const response = await POST(request, { params: Promise.resolve({ provider: 'ollama' }) });

    expect(response.status).toBe(200);
    expect(pullModel).toHaveBeenCalledWith(
      { model: 'llama3.1' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
