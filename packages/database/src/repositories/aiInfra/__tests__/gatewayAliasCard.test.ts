import type { AiProviderListItem } from '@lobechat/types';
import type { EnabledAiModel } from 'model-bank';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTestDB } from '../../../core/getTestDB';
import type { LobeChatDatabase } from '../../../type';
import { AiInfraRepos } from '../index';

const userId = 'test-user-id';

let serverDB: LobeChatDatabase;
let repo: AiInfraRepos;

const bankCard = {
  abilities: { functionCall: true, reasoning: true, vision: true },
  contextWindowTokens: 872_000,
  displayName: 'GPT-6.1 Sol',
  id: 'gpt-6.1-sol',
  providerId: 'openai',
  settings: { extendParams: ['gpt6ReasoningEffort', 'textVerbosity'] },
  type: 'chat',
};

beforeAll(async () => {
  serverDB = await getTestDB();
}, 30000);

beforeEach(() => {
  vi.clearAllMocks();
  repo = new AiInfraRepos(serverDB, userId, {});
  vi.spyOn(repo as any, 'getModelBankModels').mockResolvedValue([bankCard]);
  vi.spyOn(repo, 'getAiProviderList').mockResolvedValue([
    { enabled: true, id: 'openai', source: 'builtin' },
  ] as AiProviderListItem[]);
  vi.spyOn(repo as any, 'fetchBuiltinModels').mockResolvedValue([]);
});

describe('AiInfraRepos gateway alias models', () => {
  // Gateways list bank models under a vendor prefix; the DB row alone carried no
  // abilities or extendParams, so vision and the reasoning-effort control were lost.
  it('lets a prefixed DB-only model inherit its bank card', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      // A fetched row's display name falls back to the raw id, which says nothing
      {
        abilities: {},
        displayName: 'codex/gpt-6.1-sol',
        enabled: true,
        id: 'codex/gpt-6.1-sol',
        providerId: 'openai',
        type: 'chat',
      },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels();

    expect(model).toMatchObject({
      abilities: { functionCall: true, reasoning: true, vision: true },
      contextWindowTokens: 872_000,
      displayName: 'GPT-6.1 Sol',
      id: 'codex/gpt-6.1-sol',
      providerId: 'openai',
      settings: { extendParams: ['gpt6ReasoningEffort', 'textVerbosity'] },
    });
  });

  it('keeps the values the admin set on the row', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        abilities: { vision: false },
        contextWindowTokens: 1000,
        displayName: 'Sol (gateway)',
        enabled: true,
        id: 'codex/gpt-6.1-sol',
        providerId: 'openai',
        type: 'chat',
      },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels();

    expect(model).toMatchObject({
      abilities: { vision: false },
      contextWindowTokens: 1000,
      displayName: 'Sol (gateway)',
      settings: { extendParams: ['gpt6ReasoningEffort', 'textVerbosity'] },
    });
  });

  it('does not reintroduce catalog controls or abilities disabled by Magpie', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        abilities: { functionCall: false, reasoning: false },
        enabled: true,
        id: 'codex/gpt-6.1-sol',
        providerId: 'magpie',
        settings: {},
        source: 'remote',
        type: 'chat',
      },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels(false);
    expect(model.settings).toEqual({});
    expect(model.abilities).toEqual({ functionCall: false, reasoning: false });
  });

  it('honors an empty gateway control list without requiring a reasoning-level list', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        enabled: true,
        id: 'codex/gpt-6.1-sol',
        providerId: 'openai',
        settings: { extendParams: ['textVerbosity'], gatewayExtendParams: [] },
        source: 'remote',
        type: 'chat',
      },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels();
    expect(model.settings?.extendParams).toEqual([]);
  });

  it('keeps controls that the admin explicitly hid hidden', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        enabled: true,
        id: 'codex/gpt-6.1-sol',
        providerId: 'openai',
        settings: { extendParams: [], gatewayExtendParams: ['textVerbosity'] },
        source: 'remote',
        type: 'chat',
      },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels();
    expect(model.settings?.extendParams).toEqual([]);
  });

  // With no builtin catalog, a fetched bank model is a plain DB row and must still get its card
  it('lets an unprefixed fetched model inherit its bank card', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      { abilities: {}, enabled: true, id: 'gpt-6.1-sol', providerId: 'openai', type: 'chat' },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels();

    expect(model).toMatchObject({
      displayName: 'GPT-6.1 Sol',
      settings: { extendParams: ['gpt6ReasoningEffort', 'textVerbosity'] },
    });
  });

  it('fills zero context window and empty description/parameters/releasedAt from the bank card', async () => {
    vi.spyOn(repo as any, 'getModelBankModels').mockResolvedValue([
      {
        ...bankCard,
        description: 'Official Sol',
        pricing: {
          units: [{ name: 'textInput', rate: 2, strategy: 'fixed', unit: 'millionTokens' }],
        },
        releasedAt: '2026-09-29',
      },
    ]);
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        abilities: {},
        config: { remoteMaxOutput: 32_768 },
        contextWindowTokens: 0,
        description: '',
        displayName: 'codex/gpt-6.1-sol',
        enabled: true,
        id: 'codex/gpt-6.1-sol',
        parameters: {},
        providerId: 'google',
        releasedAt: null,
        type: 'chat',
      },
    ] as unknown as EnabledAiModel[]);
    vi.spyOn(repo, 'getAiProviderList').mockResolvedValue([
      { enabled: true, id: 'google', source: 'builtin' },
    ] as AiProviderListItem[]);

    const [model] = await repo.getEnabledModels();
    expect(model).toMatchObject({
      contextWindowTokens: 872_000,
      description: 'Official Sol',
      displayName: 'GPT-6.1 Sol',
      maxOutput: 32_768,
      releasedAt: '2026-09-29',
    });
    expect(model.pricing).toBeUndefined();
  });

  it('does not backfill vendor official reference pricing onto Magpie rows lacking pricing', async () => {
    const pricing = {
      units: [
        {
          name: 'textInput' as const,
          rate: 2,
          strategy: 'fixed' as const,
          unit: 'millionTokens' as const,
        },
      ],
    };
    vi.spyOn(repo as any, 'getModelBankModels').mockResolvedValue([
      { ...bankCard, pricing },
      { id: 'gpt-image-1', pricing, providerId: 'openai', type: 'image' },
      { id: 'text-embedding-3-large', pricing, providerId: 'openai', type: 'embedding' },
    ]);
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        abilities: {},
        enabled: true,
        id: 'openai/gpt-6.1-sol',
        providerId: 'magpie',
        source: 'remote',
        type: 'chat',
      },
      {
        enabled: true,
        id: 'openai/gpt-image-1',
        providerId: 'magpie',
        source: 'remote',
        type: 'image',
      },
      {
        enabled: true,
        id: 'openai/text-embedding-3-large',
        providerId: 'magpie',
        source: 'remote',
        type: 'embedding',
      },
    ] as unknown as EnabledAiModel[]);
    vi.spyOn(repo, 'getAiProviderList').mockResolvedValue([
      { enabled: true, id: 'magpie', source: 'builtin' },
    ] as AiProviderListItem[]);

    const models = await repo.getEnabledModels();
    expect(models).toHaveLength(3);
    for (const model of models) {
      expect(model.pricing).toBeUndefined();
    }
  });

  it('preserves explicit gateway pricing on Magpie rows and official pricing on same-provider rows', async () => {
    const bankPricing = {
      units: [
        {
          name: 'textInput' as const,
          rate: 2,
          strategy: 'fixed' as const,
          unit: 'millionTokens' as const,
        },
      ],
    };
    const magpiePricing = {
      units: [
        {
          name: 'textInput' as const,
          rate: 9,
          strategy: 'fixed' as const,
          unit: 'millionTokens' as const,
        },
      ],
    };
    vi.spyOn(repo as any, 'getModelBankModels').mockResolvedValue([
      { ...bankCard, pricing: bankPricing },
    ]);
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      {
        abilities: {},
        enabled: true,
        id: 'openai/gpt-6.1-sol',
        pricing: magpiePricing,
        providerId: 'magpie',
        source: 'remote',
        type: 'chat',
      },
      {
        abilities: {},
        enabled: true,
        id: 'gpt-6.1-sol',
        providerId: 'openai',
        source: 'remote',
        type: 'chat',
      },
    ] as unknown as EnabledAiModel[]);
    vi.spyOn(repo, 'getAiProviderList').mockResolvedValue([
      { enabled: true, id: 'magpie', source: 'builtin' },
      { enabled: true, id: 'openai', source: 'builtin' },
    ] as AiProviderListItem[]);

    const models = await repo.getEnabledModels();
    const magpieModel = models.find((m) => m.providerId === 'magpie');
    const openaiModel = models.find((m) => m.providerId === 'openai');

    expect(magpieModel?.pricing).toEqual(magpiePricing);
    expect(openaiModel?.pricing).toEqual(bankPricing);
  });

  it('leaves unprefixed custom models untouched', async () => {
    vi.spyOn(repo.aiModelModel, 'getAllModels').mockResolvedValue([
      { abilities: {}, enabled: true, id: 'my-model', providerId: 'openai', type: 'chat' },
    ] as EnabledAiModel[]);

    const [model] = await repo.getEnabledModels();

    expect(model.abilities).toEqual({});
    expect(model.settings).toBeUndefined();
  });
});
