/**
 * Session tool list: the always-on catalog tool plus capability tools the user
 * enabled from this panel.
 * @module
 */
import type { ReactNode } from 'react';
import type { RequestState, ToolsPayload, Translate } from '../types.js';
import { Button, Empty, ErrorBlock, Loading, Section, SectionHead } from './primitives.js';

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
        <p className="dshc-muted">{t('Enable needs a live session.')}</p>
      </Section>
    );
  }
  const list = Array.isArray(tools.data?.tools) ? tools.data.tools : [];
  let body: ReactNode;
  if (tools.phase === 'loading') body = <Loading t={t} />;
  else if (tools.phase === 'error') {
    body = tools.error === null ? null : <ErrorBlock t={t} failure={tools.error} />;
  } else if (list.length === 0) {
    body = <Empty text={t('Enable a peer capability from the catalog to add a tool.')} />;
  } else {
    body = (
      <div className="dshc-list">
        {list.map((tool) => (
          <div className="dshc-list-item" key={tool.toolName}>
            <div className="dshc-line">
              <span className="dshc-code">{String(tool.toolName ?? '?')}</span>
              <span className="dshc-spacer" />
              <Button small label={t('Disable')} onClick={() => disable(tool.toolName)} />
            </div>
            <span className="dshc-muted dshc-code">
              {`${tool.node ?? '?'} · ${tool.capabilityId ?? '?'}@${tool.version ?? '?'}${tool.title ? ` · ${tool.title}` : ''}`}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="dshc-section">
      <SectionHead title={t('Enabled tools in this session')}>
        {tools.data?.catalogTool ? (
          <span className="dshc-badge">{tools.data.catalogTool}</span>
        ) : null}
      </SectionHead>
      {body}
    </div>
  );
}
