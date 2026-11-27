import { cleanup, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mapFeatureFlagsEnvToState } from '@/config/featureFlags';
import { SettingsTabs } from '@/store/global/initialState';
import { initServerConfigStore, Provider } from '@/store/serverConfig/store';
import { useUserStore } from '@/store/user';

import { SettingsGroupKey, useCategory } from './useCategory';

vi.hoisted(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: vi.fn(() => null),
      removeItem: vi.fn(),
      setItem: vi.fn(),
    },
  });
});

const navigate = vi.fn();
const mockUseIsAdmin = vi.fn<() => boolean | undefined>(() => false);

vi.mock('react-router', () => ({
  useNavigate: () => navigate,
}));

vi.mock('@/features/AdminConfig', () => ({
  useIsAdmin: () => mockUseIsAdmin(),
}));

const createWrapper = (showProvider: boolean) => {
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <Provider
      createStore={() =>
        initServerConfigStore({
          featureFlags: {
            ...mapFeatureFlagsEnvToState({
              provider_settings: true,
            }),
            showProvider,
          },
        })
      }
    >
      {children}
    </Provider>
  );

  return Wrapper;
};

const initialUserStoreState = useUserStore.getState();

afterEach(() => {
  cleanup();
  navigate.mockReset();
  mockUseIsAdmin.mockReset();
  mockUseIsAdmin.mockReturnValue(false);
  useUserStore.setState(initialUserStoreState, true);
});

describe('mobile settings useCategory', () => {
  it('keeps Provider visible and routes to the provider list when provider settings are enabled', () => {
    const { result } = renderHook(() => useCategory(), {
      wrapper: createWrapper(true),
    });

    const provider = result.current
      .flatMap((group) => group.items)
      .find((item) => item.key === SettingsTabs.Provider);

    const keys = result.current.flatMap((group) => group.items.map((item) => item.key));

    expect(provider).toBeDefined();
    expect(keys).not.toContain(SettingsTabs.OAuthApps);

    provider?.onClick?.();

    expect(navigate).toHaveBeenCalledWith('/settings/provider/all');
  });

  it('hides Provider when provider settings are disabled', () => {
    const { result } = renderHook(() => useCategory(), {
      wrapper: createWrapper(false),
    });

    const keys = result.current.flatMap((group) => group.items.map((item) => item.key));

    expect(keys).not.toContain(SettingsTabs.Provider);
  });

  it('shows OAuth Apps when the Labs preference is enabled', () => {
    useUserStore.setState({
      preference: {
        ...initialUserStoreState.preference,
        lab: { ...initialUserStoreState.preference.lab, enableOAuthApps: true },
      },
    });

    const { result } = renderHook(() => useCategory(), {
      wrapper: createWrapper(true),
    });

    const systemGroup = result.current.find((group) => group.key === SettingsGroupKey.System);

    expect(systemGroup?.items.map((item) => item.key)).toContain(SettingsTabs.OAuthApps);
  });

  it('shows Members in the System group only for admins and routes to /settings/members', () => {
    mockUseIsAdmin.mockReturnValue(false);
    const { result: memberResult } = renderHook(() => useCategory(), {
      wrapper: createWrapper(true),
    });
    const memberSystem = memberResult.current.find(
      (group) => group.key === SettingsGroupKey.System,
    );
    expect(memberSystem?.items.map((item) => item.key)).not.toContain(SettingsTabs.Members);

    mockUseIsAdmin.mockReturnValue(true);
    const { result: adminResult } = renderHook(() => useCategory(), {
      wrapper: createWrapper(true),
    });
    const adminSystem = adminResult.current.find((group) => group.key === SettingsGroupKey.System);
    const membersItem = adminSystem?.items.find((item) => item.key === SettingsTabs.Members);

    expect(membersItem).toBeDefined();
    membersItem?.onClick?.();
    expect(navigate).toHaveBeenCalledWith('/settings/members');
  });
});
