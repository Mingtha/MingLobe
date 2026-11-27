// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSignupAllowlist } from './useSignupAllowlist';

const { mockUpdateSignupAllowlist } = vi.hoisted(() => ({
  mockUpdateSignupAllowlist: vi.fn(),
}));

let swrState: {
  data: string[] | undefined;
  error?: Error;
  isLoading: boolean;
  isValidating: boolean;
  mutate: ReturnType<typeof vi.fn>;
};

vi.mock('@/libs/swr', () => ({
  useClientDataSWR: () => swrState,
}));

vi.mock('@/services/adminConfig', () => ({
  adminConfigService: {
    getSignupAllowlist: vi.fn(),
    updateSignupAllowlist: mockUpdateSignupAllowlist,
  },
}));

describe('useSignupAllowlist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    swrState = {
      data: undefined,
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(async (value?: unknown) => value),
    };
  });

  it('refuses to add entries while loading or after a fetch failure to prevent overwriting the list', async () => {
    swrState.error = new Error('network error');

    const { result } = renderHook(() => useSignupAllowlist());
    act(() => result.current.setDraft('friend@example.com'));

    expect(result.current.isReady).toBe(false);
    await expect(act(() => result.current.add())).resolves.toBe(false);
    expect(mockUpdateSignupAllowlist).not.toHaveBeenCalled();

    act(() => {
      result.current.retry();
    });
    expect(swrState.mutate).toHaveBeenCalledTimes(1);
  });

  it('appends to the loaded allowlist and clears the draft on success', async () => {
    swrState.data = ['existing@example.com'];
    mockUpdateSignupAllowlist.mockResolvedValueOnce(['existing@example.com', 'new@example.com']);

    const { result } = renderHook(() => useSignupAllowlist());
    act(() => result.current.setDraft('  new@example.com  '));

    expect(result.current.isReady).toBe(true);
    await expect(act(() => result.current.add())).resolves.toBe(true);
    expect(mockUpdateSignupAllowlist).toHaveBeenCalledWith([
      'existing@example.com',
      'new@example.com',
    ]);
    expect(result.current.draft).toBe('');
  });

  it('reports save failure and keeps the draft intact', async () => {
    swrState.data = ['existing@example.com'];
    swrState.mutate = vi.fn().mockRejectedValueOnce(new Error('save failed'));
    const onSaveError = vi.fn();

    const { result } = renderHook(() => useSignupAllowlist(onSaveError));
    act(() => result.current.setDraft('new@example.com'));

    await expect(act(() => result.current.add())).resolves.toBe(false);
    expect(onSaveError).toHaveBeenCalledTimes(1);
    expect(result.current.draft).toBe('new@example.com');
  });
});
