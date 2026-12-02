// @vitest-environment node
import type * as BusinessConst from '@lobechat/business-const';
import { OFFICIAL_PROVIDER_DISABLE_ERROR } from '@lobechat/business-const';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LobeChatDatabase } from '@/database/type';

import { ProviderService } from './provider.service';

const { mockLockRemoteModelCatalog, mockProviderConfigOwnerWhere } = vi.hoisted(() => ({
  mockLockRemoteModelCatalog: vi.fn(),
  mockProviderConfigOwnerWhere: vi.fn(() => 'owner-where'),
}));

vi.mock('@/const/rbac', () => ({
  ALL_SCOPE: 'all',
}));

vi.mock('@lobechat/database', () => ({
  buildWorkspacePayload: vi.fn(),
  buildWorkspaceWhere: vi.fn(() => 'workspace-where'),
}));

vi.mock('@/database/utils/providerConfigOwner', () => ({
  providerConfigOwnerWhere: mockProviderConfigOwnerWhere,
}));

vi.mock('@/database/utils/remoteModelCatalog', () => ({
  lockRemoteModelCatalog: mockLockRemoteModelCatalog,
}));

vi.mock('@/database/models/rbac', () => ({
  RbacModel: class {},
}));

vi.mock('@/database/schemas', () => ({
  agents: {},
  aiModels: {},
  aiProviders: {},
  files: {},
  knowledgeBases: {},
  messages: {},
  sessions: {},
  topics: {},
}));

vi.mock('@/server/modules/KeyVaultsEncrypt', () => ({
  KeyVaultsGateKeeper: {
    initWithEnvKey: vi.fn(),
  },
}));

vi.mock('@/utils/rbac', () => ({
  getScopePermissions: vi.fn(() => []),
}));

vi.mock('@lobechat/business-const', async () => {
  const actual = await vi.importActual<typeof BusinessConst>('@lobechat/business-const');

  return {
    ...actual,
    BRANDING_PROVIDER: 'lobehub',
    ENABLE_BUSINESS_FEATURES: true,
    isOfficialProvider: (id: string) => id === 'lobehub',
  };
});

describe('ProviderService', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const createService = () => new ProviderService({} as LobeChatDatabase, 'test-user-id');

  describe('official provider guard', () => {
    it('should reject creating the official provider as disabled', async () => {
      const service = createService();

      await expect(
        service.createProvider({
          enabled: false,
          id: 'lobehub',
        }),
      ).rejects.toMatchObject({
        message: OFFICIAL_PROVIDER_DISABLE_ERROR,
        name: 'BusinessError',
      });
    });

    it('should reject updating the official provider as disabled', async () => {
      const service = createService();

      await expect(
        service.updateProvider({
          enabled: false,
          id: 'lobehub',
        }),
      ).rejects.toMatchObject({
        message: OFFICIAL_PROVIDER_DISABLE_ERROR,
        name: 'BusinessError',
      });
    });
  });

  describe('site-wide sharing and catalog lock', () => {
    it('reads the admin provider list and detail in personal scope without failing owner check', async () => {
      const findMany = vi.fn().mockResolvedValue([
        {
          checkModel: null,
          config: {},
          createdAt: new Date(),
          description: null,
          enabled: true,
          fetchOnClient: null,
          id: 'magpie',
          keyVaults: null,
          logo: null,
          name: 'Magpie',
          settings: {},
          sort: 0,
          source: 'custom',
          updatedAt: new Date(),
          userId: 'admin-1',
          workspaceId: null,
        },
      ]);
      const findFirst = vi.fn().mockResolvedValue({
        checkModel: null,
        config: {},
        createdAt: new Date(),
        description: null,
        enabled: true,
        fetchOnClient: null,
        id: 'magpie',
        keyVaults: null,
        logo: null,
        name: 'Magpie',
        settings: {},
        sort: 0,
        source: 'custom',
        updatedAt: new Date(),
        userId: 'admin-1',
        workspaceId: null,
      });
      const whereCount = vi.fn().mockResolvedValue([{ count: 1 }]);
      const from = vi.fn(() => ({ where: whereCount }));
      const db = {
        query: { aiProviders: { findFirst, findMany } },
        select: vi.fn(() => ({ from })),
      } as unknown as LobeChatDatabase;

      const service = new ProviderService(db, 'member-1');
      const resolveSpy = vi
        .spyOn(service as any, 'resolveOperationPermission')
        .mockResolvedValue({ condition: { userId: 'member-1' }, isPermitted: true });

      const list = await service.getProviders();
      expect(list.total).toBe(1);
      expect(mockProviderConfigOwnerWhere).toHaveBeenCalled();

      const detail = await service.getProviderDetail({ id: 'magpie' });
      expect(detail.id).toBe('magpie');
      expect(resolveSpy).toHaveBeenLastCalledWith('AI_PROVIDER_READ', undefined);
    });

    it('keeps targetProviderId permission checks and workspace scope in workspace mode', async () => {
      const findFirst = vi.fn().mockResolvedValue({
        checkModel: null,
        config: {},
        createdAt: new Date(),
        description: null,
        enabled: true,
        fetchOnClient: null,
        id: 'magpie',
        keyVaults: null,
        logo: null,
        name: 'Magpie',
        settings: {},
        sort: 0,
        source: 'custom',
        updatedAt: new Date(),
        userId: 'member-1',
        workspaceId: 'ws-1',
      });
      const db = { query: { aiProviders: { findFirst } } } as unknown as LobeChatDatabase;
      const service = new ProviderService(db, 'member-1', 'ws-1');
      const resolveSpy = vi
        .spyOn(service as any, 'resolveOperationPermission')
        .mockResolvedValue({ condition: { userId: 'member-1' }, isPermitted: true });

      await service.getProviderDetail({ id: 'magpie' });
      expect(resolveSpy).toHaveBeenCalledWith('AI_PROVIDER_READ', { targetProviderId: 'magpie' });
      expect(mockProviderConfigOwnerWhere).not.toHaveBeenCalled();
    });

    it('acquires the catalog lock inside deleteProvider transaction before deleting rows', async () => {
      const events: string[] = [];
      mockLockRemoteModelCatalog.mockImplementation(async () => {
        events.push('lock');
      });
      const txDelete = vi.fn(() => ({
        where: vi.fn(async () => {
          events.push('delete');
        }),
      }));
      const tx = { delete: txDelete };
      const db = {
        query: { aiProviders: { findFirst: vi.fn().mockResolvedValue({ id: 'magpie' }) } },
        transaction: vi.fn(async (fn: (txArg: typeof tx) => Promise<void>) => fn(tx)),
      } as unknown as LobeChatDatabase;

      const service = new ProviderService(db, 'admin-1');
      vi.spyOn(service as any, 'resolveOperationPermission').mockResolvedValue({
        condition: { userId: 'admin-1' },
        isPermitted: true,
      });

      const result = await service.deleteProvider({ id: 'magpie' });

      expect(result).toEqual({ deleted: true, id: 'magpie' });
      expect(mockLockRemoteModelCatalog).toHaveBeenCalledWith(tx, 'magpie', undefined);
      expect(events).toEqual(['lock', 'delete', 'delete']);
    });
  });
});
