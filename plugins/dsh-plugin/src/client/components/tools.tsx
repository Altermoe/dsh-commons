/**
 * Session tool list: the always-on catalog tool plus capability tools the user
 * enabled from this panel.
 * @module
 */
import type { ReactNode } from 'react';
import type { RequestState, ToolsPayload, Translate } from '../types.js';
import { Button, Empty, ErrorBlock, Section, SectionHead } from './primitives.js';
import { SkeletonBlocks } from './skeleton.js';

/** Props of the enabled-tools section. */
export interface ToolsSectionProps {
  t: Translate;
  tools: RequestState<ToolsPayload>;
  disable: (toolName: string) => void;
  sessionActive: boolean;
}

/** Tool list of the current session: the catalog tool plus enabled capability tools. */
export function ToolsSection({ t, tools, disable, sessionActive }: ToolsSectionProps): ReactNode {
  if (!sessionActive) {
    return (
      <Section title={t('Enabled tools in this session')}>
        <p className="dshc-u-muted">{t('Enable needs a live session.')}</p>
      </Section>
    );
  }
  const list = Array.isArray(tools.data?.tools) ? tools.data.tools : [];
  let body: ReactNode;
  if (tools.phase === 'loading') body = <SkeletonBlocks t={t} count={2} />;
  else if (tools.phase === 'error') {
    body = tools.error === null ? null : <ErrorBlock t={t} failure={tools.error} />;
  } else if (list.length === 0) {
    body = <Empty text={t('Enable a peer capability from the catalog to add a tool.')} />;
  } else {
    body = (
      <div className="dshc-u-list">
        {list.map((tool) => (
          <div className="dshc-u-listitem" key={tool.toolName}>
            <div className="dshc-u-row">
              <span className="dshc-u-code">{String(tool.toolName ?? '?')}</span>
              <span className="dshc-u-spacer" />
              <Button small label={t('Disable')} onClick={() => disable(tool.toolName)} />
            </div>
            <span className="dshc-u-muted dshc-u-code">
              {`${tool.node ?? '?'} · ${tool.capabilityId ?? '?'}@${tool.version ?? '?'}${tool.title ? ` · ${tool.title}` : ''}`}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="dshc-u-section">
      <SectionHead title={t('Enabled tools in this session')}>
        {tools.data?.catalogTool ? (
          <span className="dshc-u-badge">{tools.data.catalogTool}</span>
        ) : null}
      </SectionHead>
      {body}
    </div>
  );
}
