// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LobeChatDatabase } from '@/database/type';

import { ChatService } from './chat.service';

const {
  chatMock,
  initModelRuntimeFromDBMock,
  mockBuildWorkspaceWhere,
  mockProviderConfigOwnerWhere,
} = vi.hoisted(() => ({
  chatMock: vi.fn(),
  initModelRuntimeFromDBMock: vi.fn(),
  mockBuildWorkspaceWhere: vi.fn(() => 'workspace-where'),
  mockProviderConfigOwnerWhere: vi.fn(() => 'owner-where'),
}));

vi.mock('@/const/rbac', () => ({ ALL_SCOPE: 'all' }));
vi.mock('@lobechat/database', () => ({
  buildWorkspacePayload: vi.fn(),
  buildWorkspaceWhere: mockBuildWorkspaceWhere,
}));
vi.mock('@/database/models/rbac', () => ({
  RbacModel: class {
    hasAnyPermission = vi.fn().mockResolvedValue(true);
  },
}));
vi.mock('@/database/models/user', () => ({ UserModel: class {} }));
vi.mock('@/database/schemas', () => ({
  agents: { id: 'agents.id', model: 'agents.model', provider: 'agents.provider' },
  agentsToSessions: {
    agentId: 'agentsToSessions.agentId',
    sessionId: 'agentsToSessions.sessionId',
  },
  aiModels: { id: 'aiModels.id', providerId: 'aiModels.providerId' },
  aiProviders: {},
  files: {},
  knowledgeBases: {},
  messages: {},
  sessions: {},
  topics: {},
}));
vi.mock('@/database/utils/providerConfigOwner', () => ({
  providerConfigOwnerWhere: mockProviderConfigOwnerWhere,
}));
vi.mock('@/utils/rbac', () => ({ getScopePermissions: () => [] }));
// Values a caller could not have supplied by accident, so the assertions below
// prove the service reads these constants rather than literals of its own.
//
// Mocked on `@lobechat/business-const`, which is where they are declared —
// mocking them onto `@/const/settings` instead made these tests pass while the
// build failed on `Export DEFAULT_PROVIDER doesn't exist in target module`:
// that barrel re-exports `DEFAULT_MODEL` only, and a factory mock happily
// invents any key asked of it.
const DEFAULT_MODEL = 'default-model-from-const';
const DEFAULT_PROVIDER = 'default-provider-from-const';

vi.mock('@lobechat/business-const', () => ({
  DEFAULT_MODEL: 'default-model-from-const',
  DEFAULT_PROVIDER: 'default-provider-from-const',
}));
vi.mock('@/const/settings', () => ({
  DEFAULT_AGENT_CHAT_CONFIG: {},
  DEFAULT_SYSTEM_AGENT_CONFIG: {},
}));
vi.mock('@lobechat/types', () => ({ RequestTrigger: { Api: 'api' } }));
vi.mock('@/server/services/systemAgent/modelConfig', () => ({
  resolveSystemAgentModelConfig: vi.fn(),
}));
vi.mock('@/server/modules/ModelRuntime', () => ({
  initModelRuntimeFromDB: initModelRuntimeFromDBMock,
}));

describe('ChatService payload construction', () => {
  const buildService = (workspaceId?: string) => {
    const service = new ChatService({} as LobeChatDatabase, 'user-1', workspaceId);
    // Bypass permission resolution; runtime initialization and payload are under test.
    (service as any).resolveOperationPermission = vi.fn().mockResolvedValue({ isPermitted: true });
    (service as any).config = { defaultModel: 'm', defaultProvider: 'p' };
    return service;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    chatMock.mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'hi' } }] }), {
        headers: { 'content-type': 'application/json' },
      }),
    );
    initModelRuntimeFromDBMock.mockResolvedValue({ chat: chatMock });
  });

  const messages = [{ content: 'hi', role: 'user' as const }];

  // The schema accepts `temperature: 0`; a `||` fallback would silently promote a
  // deterministic request to temperature 1.
  it('preserves an explicit temperature of 0', async () => {
    await buildService().chat({ messages, temperature: 0 } as any);

    expect(chatMock.mock.calls[0][0]).toMatchObject({ temperature: 0 });
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
  ])('defaults temperature to 1 when %s', async (_label, temperature) => {
    await buildService().chat({ messages, temperature } as any);

    expect(chatMock.mock.calls[0][0]).toMatchObject({ temperature: 1 });
  });

  it('passes a non-zero temperature through unchanged', async () => {
    await buildService().chat({ messages, temperature: 0.7 } as any);

    expect(chatMock.mock.calls[0][0]).toMatchObject({ temperature: 0.7 });
  });

  it('initializes personal-scope runtime from the shared DB provider config', async () => {
    const service = buildService();
    await service.chat({ messages, provider: 'magpie' } as any);

    expect(initModelRuntimeFromDBMock).toHaveBeenCalledWith(
      service.db,
      'user-1',
      'magpie',
      undefined,
    );
  });

  it('passes workspace context to initModelRuntimeFromDB', async () => {
    const service = buildService('workspace-1');
    await service.chat({ messages } as any);

    expect(initModelRuntimeFromDBMock).toHaveBeenCalledWith(
      service.db,
      'user-1',
      'p',
      'workspace-1',
    );
  });
});

/**
 * A request that names no model used to ask for `gpt-3.5-turbo` on `openai`,
 * hard-coded here and unreachable by any caller — `ChatServiceConfig` only
 * arrives through the constructor and the controller never passes one. On a
 * deployment that does not run OpenAI, that surfaced as a credential error
 * naming a provider the caller had never mentioned.
 */
describe('ChatService default model', () => {
  // `chatMock` accumulates across describes; without this the assertions below
  // read the first call of the whole file, which belongs to another test.
  beforeEach(() => vi.clearAllMocks());

  it('falls back to the product defaults, not to this service’s own literals', async () => {
    const service = new ChatService({} as LobeChatDatabase, 'user-1');
    (service as any).resolveOperationPermission = vi.fn().mockResolvedValue({ isPermitted: true });

    chatMock.mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'hi' } }] }), {
        headers: { 'content-type': 'application/json' },
      }),
    );
    initModelRuntimeFromDBMock.mockResolvedValue({ chat: chatMock });

    const result = await service.chat({ messages: [{ content: 'hi', role: 'user' }] } as any);

    expect(chatMock.mock.calls[0][0]).toMatchObject({ model: DEFAULT_MODEL });
    expect(initModelRuntimeFromDBMock.mock.calls[0][2]).toBe(DEFAULT_PROVIDER);
    expect(result).toMatchObject({ model: DEFAULT_MODEL, provider: DEFAULT_PROVIDER });
  });
});

describe('ChatService.resolveModelConfig model catalog scoping', () => {
  const createMockDb = () => {
    const where = vi
      .fn()
      .mockResolvedValue([
        { agent: { id: 'agent-1' }, model: { id: 'magpie-model', providerId: 'magpie' } },
      ]);
    const innerJoin2 = vi.fn(() => ({ where }));
    const innerJoin1 = vi.fn(() => ({ innerJoin: innerJoin2 }));
    const from = vi.fn(() => ({ innerJoin: innerJoin1 }));
    return {
      query: { agentsToSessions: { findFirst: vi.fn().mockResolvedValue({ agentId: 'agent-1' }) } },
      select: vi.fn(() => ({ from })),
    } as unknown as LobeChatDatabase;
  };

  beforeEach(() => vi.clearAllMocks());

  it('scopes aiModels to the admin catalog in personal mode', async () => {
    const service = new ChatService(createMockDb(), 'member-1');

    const resolved = await service.resolveModelConfig({ sessionId: 'sess-1' });

    expect(resolved).toMatchObject({ model: 'magpie-model', provider: 'magpie' });
    expect(mockProviderConfigOwnerWhere).toHaveBeenCalledTimes(1);
  });

  it('scopes aiModels to the active workspace in workspace mode', async () => {
    const service = new ChatService(createMockDb(), 'member-1', 'ws-1');

    await service.resolveModelConfig({ sessionId: 'sess-1' });

    expect(mockProviderConfigOwnerWhere).not.toHaveBeenCalled();
    expect(mockBuildWorkspaceWhere).toHaveBeenCalledWith(
      { userId: 'member-1', workspaceId: 'ws-1' },
      expect.anything(),
    );
  });
});
