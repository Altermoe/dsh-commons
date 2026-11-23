import type { ReactNode } from 'react';
import { useImApp } from '../im/context.js';
import { EmptyState, ListRow, Section } from '../im/primitives.js';
import { InfoNote } from '../im/settings/shared.js';
import { Button, ErrorBlock, Loading } from './primitives.js';

/** List the tools available to the assistant in the current session. */
export function ToolsSection(): ReactNode {
  const { t, capability } = useImApp();
  const { actionError, busy, enabledTools, status, tools } = capability;
  if (capability.sessionId === undefined) {
    return (
      <EmptyState
        icon="sparkle"
        title={t('Open Commons from a chat to manage its tools')}
        text={t('Tools you add are available to the assistant in that chat.')}
      />
    );
  }
  if (status.data?.configured !== true) {
    return <EmptyState icon="sparkle" title={t('Commons is not configured yet')} />;
  }
  return (
    <>
      {actionError === null ? null : (
        <div className="dshc-im-pad">
          <ErrorBlock t={t} failure={actionError} />
        </div>
      )}
      <Section title={t('Available to the assistant in this chat')}>
        {tools.data?.catalogTool ? (
          <ListRow
            icon="search"
            title={t('Look up capabilities')}
            subtitle={t('Built-in catalog search')}
          />
        ) : null}
        {tools.error !== null ? (
          <div className="dshc-im-pad">
            <ErrorBlock t={t} failure={tools.error} onRetry={() => capability.refresh()} />
          </div>
        ) : tools.phase === 'idle' || tools.phase === 'loading' ? (
          <div className="dshc-im-pad">
            <Loading t={t} />
          </div>
        ) : enabledTools.length === 0 ? (
          <InfoNote>
            {t('No extra tools are enabled. Open a capability below to see if you can add it.')}
          </InfoNote>
        ) : (
          enabledTools.map((tool) => (
            <ListRow
              key={tool.toolName}
              icon="sparkle"
              title={tool.title || tool.capabilityId || tool.toolName}
              subtitle={
                capability.nodes.find(({ alias }) => alias === tool.node)?.name ?? tool.node
              }
              right={
                <Button
                  small
                  label={t('Disable')}
                  disabled={busy !== ''}
                  onClick={() => capability.disable(tool.toolName)}
                />
              }
            />
          ))
        )}
      </Section>
    </>
  );
}
