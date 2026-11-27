import { useClientDataSWR } from '@/libs/swr';
import { adminConfigService } from '@/services/adminConfig';

const ADMIN_STATUS_KEY = ['adminConfig', 'status'];

/** Admin status with loading/error state and retry helper for guarded views. */
export const useAdminStatus = () => {
  const { data, error, isLoading, isValidating, mutate } = useClientDataSWR(ADMIN_STATUS_KEY, () =>
    adminConfigService.getAdminStatus(),
  );

  return {
    error,
    isAdmin: data?.isAdmin,
    isLoading,
    isValidating,
    retry: () => mutate(),
  };
};

/** Whether the signed-in account is the `ADMIN_EMAIL` admin; `undefined` while loading. */
export const useIsAdmin = () => useAdminStatus().isAdmin;
