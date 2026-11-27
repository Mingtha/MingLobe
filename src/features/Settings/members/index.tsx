'use client';

import { ActionIcon, Button, Flexbox, Input, Text, toast } from '@lobehub/ui';
import { Form } from '@lobehub/ui/form';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ArticleSkeleton } from '@/components/Skeleton';
import { AdminOnly } from '@/features/AdminConfig';
import SettingHeader from '@/features/Settings/features/SettingHeader';

import MemberList from './MemberList';
import { useSignupAllowlist } from './useSignupAllowlist';

/** Admin-managed list of emails and domains that may sign up. */
const SignupAllowlist = () => {
  const { t } = useTranslation(['setting', 'common']);
  const {
    add,
    draft,
    entries,
    error,
    isLoading,
    isReady,
    isValidating,
    remove,
    retry,
    saving,
    setDraft,
  } = useSignupAllowlist(() => toast.error(t('members.allowlist.saveFailed')));

  return (
    <Form.Group
      collapsible={false}
      desc={t('members.allowlist.desc')}
      title={t('members.allowlist.title')}
      variant="filled"
    >
      <Flexbox gap={12} paddingBlock={8}>
        <Flexbox horizontal gap={8}>
          <Input
            disabled={!isReady || saving}
            placeholder={t('members.allowlist.placeholder')}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPressEnter={add}
          />
          <Button
            disabled={!isReady || !draft.trim() || saving}
            loading={saving}
            type="primary"
            onClick={add}
          >
            {t('members.allowlist.add')}
          </Button>
        </Flexbox>
        {isLoading && entries === undefined ? (
          <ArticleSkeleton rows={2} />
        ) : entries === undefined ? (
          <Flexbox horizontal align="center" gap={8}>
            <Text type="secondary">{t('members.allowlist.loadFailed')}</Text>
            <Button loading={isValidating} size="small" onClick={retry}>
              {t('retry', { ns: 'common' })}
            </Button>
          </Flexbox>
        ) : (
          <>
            {error && (
              <Flexbox horizontal align="center" gap={8}>
                <Text type="secondary">{t('members.allowlist.loadFailed')}</Text>
                <Button loading={isValidating} size="small" onClick={retry}>
                  {t('retry', { ns: 'common' })}
                </Button>
              </Flexbox>
            )}
            {entries.length ? (
              entries.map((entry) => (
                <Flexbox horizontal align="center" justify="space-between" key={entry}>
                  <Text>{entry}</Text>
                  <ActionIcon
                    aria-label={t('members.allowlist.remove')}
                    disabled={!isReady || saving}
                    icon={Trash2}
                    size="small"
                    title={t('members.allowlist.remove')}
                    onClick={() => remove(entry)}
                  />
                </Flexbox>
              ))
            ) : (
              <Text type="secondary">{t('members.allowlist.empty')}</Text>
            )}
          </>
        )}
      </Flexbox>
    </Form.Group>
  );
};

interface PageProps {
  showSettingHeader?: boolean;
}

const Page = ({ showSettingHeader = true }: PageProps) => {
  const { t } = useTranslation('setting');

  return (
    <>
      {showSettingHeader && <SettingHeader title={t('tab.members')} />}
      <AdminOnly description={t('members.contactAdmin.desc')}>
        <Flexbox gap={24}>
          <MemberList />
          <SignupAllowlist />
        </Flexbox>
      </AdminOnly>
    </>
  );
};

export default Page;
