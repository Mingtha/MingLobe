import { gptImage2Schema } from '../../const/imageParameters';
import type { AIImageModelCard } from '../../types/aiModel';
import { gptImage26Schema } from './gptImage26Parameters';

const GPT_IMAGE_2_FAMILY_PRICING: NonNullable<AIImageModelCard['pricing']> = {
  units: [
    { name: 'textInput', rate: 5, strategy: 'fixed', unit: 'millionTokens' },
    { name: 'textInput_cacheRead', rate: 1.25, strategy: 'fixed', unit: 'millionTokens' },
    { name: 'imageInput', rate: 8, strategy: 'fixed', unit: 'millionTokens' },
    { name: 'imageInput_cacheRead', rate: 2, strategy: 'fixed', unit: 'millionTokens' },
    { name: 'imageOutput', rate: 30, strategy: 'fixed', unit: 'millionTokens' },
  ],
};

/**
 * Neutral bare-ID image cards for gateways that route `gpt-image-2.5` / `gpt-image-2.6`
 * without naming the Sunburst or Flare variant. Both variants share the exact same
 * parameter schema, release date, and official token rates.
 */
export const gptImageGatewayAliasModels: AIImageModelCard[] = [
  {
    description:
      'GPT Image 2.6 generates and edits images from text and image inputs, supporting quality levels, PNG/GIF output, and up to 4K sizes.',
    displayName: 'GPT Image 2.6',
    id: 'gpt-image-2.6',
    isOfficial: true,
    parameters: gptImage26Schema,
    pricing: GPT_IMAGE_2_FAMILY_PRICING,
    releasedAt: '2026-11-04',
    type: 'image',
  },
  {
    description:
      'GPT Image 2.5 generates and edits images from text and image inputs with high fidelity and up to 4K sizes.',
    displayName: 'GPT Image 2.5',
    id: 'gpt-image-2.5',
    isOfficial: true,
    parameters: gptImage2Schema,
    pricing: GPT_IMAGE_2_FAMILY_PRICING,
    releasedAt: '2026-09-08',
    type: 'image',
  },
];
