/**
 * Invoke surface: one peer capability, an explicit JSON body, and an optional
 * idempotency key. Results render the Host envelope as plain text.
 * @module
 */
import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { failureOf, invalidJson, jsonText, postJson, useRequest } from '../api.js';
import type {
  CatalogEntry,
  CatalogPayload,
  InvokeOutcome,
  NodeHealth,
  Translate,
} from '../types.js';
import {
  Button,
  Empty,
  ErrorBlock,
  Field,
  KV,
  Loading,
  Section,
  TextArea,
  TextInput,
} from './primitives.js';

/** Capability option key: `<id>@<version>`. */
function capabilityKey(entry: CatalogEntry): string {
  return `${entry.manifest?.id}@${entry.manifest?.version}`;
}

/** Render one invoke response: success envelope, failure envelope, or raw fallback. */
function InvokeResult({ t, outcome }: { t: Translate; outcome: InvokeOutcome }): ReactNode {
  if (outcome.phase === 'loading') return <Loading t={t} />;
  if (outcome.phase === 'error') {
    return outcome.error === null ? null : <ErrorBlock t={t} failure={outcome.error} />;
  }
  const result = outcome.result;
  if (result === null) return null;
  if (result.ok && result.response) {
    const response = result.response;
    return (
      <div className="dshc-u-form">
        <KV
          label={t('status: {status}', { status: response.status })}
          value={t('requestId: {requestId}', { requestId: response.requestId })}
        />
        <KV
          label={t('attempts: {count}', { count: result.attempts ?? 0 })}
          value={t('{duration} ms', { duration: response.durationMs ?? 0 })}
        />
        <pre className="dshc-u-json">{jsonText(response.output)}</pre>
      </div>
    );
  }
  if (!result.ok && result.error) {
    const retryable = t('retryable: {value}', {
      value: result.retryable === true ? 'yes' : 'no',
    });
    return (
      <div className="dshc-u-error">
        <span className="dshc-u-errorcode">{String(result.error.code ?? 'INVOKE_FAILED')}</span>
        <p className="dshc-u-muted">{String(result.error.message ?? '')}</p>
        <KV
          label={t('status: {status}', { status: result.status })}
          value={t('attempts: {count}', { count: result.attempts ?? 0 })}
        />
        <span className="dshc-u-muted">{retryable}</span>
        {result.error.details === undefined ? null : (
          <pre className="dshc-u-json">{jsonText(result.error.details)}</pre>
        )}
      </div>
    );
  }
  return <pre className="dshc-u-json">{jsonText(result)}</pre>;
}

/** Props of the invoke section. */
export interface InvokeSectionProps {
  t: Translate;
  peers: NodeHealth[];
}

/** Invoke one peer capability with an explicit JSON body and optional idempotency key. */
export function InvokeSection({ t, peers }: InvokeSectionProps): ReactNode {
  const [peerAlias, setPeerAlias] = useState(peers[0]?.alias ?? '');
  const [capability, setCapability] = useState('');
  const [payload, setPayload] = useState('{}');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [catalog, runCatalog] = useRequest<CatalogPayload>();
  const [outcome, setOutcome] = useState<InvokeOutcome>({
    phase: 'idle',
    result: null,
    error: null,
  });
  const loadCatalog = useCallback(() => {
    if (peerAlias !== '') {
      void runCatalog(() =>
        postJson<CatalogPayload>('catalog', { action: 'peer', node: peerAlias }),
      );
    }
  }, [peerAlias, runCatalog]);
  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);
  const entries = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
  const chosen = entries.find((entry) => capabilityKey(entry) === capability) ?? null;
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (chosen === null) return;
    let input: unknown;
    try {
      input = payload.trim() === '' ? {} : JSON.parse(payload);
    } catch {
      setOutcome({ phase: 'error', result: null, error: invalidJson(t) });
      return;
    }
    const body: {
      node: string;
      capabilityId: string;
      version: string;
      input: unknown;
      idempotencyKey?: string;
    } = {
      node: peerAlias,
      capabilityId: chosen.manifest.id,
      version: chosen.manifest.version,
      input,
    };
    if (idempotencyKey.trim() !== '') body.idempotencyKey = idempotencyKey.trim();
    setOutcome({ phase: 'loading', result: null, error: null });
    try {
      const data = await postJson<{ result?: InvokeOutcome['result'] }>('invoke', body);
      setOutcome({ phase: 'ready', result: data?.result ?? null, error: null });
    } catch (error) {
      setOutcome({ phase: 'error', result: null, error: failureOf(error) });
    }
  };
  let capabilityRow: ReactNode;
  if (entries.length === 0) {
    if (catalog.phase === 'error') {
      capabilityRow =
        catalog.error === null ? null : (
          <ErrorBlock t={t} failure={catalog.error} onRetry={loadCatalog} />
        );
    } else if (catalog.phase === 'loading') {
      capabilityRow = <Loading t={t} />;
    } else {
      capabilityRow = <Empty text={t('This node published no capabilities.')} />;
    }
  } else {
    capabilityRow = (
      <Field label={t('Capability')}>
        <select
          className="dshc-u-select"
          value={capability}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => setCapability(event.target.value)}
        >
          <option value="">—</option>
          {entries.map((entry) => (
            <option key={capabilityKey(entry)} value={capabilityKey(entry)}>
              {`${entry.manifest?.title ?? entry.manifest?.id} (${entry.manifest?.id}@${entry.manifest?.version})`}
            </option>
          ))}
        </select>
      </Field>
    );
  }
  return (
    <Section title={t('Invoke a peer capability')}>
      <form className="dshc-u-form" onSubmit={(event) => void submit(event)}>
        {peers.length === 0 ? (
          <p className="dshc-u-muted">{t('No peer configured.')}</p>
        ) : (
          <Field label={t('Peer')}>
            <div className="dshc-u-actions">
              {peers.map((peer) => (
                <Button
                  key={peer.alias}
                  small
                  primary={peer.alias === peerAlias}
                  label={peer.alias}
                  onClick={() => setPeerAlias(peer.alias)}
                />
              ))}
            </div>
          </Field>
        )}
        {capabilityRow}
        <Field label={t('Input (JSON)')}>
          <TextArea value={payload} onChange={setPayload} placeholder="{}" />
        </Field>
        <Field label={t('Idempotency key (optional)')}>
          <TextInput value={idempotencyKey} onChange={setIdempotencyKey} placeholder="" />
        </Field>
        <span className="dshc-u-muted">
          {t('An idempotency key lets the SDK retry safely; empty disables retries.')}
        </span>
        <Button
          type="submit"
          primary
          label={t('Invoke')}
          disabled={outcome.phase === 'loading' || chosen === null}
        />
      </form>
      <InvokeResult t={t} outcome={outcome} />
    </Section>
  );
}
