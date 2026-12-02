// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LobeChatDatabase } from '@/database/type';

import { ModelService } from './model.service';

const { mockBuildWorkspaceWhere, mockProviderConfigOwnerWhere } = vi.hoisted(() => ({
  mockBuildWorkspaceWhere: vi.fn(() => 'workspace-where'),
  mockProviderConfigOwnerWhere: vi.fn(() => 'owner-where'),
}));

vi.mock('@lobechat/database', () => ({
  buildWorkspacePayload: vi.fn(),
  buildWorkspaceWhere: mockBuildWorkspaceWhere,
}));

vi.mock('@/const/rbac', () => ({
  ALL_SCOPE: 'all',
}));

vi.mock('@/database/models/rbac', () => ({
  RbacModel: class {
    hasAnyPermission = vi.fn().mockResolvedValue(true);
  },
}));

vi.mock('@/database/schemas', () => ({
  agents: {},
  aiModels: {
    description: 'aiModels.description',
    displayName: 'aiModels.displayName',
    enabled: 'aiModels.enabled',
    id: 'aiModels.id',
    providerId: 'aiModels.providerId',
    sort: 'aiModels.sort',
    type: 'aiModels.type',
    userId: 'aiModels.userId',
    workspaceId: 'aiModels.workspaceId',
  },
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

vi.mock('@/utils/rbac', () => ({
  getScopePermissions: () => [],
}));

const modelRow = {
  abilities: {},
  config: null,
  contextWindowTokens: null,
  createdAt: new Date(),
  description: null,
  displayName: 'Shared Model',
  enabled: true,
  id: 'shared-model',
  organization: null,
  parameters: {},
  pricing: null,
  providerId: 'magpie',
  releasedAt: null,
  settings: null,
  sort: 0,
  source: 'remote',
  type: 'chat',
  updatedAt: new Date(),
  userId: 'admin-1',
  workspaceId: null,
};

describe('ModelService scope resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters personal-scope getModels and getModelDetail by the site admin catalog', async () => {
    const findMany = vi.fn().mockResolvedValue([modelRow]);
    const findFirst = vi.fn().mockResolvedValue(modelRow);
    const db = {
      query: { aiModels: { findFirst, findMany } },
      select: vi.fn(() => ({
        from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ count: 1 }]) })),
      })),
    } as unknown as LobeChatDatabase;

    const service = new ModelService(db, 'member-1');
    vi.spyOn(service as any, 'resolveOperationPermission').mockResolvedValue({
      condition: { userId: 'member-1' },
      isPermitted: true,
    });

    const list = await service.getModels();
    expect(list.total).toBe(1);
    expect(mockProviderConfigOwnerWhere).toHaveBeenCalledTimes(1);
    expect(mockBuildWorkspaceWhere).not.toHaveBeenCalled();

    const detail = await service.getModelDetail('magpie', 'shared-model');
    expect(detail.id).toBe('shared-model');
    expect(mockProviderConfigOwnerWhere).toHaveBeenCalledTimes(2);
    expect(mockBuildWorkspaceWhere).not.toHaveBeenCalled();
  });

  it('keeps workspace-scoped filtering for getModels and getModelDetail', async () => {
    const findMany = vi.fn().mockResolvedValue([modelRow]);
    const findFirst = vi.fn().mockResolvedValue(modelRow);
    const db = {
      query: { aiModels: { findFirst, findMany } },
      select: vi.fn(() => ({
        from: vi.fn(() => ({ where: vi.fn().mockResolvedValue([{ count: 1 }]) })),
      })),
    } as unknown as LobeChatDatabase;

    const service = new ModelService(db, 'member-1', 'ws-1');
    vi.spyOn(service as any, 'resolveOperationPermission').mockResolvedValue({
      condition: { userId: 'member-1' },
      isPermitted: true,
    });

    await service.getModels();
    await service.getModelDetail('magpie', 'shared-model');

    expect(mockProviderConfigOwnerWhere).not.toHaveBeenCalled();
    expect(mockBuildWorkspaceWhere).toHaveBeenCalledWith(
      { userId: 'member-1', workspaceId: 'ws-1' },
      expect.anything(),
    );
  });
});
