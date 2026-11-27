import type { AIChatModelCard } from '../../types';

export const gemini4HydrogenChatModel: AIChatModelCard = {
  abilities: {
    audio: true,
    functionCall: true,
    reasoning: true,
    search: true,
    structuredOutput: true,
    video: true,
    vision: true,
  },
  // https://aistudio.google.com/docs/models/gemini-4-hydrogen
  contextWindowTokens: 1_048_576,
  description: 'Gemini 4 Hydrogen is optimized for everyday coding and agentic workflows.',
  displayName: 'Gemini 4 Hydrogen',
  family: 'gemini',
  generation: 'gemini-4',
  id: 'gemini-4-hydrogen',
  isOfficial: true,
  maxOutput: 65_536,
  /** Explicit caching is not supported, so there is no cache-write price.
   * @see https://aistudio.google.com/docs/models/gemini-4-hydrogen
   */
  pricing: {
    units: [
      { name: 'textInput_cacheRead', rate: 0.075, strategy: 'fixed', unit: 'millionTokens' },
      { name: 'textInput', rate: 1.5, strategy: 'fixed', unit: 'millionTokens' },
      { name: 'imageInput', rate: 1.5, strategy: 'fixed', unit: 'millionTokens' },
      { name: 'videoInput', rate: 1.5, strategy: 'fixed', unit: 'millionTokens' },
      { name: 'audioInput', rate: 1.5, strategy: 'fixed', unit: 'millionTokens' },
      { name: 'textOutput', rate: 7.5, strategy: 'fixed', unit: 'millionTokens' },
    ],
  },
  releasedAt: '2026-11-12',
  settings: {
    extendParams: ['thinkingLevel5', 'urlContext'],
    searchImpl: 'params',
    searchProvider: 'google',
  },
  type: 'chat',
};
