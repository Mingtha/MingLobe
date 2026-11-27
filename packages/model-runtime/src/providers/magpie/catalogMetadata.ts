import type { ChatModelCard } from '@lobechat/types';
import type { ExtendParamsType } from 'model-bank/aiModel';
import { MODEL_REASONING_EXTEND_PARAMS, MODEL_REASONING_PARAM_LEVELS } from 'model-bank/aiModel';

const reasoningParams = new Set<string>([
  ...MODEL_REASONING_EXTEND_PARAMS,
  'enableAdaptiveThinking',
  'enableReasoning',
  'preserveThinking',
  'reasoningBudgetToken',
  'reasoningBudgetToken32k',
  'reasoningBudgetToken80k',
  'thinking',
  'thinkingBudget',
]);

export const filterMagpieExtendParams = (
  model: MagpieModelCard,
  params: readonly ExtendParamsType[] | undefined,
  thinks: boolean | undefined,
) => {
  const levels = reasoningLevels(model);
  return (params ?? []).filter((param) => {
    if (thinks === false && reasoningParams.has(param)) return false;
    if (Array.isArray(model.supported_parameters)) {
      if (param === 'urlContext') return model.supported_parameters.includes('url_context');
      if (param === 'textVerbosity') return model.supported_parameters.includes('verbosity');
    }
    if (
      !levels?.length ||
      param === 'reasoningMode' ||
      !Object.hasOwn(MODEL_REASONING_PARAM_LEVELS, param)
    ) {
      return true;
    }
    return MODEL_REASONING_PARAM_LEVELS[param as keyof typeof MODEL_REASONING_PARAM_LEVELS].every(
      (level) => levels.includes(level),
    );
  });
};

/**
 * One row of magpie's `GET /v1/models`.
 *
 * magpie serves every model the user has as `provider/model`, so an id is not
 * the vendor's own: `workbuddy/kimi-k3-1`, a routing group's `group/<id>` or
 * `auto/<model>`, and, with bare ids turned on, the model's name alone.
 *
 * The specs magpie can rewrite belong to magpie. Its window and reply limit
 * come from the vendor's list or models.dev and then from what the user set;
 * whether it takes images and which reasoning levels it has are the user's to
 * override too. Everything magpie neither lists nor rewrites is read from
 * model-bank.
 */
export interface MagpieModelCard {
  context_length?: number;
  context_window?: number;
  description?: string;
  /** The user's name for the model, else the vendor's. */
  display_name?: string;
  id: string;
  /** `image` or `video` for a model called on its own route; a chat model has none. */
  kind?: string;
  /** The model's name as magpie's own lists label it, `· provider` and all. */
  magpie_label?: string;
  max_input_tokens?: number;
  max_output_tokens?: number;
  modalities?: {
    input?: string[];
    output?: string[];
  };
  native_endpoints?: string[];
  object?: string;
  owned_by?: string;
  pricing?: Record<string, unknown>;
  /** A model thinks when it has levels, or says so. */
  reasoning?: boolean;
  reasoning_levels?: string[];
  supported_endpoint_types?: string[];
  supported_parameters?: string[];
  supported_reasoning_levels?: { effort: string }[];
  tool_call?: boolean;
}

/**
 * magpie's own fields for one model, laid over model-bank's.
 *
 * Only what magpie can rewrite is written here, since a field this card hands
 * over wins over model-bank's. An omitted field keeps the catalog fallback.
 */
export const reasoningLevels = (model: MagpieModelCard) => {
  const levels = Array.isArray(model.reasoning_levels)
    ? model.reasoning_levels
    : Array.isArray(model.supported_reasoning_levels)
      ? model.supported_reasoning_levels.map((level) => level?.effort)
      : undefined;
  return levels?.filter((level) => typeof level === 'string' && level !== '');
};

export const isMagpieCatalogRow = (model: { id: string } & Record<string, unknown>): boolean =>
  typeof model.magpie_label === 'string' && model.magpie_label.length > 0;

const parsePerMillionPrice = (value: unknown): number | undefined => {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return undefined;
  const rate = Number(value) * 1e6;
  return Number.isFinite(rate) && rate >= 0 ? Number(rate.toPrecision(6)) : undefined;
};

const isTokenLimit = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;

const formatMagpiePricing = (
  pricing?: Record<string, unknown>,
): ChatModelCard['pricing'] | undefined => {
  if (!pricing || typeof pricing !== 'object') return undefined;
  const units: NonNullable<ChatModelCard['pricing']>['units'] = [];
  const entries: Array<[string, NonNullable<ChatModelCard['pricing']>['units'][number]['name']]> = [
    ['prompt', 'textInput'],
    ['completion', 'textOutput'],
    ['input_cache_read', 'textInput_cacheRead'],
    ['input_cache_write', 'textInput_cacheWrite'],
  ];
  for (const [key, name] of entries) {
    const rate = parsePerMillionPrice(pricing[key]);
    if (rate !== undefined) {
      units.push({ name, rate, strategy: 'fixed', unit: 'millionTokens' });
    }
  }
  return units.length > 0 ? { units } : undefined;
};

export const fromMagpie = (model: MagpieModelCard): Partial<ChatModelCard> => {
  const contextWindow = [model.context_length, model.context_window, model.max_input_tokens].find(
    isTokenLimit,
  );

  // Omitted metadata leaves model-bank's fallback intact; explicit false wins.
  const { input, output } = model.modalities ?? {};
  const params = Array.isArray(model.supported_parameters) ? model.supported_parameters : undefined;
  const functionCall =
    typeof model.tool_call === 'boolean' ? model.tool_call : params?.includes('tools');
  const pricing = formatMagpiePricing(model.pricing);

  // A model thinks when magpie says so, or when it kept reasoning levels for it.
  // Its `false` is the user switching reasoning off, which must survive rather
  // than fall back to model-bank's answer.
  const levels = reasoningLevels(model);
  const thinks =
    typeof model.reasoning === 'boolean'
      ? model.reasoning
      : levels?.length
        ? true
        : params?.includes('reasoning');

  return {
    displayName: plainName(model),
    ...(functionCall === undefined ? {} : { functionCall }),
    ...(contextWindow ? { contextWindowTokens: contextWindow } : {}),
    ...(isTokenLimit(model.max_output_tokens) ? { maxOutput: model.max_output_tokens } : {}),
    ...(pricing ? { pricing } : {}),
    ...(Array.isArray(input) && {
      audio: input.includes('audio'),
      ...(input.includes('pdf') || input.includes('file') ? { files: true } : {}),
      video: input.includes('video'),
      vision: input.includes('image'),
    }),
    ...(Array.isArray(output) && { imageOutput: output.includes('image') }),
    ...(thinks === undefined ? {} : { reasoning: thinks }),
  };
};

/** What magpie appends to a routing group's label, which LobeHub says by its tag. */
const ROUTING_GROUP_SUFFIX = ' · routing group';

/**
 * The name magpie gives a model, without the `· routing group` it appends: the
 * tag says that, drawn from the id.
 *
 * A `· provider` suffix stays. Two vendors serving one model are both listed
 * under magpie, so the row alone cannot tell them apart. Without the suffix the
 * picker shows two entries of one name with nothing to choose between them.
 */
export const plainName = (model: MagpieModelCard): string | undefined => {
  const label = model.magpie_label;
  if (!label) return model.display_name;

  return label.endsWith(ROUTING_GROUP_SUFFIX)
    ? label.slice(0, -ROUTING_GROUP_SUFFIX.length)
    : label;
};
