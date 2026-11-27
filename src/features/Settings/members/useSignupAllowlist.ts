import { useState } from 'react';

import { useClientDataSWR } from '@/libs/swr';
import { adminConfigService } from '@/services/adminConfig';

export const SIGNUP_ALLOWLIST_KEY = ['adminConfig', 'signupAllowlist'];

/**
 * Manages the admin signup allowlist with guards preventing writes before the
 * remote list is loaded (avoiding accidental overwrite with an empty array).
 */
export const useSignupAllowlist = (onSaveError?: () => void) => {
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const {
    data: entries,
    error,
    isLoading,
    isValidating,
    mutate,
  } = useClientDataSWR(SIGNUP_ALLOWLIST_KEY, () => adminConfigService.getSignupAllowlist());

  const isReady = !isLoading && !error && entries !== undefined;

  const save = async (next: string[]) => {
    setSaving(true);
    try {
      await mutate(adminConfigService.updateSignupAllowlist(next), { revalidate: false });
      return true;
    } catch {
      onSaveError?.();
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    if (!isReady || saving) return false;
    const value = draft.trim();
    if (!value) return false;
    const ok = await save([...entries, value]);
    if (ok) setDraft('');
    return ok;
  };

  const remove = async (entry: string) => {
    if (!isReady || saving) return false;
    return save(entries.filter((item) => item !== entry));
  };

  return {
    add,
    draft,
    entries,
    error,
    isLoading,
    isReady,
    isValidating,
    remove,
    retry: () => mutate(),
    saving,
    setDraft,
  };
};
