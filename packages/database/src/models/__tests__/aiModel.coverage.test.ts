// @vitest-environment node
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getTestDB } from '../../core/getTestDB';
import { aiModels, aiProviders, users } from '../../schemas';
import type { LobeChatDatabase } from '../../type';
import { AiModelModel } from '../aiModel';

const serverDB: LobeChatDatabase = await getTestDB();

const userId = 'aimcov-user';
const providerId = 'aimcov-provider';
const model = new AiModelModel(serverDB, userId);

const findRow = async (id: string) =>
  serverDB.query.aiModels.findFirst({
    where: and(
      eq(aiModels.id, id),
      eq(aiModels.providerId, providerId),
      eq(aiModels.userId, userId),
    ),
  });

const cleanup = async () => {
  // ai_models cascades from the owning user.
  await serverDB.delete(users).where(eq(users.id, userId));
};

describe('AiModelModel coverage edges', () => {
  beforeEach(async () => {
    await cleanup();
    await serverDB.insert(users).values({ id: userId, role: 'admin' });
  });

  afterEach(async () => {
    await cleanup();
  });

  it('does not fetch a deleted custom provider or recreate its catalog', async () => {
    let fetched = false;
    const result = await model.syncRemoteModels('deleted-provider', async () => {
      fetched = true;
      return [{ id: 'missing', type: 'chat' }];
    });
    expect(result).toBeUndefined();
    expect(fetched).toBe(false);
  });

  it('refreshes the provider output limit without overwriting chat preferences', async () => {
    await serverDB.insert(aiProviders).values({ id: providerId, source: 'custom', userId });
    const id = 'remote-output-limit';
    const chatConfig = { enableReasoning: true };
    await serverDB.insert(aiModels).values({
      config: { chatConfig, remoteMaxOutput: 10_000 },
      id,
      providerId,
      source: 'remote',
      userId,
    });

    await model.syncRemoteModels(providerId, async () => [
      { config: { remoteMaxOutput: 32_768 }, id, type: 'chat' },
    ]);
    expect((await findRow(id))?.config).toEqual({ chatConfig, remoteMaxOutput: 32_768 });

    await model.syncRemoteModels(providerId, async () => [{ id, type: 'chat' }]);
    expect((await findRow(id))?.config).toEqual({ chatConfig });
  });

  it('stores gateway controls separately from an admin override', async () => {
    await serverDB.insert(aiProviders).values({ id: providerId, source: 'custom', userId });
    const id = 'gateway-controls';
    const settings = { extendParams: ['imageResolution2'] as const };
    await serverDB.insert(aiModels).values({
      id,
      providerId,
      settings: { extendParams: [...settings.extendParams] },
      source: 'remote',
      userId,
    });

    await model.syncRemoteModels(providerId, async () => [
      { id, settings: { extendParams: [], gatewayExtendParams: [] }, type: 'chat' },
    ]);
    expect((await findRow(id))?.settings).toEqual({ ...settings, gatewayExtendParams: [] });

    await model.update(id, providerId, { settings: { extendParams: [] } });
    expect((await findRow(id))?.settings).toEqual({ extendParams: [], gatewayExtendParams: [] });
  });

  it('preserves a Magpie model’s admin controls while refreshing gateway metadata', async () => {
    const id = 'magpie-model-settings';
    await serverDB.insert(aiModels).values({
      id,
      providerId: 'magpie',
      settings: { extendParams: [], searchImpl: 'tool' },
      source: 'remote',
      userId,
    });

    await model.syncRemoteModels('magpie', async () => [
      {
        id,
        settings: {
          disabledParams: ['temperature'],
          extendParams: ['reasoningEffort'],
          gatewayExtendParams: ['reasoningEffort'],
          reasoningLevels: ['low', 'medium', 'high'],
        },
        type: 'chat',
      },
    ]);

    expect((await model.findByIdAndProvider(id, 'magpie'))?.settings).toMatchObject({
      disabledParams: ['temperature'],
      extendParams: [],
      gatewayExtendParams: ['reasoningEffort'],
      reasoningLevels: ['low', 'medium', 'high'],
      searchImpl: 'tool',
    });

    await model.syncRemoteModels('magpie', async () => [
      { id, settings: { gatewayExtendParams: [] }, type: 'chat' },
    ]);
    expect((await model.findByIdAndProvider(id, 'magpie'))?.settings).toEqual({
      extendParams: [],
      gatewayExtendParams: [],
      searchImpl: 'tool',
    });
  });

  it('reconciles a full remote snapshot without touching custom models or other providers', async () => {
    await serverDB.insert(aiProviders).values({ id: providerId, source: 'custom', userId });
    const remote = { providerId, source: 'remote', userId } as const;
    await serverDB.insert(aiModels).values([
      { ...remote, enabled: true, id: 'retained', type: 'chat' },
      { ...remote, id: 'stale', type: 'chat' },
      { ...remote, id: 'stale-image', type: 'image' },
      { ...remote, config: { chatConfig: { enableReasoning: true } }, id: 'stale-with-preference' },
      { ...remote, id: 'custom', source: 'custom', type: 'chat' },
      { ...remote, id: 'other-provider', providerId: 'other' },
    ]);

    await model.syncRemoteModels(providerId, async () => [
      { enabled: false, id: 'retained', parameters: { prompt: { default: '' } }, type: 'image' },
      { id: 'custom', type: 'image' },
      {
        abilities: { functionCall: false },
        id: 'new',
        settings: { extendParams: ['thinkingLevel5'] },
        type: 'chat',
      },
    ]);

    expect(await findRow('retained')).toMatchObject({ enabled: true, type: 'image' });
    expect(await findRow('new')).toMatchObject({
      abilities: { functionCall: false },
      source: 'remote',
      type: 'chat',
    });
    expect(await findRow('stale')).toBeUndefined();
    expect(await findRow('stale-image')).toBeUndefined();
    expect(await findRow('custom')).toMatchObject({ source: 'custom', type: 'image' });
    expect(await findRow('stale-with-preference')).toMatchObject({
      config: { chatConfig: { enableReasoning: true } },
      source: null,
    });

    await model.syncRemoteModels(providerId, async () => [{ id: 'retained', type: 'chat' }]);
    expect(await findRow('retained')).toMatchObject({
      enabled: true,
      parameters: { prompt: { default: '' } },
      type: 'image',
    });
    await expect(
      model.syncRemoteModels(providerId, async () => {
        throw new Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(await findRow('retained')).toBeDefined();
    await model.syncRemoteModels(providerId, async () => []);
    expect(await findRow('retained')).toBeUndefined();
    expect(await findRow('custom')).toMatchObject({ source: 'custom', type: 'image' });
    expect(
      await serverDB.query.aiModels.findFirst({ where: eq(aiModels.id, 'other-provider') }),
    ).toMatchObject({ source: 'remote' });
  });

  it('upserts without pruning stale remote models when complete is false', async () => {
    await serverDB.insert(aiProviders).values({ id: providerId, source: 'custom', userId });
    await serverDB.insert(aiModels).values([
      { enabled: true, id: 'kept-by-incomplete-sync', providerId, source: 'remote', userId },
      { enabled: false, id: 'updated-by-incomplete-sync', providerId, source: 'remote', userId },
    ]);

    await model.syncRemoteModels(providerId, async () => ({
      complete: false,
      models: [
        { abilities: { functionCall: false }, id: 'updated-by-incomplete-sync', type: 'chat' },
        { id: 'new-from-incomplete-sync', type: 'chat' },
      ],
    }));

    expect(await findRow('kept-by-incomplete-sync')).toMatchObject({
      enabled: true,
      source: 'remote',
    });
    expect(await findRow('updated-by-incomplete-sync')).toMatchObject({
      abilities: { functionCall: false },
      enabled: false,
      source: 'remote',
    });
    expect(await findRow('new-from-incomplete-sync')).toMatchObject({
      source: 'remote',
      type: 'chat',
    });
  });

  describe('getAllModelReasoningConfigs', () => {
    it('skips rows whose chatConfig key is present but null', async () => {
      await serverDB.insert(aiModels).values([
        {
          config: { chatConfig: null } as any,
          id: 'aimcov-null-chat-config',
          providerId,
          userId,
        },
        {
          config: { chatConfig: { enableReasoning: true } } as any,
          id: 'aimcov-with-chat-config',
          providerId,
          userId,
        },
      ]);

      const configs = await model.getAllModelReasoningConfigs();

      expect(configs).toEqual({
        [`${providerId}/aimcov-with-chat-config`]: { enableReasoning: true },
      });
    });
  });

  describe('toggleModelEnabled', () => {
    it('leaves the column default type when neither the input nor a builtin card has one', async () => {
      await model.toggleModelEnabled({
        enabled: true,
        id: 'aimcov-unknown-custom-model',
        providerId,
      });

      const row = await findRow('aimcov-unknown-custom-model');
      expect(row).toMatchObject({ enabled: true, type: 'chat' });
    });
  });

  describe('batchUpdateAiModels', () => {
    it('writes provided parameters and optional internal fields on insert', async () => {
      const [inserted] = await model.batchUpdateAiModels(providerId, [
        {
          config: { deploymentName: 'aimcov-deployment' },
          description: 'aimcov description',
          enabled: false,
          id: 'aimcov-batch-model',
          organization: 'aimcov-org',
          parameters: { temperature: { default: 0.5 } },
          settings: { searchImpl: 'params' },
          sort: 7,
          source: 'remote',
        } as any,
      ]);

      expect(inserted).toMatchObject({
        config: { deploymentName: 'aimcov-deployment' },
        description: 'aimcov description',
        enabled: false,
        id: 'aimcov-batch-model',
        organization: 'aimcov-org',
        parameters: { temperature: { default: 0.5 } },
        settings: { searchImpl: 'params' },
        sort: 7,
        source: 'remote',
      });
      expect(await findRow('aimcov-batch-model')).toMatchObject({
        organization: 'aimcov-org',
        parameters: { temperature: { default: 0.5 } },
        sort: 7,
      });
    });

    it('stores an explicitly empty parameter set as null instead of the column default', async () => {
      const [inserted] = await model.batchUpdateAiModels(providerId, [
        { id: 'aimcov-empty-params', parameters: { temperature: null } } as any,
      ]);

      expect(inserted.parameters).toBeNull();
      expect((await findRow('aimcov-empty-params'))?.parameters).toBeNull();
    });

    it('fills raw-ID displayName and empty settings on refresh while preserving admin edits', async () => {
      await model.batchUpdateAiModels(providerId, [
        {
          displayName: 'aimcov-fill-target',
          id: 'aimcov-fill-target',
          settings: {},
          source: 'remote',
        } as any,
        {
          displayName: 'Admin Custom Name',
          id: 'aimcov-keep-admin',
          settings: { extendParams: ['reasoningEffort'] },
          source: 'remote',
        } as any,
      ]);

      await model.batchUpdateAiModels(providerId, [
        {
          displayName: 'Resolved Display Name',
          id: 'aimcov-fill-target',
          settings: { extendParams: ['thinkingLevel5'] },
          source: 'remote',
        } as any,
        {
          displayName: 'Remote Name',
          id: 'aimcov-keep-admin',
          settings: { extendParams: ['thinkingLevel5'] },
          source: 'remote',
        } as any,
      ]);

      expect(await findRow('aimcov-fill-target')).toMatchObject({
        displayName: 'Resolved Display Name',
        settings: { extendParams: ['thinkingLevel5'] },
      });
      expect(await findRow('aimcov-keep-admin')).toMatchObject({
        displayName: 'Admin Custom Name',
        settings: { extendParams: ['reasoningEffort'] },
      });
    });
  });
});
