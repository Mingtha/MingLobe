import { describe, expect, it } from 'vitest';

import { findModelCard, stripModelIdPrefix } from './modelIdMatch';

const cards = [
  { id: 'gpt-6.1-sol', providerId: 'openai', tag: 'openai' },
  { id: 'gpt-6.1-sol', providerId: 'aihubmix', tag: 'aihubmix' },
  { id: 'claude-opus-5-5', providerId: 'anthropic', tag: 'anthropic' },
  { id: 'anthropic/claude-opus-5-5', providerId: 'openrouter', tag: 'openrouter' },
];

describe('stripModelIdPrefix', () => {
  it('drops everything up to the last slash', () => {
    expect(stripModelIdPrefix('codex/gpt-6.1-sol')).toBe('gpt-6.1-sol');
    expect(stripModelIdPrefix('a/b/c')).toBe('c');
    expect(stripModelIdPrefix('gpt-6.1-sol')).toBe('gpt-6.1-sol');
  });
});

describe('findModelCard', () => {
  it('matches a gateway-prefixed id to the bare card of the same provider', () => {
    expect(findModelCard(cards, 'codex/gpt-6.1-sol', 'openai')?.tag).toBe('openai');
    expect(findModelCard(cards, 'claude/claude-opus-5-5', 'anthropic')?.tag).toBe('anthropic');
  });

  it('falls back to another provider for the bare id', () => {
    expect(findModelCard(cards, 'claude/claude-opus-5-5', 'magpie')?.tag).toBe('anthropic');
  });

  it('prefers an exact id over the prefix-stripped one', () => {
    expect(findModelCard(cards, 'anthropic/claude-opus-5-5', 'openrouter')?.tag).toBe('openrouter');
    expect(findModelCard(cards, 'anthropic/claude-opus-5-5')?.tag).toBe('openrouter');
  });

  it('prefers an official card over a non-official card when falling back across providers', () => {
    const unofficial = { id: 'gpt-6.1-terra', providerId: 'chatgpt', tag: 'chatgpt' };
    const official = {
      id: 'gpt-6.1-terra',
      isOfficial: true,
      providerId: 'openai',
      tag: 'openai',
    };
    expect(findModelCard([unofficial, official], 'codex/gpt-6.1-terra', 'anthropic')?.tag).toBe(
      'openai',
    );
  });

  it('matches confirmed gateway aliases across providers without changing the request ID', () => {
    const deepseek = { id: 'deepseek-flash', isOfficial: true, providerId: 'deepseek' };
    const banana = {
      id: 'gemini-3-pro-image-preview:image',
      isOfficial: true,
      providerId: 'google',
      type: 'image',
    };
    const id = 'fastai/deepseek-v4.1-flash-1017';
    expect(findModelCard([deepseek, banana], id, 'magpie')).toBe(deepseek);
    expect(findModelCard([deepseek], 'group/auto-deepseek-v4-1-flash', 'magpie')).toBe(deepseek);
    expect(findModelCard([deepseek], id, 'openai')).toBe(deepseek);
    expect(findModelCard([banana], 'ai-studio/gemini-3-pro-image', 'magpie', 'image')).toBe(banana);
  });

  it('matches an image card with :image suffix when type is image', () => {
    const chat = {
      id: 'gemini-nano-banana-2.1',
      isOfficial: true,
      providerId: 'google',
      type: 'chat',
    };
    const image = {
      id: 'gemini-nano-banana-2.1:image',
      isOfficial: true,
      providerId: 'google',
      type: 'image',
    };
    expect(
      findModelCard([chat, image], 'ai-studio/gemini-nano-banana-2.1', 'magpie', 'image'),
    ).toBe(image);
  });

  it('does not fall back to a chat card for an unmatched image ID', () => {
    expect(
      findModelCard([{ ...cards[0], type: 'chat' }], cards[0].id, 'openai', 'image'),
    ).toBeUndefined();
  });

  it('returns undefined when neither id is known', () => {
    expect(findModelCard(cards, 'codex/unknown-model', 'openai')).toBeUndefined();
    expect(findModelCard(cards, 'unknown-model')).toBeUndefined();
  });
});
