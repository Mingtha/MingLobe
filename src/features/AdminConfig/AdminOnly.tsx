'use client';

import { Button, Center, Empty, Flexbox, Text } from '@lobehub/ui';
import { ShieldCheck } from 'lucide-react';
import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ArticleSkeleton } from '@/components/Skeleton';

import { useAdminStatus } from './useIsAdmin';

interface AdminOnlyProps {
  children: ReactNode;
  description?: string;
  title?: string;
}

/** Renders admin-only settings for the admin, and a "contact the admin" notice for everyone else. */
const AdminOnly = ({ children, description, title }: AdminOnlyProps) => {
  const { t } = useTranslation(['setting', 'common']);
  const { isAdmin, isLoading, isValidating, retry } = useAdminStatus();

  if (isLoading && isAdmin === undefined) {
    return (
      <Flexbox paddingBlock={16}>
        <ArticleSkeleton rows={2} />
      </Flexbox>
    );
  }

  if (isAdmin === undefined) {
    return (
      <Center height="100%" style={{ minHeight: '50vh' }} width="100%">
        <Flexbox align="center" gap={12}>
          <Text type="secondary">{t('adminConfig.loadFailed')}</Text>
          <Button loading={isValidating} size="small" onClick={retry}>
            {t('retry', { ns: 'common' })}
          </Button>
        </Flexbox>
      </Center>
    );
  }

  if (isAdmin) return children;

  return (
    <Center height="100%" style={{ minHeight: '50vh' }} width="100%">
      <Empty
        description={description ?? t('adminConfig.contactAdmin.desc')}
        icon={ShieldCheck}
        style={{ maxWidth: 400 }}
        title={title ?? t('adminConfig.contactAdmin.title')}
      />
    </Center>
  );
};

export default AdminOnly;
