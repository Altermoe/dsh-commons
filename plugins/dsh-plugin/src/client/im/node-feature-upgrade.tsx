import {
  NODE_SERVER_FEATURES,
  serverVersionAtLeast,
  type NodeServerFeature,
} from '@dsh-commons/protocol/node-features';
import type { ReactNode } from 'react';
import { useImApp } from './context.js';
import { PrimaryButton, Section, TextButton } from './primitives.js';
import { InfoNote } from './settings/shared.js';

export function NodeFeatureUpgrade({
  feature,
  serverVersion,
  title,
  action,
  checking,
  onCheck,
}: {
  feature: NodeServerFeature;
  serverVersion?: string;
  title: string;
  action: string;
  checking: boolean;
  onCheck: () => void;
}): ReactNode {
  const { t } = useImApp();
  const minimum = NODE_SERVER_FEATURES[feature];
  const instruction =
    serverVersion && serverVersionAtLeast(serverVersion, minimum)
      ? t(
          'This feature requires a Commons server build with support from version {minimum}. Ask the node administrator to check the deployment, then check again.',
          { minimum },
        )
      : t(
          'This feature requires Commons server {minimum} or later. Ask the node administrator to upgrade the server, then check again.',
          { minimum },
        );
  return (
    <Section title={title}>
      <InfoNote role="status">
        {serverVersion && (
          <>{t('Current server version {current}.', { current: serverVersion })} </>
        )}
        {instruction}
      </InfoNote>
      <div className="dshc-im-settings-actions">
        <PrimaryButton label={action} disabled />
        <TextButton label={t('Check again')} disabled={checking} onClick={onCheck} />
      </div>
    </Section>
  );
}
