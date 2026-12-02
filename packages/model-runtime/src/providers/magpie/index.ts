import { CURRENT_VERSION } from '@lobechat/const';
import type { ChatModelCard } from '@lobechat/types';
import {
  CHAT_MODEL_IMAGE_GENERATION_PARAMS,
  loadModels,
  MODEL_REASONING_PARAM_LEVELS,
  ModelProvider,
} from 'model-bank';
import { getMagpieCatalogAlias, stripModelIdPrefix } from 'model-bank/modelIdMatch';
import OpenAI from 'openai';

import type { OpenAICompatibleFactoryOptions } from '../../core/openaiCompatible';
import { createOpenAICompatibleRuntime } from '../../core/openaiCompatible';
import type { ChatStreamPayload, ModelListOptions } from '../../types';
import { processMultiProviderModelList } from '../../utils/modelParse';
import type { MagpieModelCard } from './catalogMetadata';
import {
  filterMagpieExtendParams,
  fromMagpie,
  plainName,
  reasoningLevels,
} from './catalogMetadata';

type ModelSettings = NonNullable<ChatModelCard['settings']>;
type BankModel = Awaited<ReturnType<typeof loadModels>>[number];

const DEFAULT_BASE_URL = 'http://127.0.0.1:3425';

/**
 * A magpie id reduced to the key model-bank knows the model by, spelt as magpie
 * spells one when it agrees on it (`internal/provider/group.go`'s `sameModel`):
 * lowercased, without the vendor's or the routing group's prefix, a version's
 * dot as a dash, whitespace, `_` and `-` as one dash, a vendor's snapshot date
 * off.
 */
export const magpieModelKey = (id: string): string => {
  let key = id.trim().toLowerCase();

  // A routing group magpie found goes by two ids: `auto/<model>`, the one it
  // hands out, and `group/auto-<slug>`, the one it keeps. The slug carries
  // `auto-` before the model's name, which the model itself never does.
  if (key.startsWith('group/auto-')) key = key.slice('group/auto-'.length);

  key = stripModelIdPrefix(key);

  key = key.replaceAll(/[\s_-]+/gu, '-');

  // A version's dot, or Fireworks' `p` standing for one (`deepseek-v4p1`), as a
  // dash. Only between two digits, so `gpt-4o` keeps its name and `kimi-k3.1`
  // becomes `kimi-k3-1`, the id magpie serves that model under.
  key = key.replaceAll(/(?<=\d)[.p](?=\d)/g, '-');

  key = key.replace(/[-@]\d{8}$/, '');
  key = key.replace(/[-@]\d{6}$/, '');

  return key;
};

/**
 * The model-bank entry for a magpie id, when one is the same model: matched on
 * the name after the provider prefix, so `workbuddy/kimi-k3-1` reaches
 * `kimi-k3.1`.
 *
 * A routing group reaches one too. `auto/kimi-k3.1` is the pool magpie found for
 * the model of that name across the providers serving it, so what model-bank
 * says of `kimi-k3.1` is what the group serves: it takes tool calls, it sees
 * images. Only the id stays the group's, since that is what a request reaches.
 */
const findKnownModel = (
  id: string,
  index: Map<string, BankModel>,
  byId: Map<string, BankModel>,
): BankModel | undefined => {
  const exact = byId.get(id);
  if (exact) return exact;
  const alias = getMagpieCatalogAlias(id);
  if (alias && byId.has(alias)) return byId.get(alias);

  const key = magpieModelKey(id);
  // Then the spellings an id differs from model-bank's by: a vendor's `MMDD`
  // snapshot (`deepseek-v4.1-flash-1017`), a gateway's `-thinking` alias of the
  // same model, and the `-preview` model-bank still carries.
  const candidates = [
    key,
    key.replace(/[-@](?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/, ''),
    key.replace(/-thinking$/, ''),
    key.replace(/-(?:low|medium|high|xhigh|max)$/, ''),
    `${key}-preview`,
  ];

  for (const candidate of candidates) {
    const known = index.get(candidate);
    if (known) return known;
  }
};

// Presets that serialize directly to `reasoning_effort`, ordered from widest to narrowest
// so any gateway model declaring `reasoning_levels` gets the fullest control it truly supports.
const GENERIC_REASONING_EFFORT_FALLBACKS: (keyof typeof MODEL_REASONING_PARAM_LEVELS)[] = [
  'gpt6ReasoningEffort',
  'codexMaxReasoningEffort',
  'reasoningEffort',
  'kimiK3ReasoningEffort',
  'glm5_2ReasoningEffort',
  'step3_5ReasoningEffort',
];

const fallbackReasoningParam = (model: MagpieModelCard) => {
  const key = magpieModelKey(model.id);
  const levels = reasoningLevels(model);
  if (!levels?.length) return;

  const familyCandidates: (keyof typeof MODEL_REASONING_PARAM_LEVELS)[] =
    /^deepseek-v4(?:-|$)/.test(key)
      ? ['deepseekV4GAReasoningEffort', 'deepseekV4ReasoningEffort']
      : key.startsWith('gemini-')
        ? ['thinkingLevel5', 'thinkingLevel', 'thinkingLevel3', 'thinkingLevel4', 'thinkingLevel2']
        : /^gpt-6(?:-|$)/.test(key)
          ? ['gpt6ReasoningEffort']
          : [];

  const candidates = [...new Set([...familyCandidates, ...GENERIC_REASONING_EFFORT_FALLBACKS])];

  // Only expose a preset if the gateway supports every option it would offer.
  return candidates.find((param) =>
    MODEL_REASONING_PARAM_LEVELS[param].every((level) => levels.includes(level)),
  );
};

/**
 * model-bank's settings for one model, limited to the parts magpie leaves unsaid.
 *
 * `reasoning_levels` says a model thinks, not which parameter turns the
 * strength, and that parameter differs by model family (`gpt5_6ReasoningEffort`,
 * `kimiK3ReasoningEffort`, …), so the one this entry names is what puts the
 * choice in the chat settings at all.
 *
 * The reasoning params go when the user turned thinking off in magpie: the
 * card says `reasoning: false`, and offering a strength beside it would let a
 * choice be made for a model the gateway then pushes back up to its lowest
 * thinking level.
 *
 * `disabledParams` hides controls the vendor refuses. It never reaches a
 * request, since magpie drops what an upstream rejects, but the settings page
 * would otherwise offer a slider that does nothing. `searchImpl` and
 * `searchProvider` stay out: magpie's search is its own, not the vendor's
 * way of implementing it.
 */
const knownSettings = (
  model: MagpieModelCard,
  known: BankModel | undefined,
  thinks: boolean | undefined,
): Pick<ChatModelCard, 'settings'> => {
  const fallback = fallbackReasoningParam(model);
  const levels = reasoningLevels(model);
  const extendParams = filterMagpieExtendParams(model, known?.settings?.extendParams, thinks);
  const usable =
    thinks !== false &&
    fallback &&
    !extendParams.some((param) => Object.hasOwn(MODEL_REASONING_PARAM_LEVELS, param))
      ? [...extendParams, fallback]
      : extendParams;
  const disabledParams: ModelSettings['disabledParams'] = known?.settings?.disabledParams;

  if (!usable.length && !disabledParams && !levels && thinks !== false) return {};

  return {
    settings: {
      ...(usable.length ? { extendParams: usable } : {}),
      ...(disabledParams ? { disabledParams } : {}),
      ...(thinks === false ? { reasoningLevels: [] } : levels ? { reasoningLevels: levels } : {}),
    },
  };
};

/**
 * What magpie serves, as model cards.
 *
 * The gateway's list is the only source: the models come and go with the
 * providers the user turns on there, so nothing is shipped in the card and
 * nothing is kept for a gateway that isn't running. model-bank fills what
 * magpie leaves unsaid, so a model magpie lists without one still takes tool
 * calls as its vendor's entry says. Video models are not imported.
 */
const fetchMagpieModels = async (
  client: OpenAI,
  listOptions?: ModelListOptions,
): Promise<ChatModelCard[]> => {
  // Refresh holds the catalog lock while the gateway responds; bound the HTTP request.
  const timeoutSignal = AbortSignal.timeout(10_000);
  const signal = listOptions?.signal
    ? AbortSignal.any([listOptions.signal, timeoutSignal])
    : timeoutSignal;
  const response = await client.models.list({
    maxRetries: 0,
    query: { kind: 'all' },
    signal,
  });
  const rows = response.data as unknown as MagpieModelCard[];
  if (
    !Array.isArray(rows) ||
    rows.some(
      (row) =>
        typeof row?.id !== 'string' ||
        !row.id.trim() ||
        (row.kind != null && typeof row.kind !== 'string'),
    )
  ) {
    throw new Error('Invalid Magpie model list');
  }

  const bank = await loadModels();
  const preferCard = (existing: BankModel | undefined, next: BankModel) =>
    !existing || (!existing.isOfficial && !!next.isOfficial);
  const chatIndex = new Map<string, BankModel>();
  const imageBankCards = new Map<string, BankModel>();
  const embeddingBankCards = new Map<string, BankModel>();
  const byId = new Map<string, BankModel>();
  for (const model of bank) {
    const key = magpieModelKey(model.id);
    if (model.type === 'image') {
      if (model.parameters && preferCard(imageBankCards.get(key), model))
        imageBankCards.set(key, model);
    } else if (model.type === 'embedding') {
      if (preferCard(embeddingBankCards.get(key), model)) embeddingBankCards.set(key, model);
    } else if (model.type === 'chat') {
      if (preferCard(chatIndex.get(key), model)) chatIndex.set(key, model);
      if (preferCard(byId.get(model.id), model)) byId.set(model.id, model);
    }
  }
  const resolveImageCard = (id: string) => {
    const alias = getMagpieCatalogAlias(id);
    const key = magpieModelKey(id);
    return (
      imageBankCards.get(key) ??
      imageBankCards.get(`${key}:image`) ??
      (alias ? imageBankCards.get(magpieModelKey(alias)) : undefined)
    );
  };
  const resolveEmbeddingCard = (id: string) => {
    const alias = getMagpieCatalogAlias(id);
    const key = magpieModelKey(id);
    return (
      embeddingBankCards.get(key) ??
      embeddingBankCards.get(key.replace(/-preview$/, '')) ??
      (alias ? embeddingBankCards.get(magpieModelKey(alias)) : undefined)
    );
  };
  const images = rows.filter(({ id, kind, supported_endpoint_types }) => {
    if (kind && kind !== 'image') return false;
    // The current image picker cannot require a reference image for edit-only models.
    if (supported_endpoint_types?.length) {
      return supported_endpoint_types.includes('image-generation');
    }
    if (kind === 'image') return true;
    const key = magpieModelKey(id);
    return !!resolveImageCard(id) && !chatIndex.has(key);
  });
  const imageIds = new Set(images.map(({ id }) => id));

  const embeddings = rows.filter(
    ({ id, kind, supported_endpoint_types }) =>
      !imageIds.has(id) &&
      (kind === 'embedding' ||
        (!kind &&
          !!supported_endpoint_types?.length &&
          supported_endpoint_types.every((endpoint) => endpoint === 'embeddings'))),
  );
  const embeddingIds = new Set(embeddings.map(({ id }) => id));

  // One persisted card per ID. Native image/embedding routes win if Magpie lists an ID twice.
  const chats = rows
    .filter(
      ({ id, kind }) => (!kind || kind === 'chat') && !imageIds.has(id) && !embeddingIds.has(id),
    )
    .map((row) => {
      const known = findKnownModel(row.id, chatIndex, byId);
      const card = fromMagpie(row);
      return {
        audio: known?.abilities?.audio,
        description: known?.description,
        functionCall: known?.abilities?.functionCall,
        releasedAt: known?.releasedAt,
        ...card,
        ...knownSettings(row, known, card.reasoning),
        id: row.id,
        type: row.kind === 'chat' ? ('chat' as const) : undefined,
      };
    });

  const imageCards = images.map((row): ChatModelCard => {
    const known = resolveImageCard(row.id);
    const { pricing } = fromMagpie(row);
    const { imageUrl, imageUrls, ...parameters } =
      (known?.parameters as ChatModelCard['parameters'] | undefined) ??
      CHAT_MODEL_IMAGE_GENERATION_PARAMS;
    const canEdit = row.supported_endpoint_types?.includes('image-edit');
    return {
      ...(known?.description ? { description: known.description } : {}),
      displayName: plainName(row) ?? row.id,
      id: row.id,
      parameters: {
        ...parameters,
        ...(canEdit && (imageUrl ? { imageUrl } : { imageUrls: imageUrls ?? { default: [] } })),
      },
      ...(pricing ? { pricing } : {}),
      ...(known?.releasedAt ? { releasedAt: known.releasedAt } : {}),
      type: 'image',
    };
  });

  const embeddingCards = embeddings.map((row): ChatModelCard => {
    const known = resolveEmbeddingCard(row.id);
    const { contextWindowTokens, pricing } = fromMagpie(row);
    const effectiveContext = contextWindowTokens ?? known?.contextWindowTokens;
    return {
      ...(effectiveContext ? { contextWindowTokens: effectiveContext } : {}),
      ...(known?.description ? { description: known.description } : {}),
      displayName: plainName(row) ?? row.id,
      id: row.id,
      ...(pricing ? { pricing } : {}),
      ...(known?.releasedAt ? { releasedAt: known.releasedAt } : {}),
      type: 'embedding',
    };
  });

  // Drop a bare alias only if the list already contains its prefixed equivalent.
  const cards = [...chats, ...imageCards, ...embeddingCards];
  const prefixedNames = new Set(
    cards
      .filter(({ id }) => id.includes('/'))
      .map(({ id, type }) => `${type ?? 'chat'}/${stripModelIdPrefix(id)}`),
  );
  const seen = new Set<string>();
  const unique = cards.filter(({ id, type }) => {
    if (seen.has(id) || (!id.includes('/') && prefixedNames.has(`${type ?? 'chat'}/${id}`)))
      return false;
    seen.add(id);
    return true;
  });

  const routedChats = new Map(
    unique
      .filter(({ type }) => type !== 'image' && type !== 'embedding')
      .map((card) => [card.id, card]),
  );
  const chatCards = await processMultiProviderModelList(
    [...routedChats.values()],
    ModelProvider.Magpie,
  );
  listOptions?.markComplete?.();
  return [
    ...chatCards
      .filter(({ type }) => type === 'chat')
      .map((card) => {
        const routed = routedChats.get(card.id);
        return {
          ...card,
          audio: routed?.audio,
          ...(routed?.files !== undefined ? { files: routed.files } : {}),
          settings: routed?.settings,
        };
      }),
    ...unique.filter(({ type }) => type === 'image' || type === 'embedding'),
  ];
};

const mapMagpieThinkingLevel = ({ effort, thinkingLevel, ...payload }: ChatStreamPayload) => ({
  ...payload,
  reasoning_effort: payload.reasoning_effort ?? thinkingLevel ?? effort,
});

export const params = {
  apiKey: 'placeholder-to-avoid-error',
  baseURL: `${DEFAULT_BASE_URL}/v1`,
  chatCompletion: {
    handlePayload: (payload) =>
      ({
        ...mapMagpieThinkingLevel(payload),
        stream: payload.stream ?? true,
      }) as OpenAI.ChatCompletionCreateParamsStreaming,
    supportsAudioInput: true,
  },
  customClient: {
    // The gateway names the caller by its key (`magpie-<app>`) or else by its
    // User-Agent. The OpenAI SDK builds one from its class name, which a
    // minified build shortens to a single letter, so magpie would count
    // LobeHub's calls under that letter.
    createClient: (options: any) =>
      new OpenAI({
        ...options,
        defaultHeaders: {
          'User-Agent': `lobehub/${CURRENT_VERSION}`,
          ...options?.defaultHeaders,
        },
      }),
  },
  debug: {
    chatCompletion: () => process.env.DEBUG_MAGPIE_CHAT_COMPLETION === '1',
    responses: () => process.env.DEBUG_MAGPIE_RESPONSES === '1',
  },
  models: async ({ client, listOptions }) => fetchMagpieModels(client, listOptions),
  provider: ModelProvider.Magpie,
  responses: { handlePayload: mapMagpieThinkingLevel },
} satisfies OpenAICompatibleFactoryOptions;

export const LobeMagpieAI = createOpenAICompatibleRuntime(params);
