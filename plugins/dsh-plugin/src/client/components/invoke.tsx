import { useCallback, useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  failureOf,
  invalidJson,
  isInitialRequest,
  jsonText,
  postJson,
  useRequest,
} from '../api.js';
import type {
  CatalogEntry,
  CatalogPayload,
  InvokeOutcome,
  Manifest,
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
  TextArea,
  TextInput,
} from './primitives.js';
import { SkeletonBlocks } from './skeleton.js';

/** Capability option key. */
function capabilityKey(entry: CatalogEntry): string {
  return `${entry.manifest.id}@${entry.manifest.version}`;
}

interface RequestField {
  name: string;
  label: string;
  description?: string;
  type: 'string' | 'number' | 'integer' | 'boolean';
  required: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Simple object inputs can be entered in a form. Other schemas use the JSON editor. */
function requestFields(schema: unknown): RequestField[] | null {
  if (schema === undefined) return [];
  if (!isRecord(schema) || schema.type !== 'object' || !isRecord(schema.properties)) return null;
  const { properties } = schema;
  const required: unknown[] = Array.isArray(schema.required) ? schema.required : [];
  if (required.some((name) => typeof name !== 'string' || !Object.hasOwn(properties, name))) {
    return null;
  }
  const fields: RequestField[] = [];
  for (const [name, spec] of Object.entries(properties)) {
    if (!isRecord(spec)) return null;
    const { type, title, description } = spec;
    if (type !== 'string' && type !== 'number' && type !== 'integer' && type !== 'boolean')
      return null;
    fields.push({
      name,
      type,
      label: typeof title === 'string' && title !== '' ? title : name,
      description: typeof description === 'string' ? description : undefined,
      required: required.includes(name),
    });
  }
  return fields;
}

/** Build the request from the fields the user filled in. */
function formInput(fields: RequestField[], form: HTMLFormElement): Record<string, unknown> {
  const values = new FormData(form);
  const entries: [string, unknown][] = [];
  for (const field of fields) {
    const value = values.get(field.name);
    if (value === null || value === '') continue;
    if (field.type === 'string') entries.push([field.name, value]);
    else if (field.type === 'boolean') entries.push([field.name, value === 'true']);
    else entries.push([field.name, Number(value)]);
  }
  return Object.fromEntries(entries);
}

function ParameterField({ field, t }: { field: RequestField; t: Translate }): ReactNode {
  const label = field.required ? t('{field} (required)', { field: field.label }) : field.label;
  return (
    <Field label={label}>
      {field.type === 'boolean' ? (
        <select
          className="dshc-u-select"
          name={field.name}
          defaultValue=""
          required={field.required}
        >
          <option value="">{t('Choose a value')}</option>
          <option value="true">{t('Yes')}</option>
          <option value="false">{t('No')}</option>
        </select>
      ) : (
        <input
          className="dshc-u-input"
          name={field.name}
          type={field.type === 'string' ? 'text' : 'number'}
          step={field.type === 'integer' ? 1 : 'any'}
          required={field.required}
        />
      )}
      {field.description ? <span className="dshc-u-muted">{field.description}</span> : null}
    </Field>
  );
}

function InvokeResult({ t, outcome }: { t: Translate; outcome: InvokeOutcome }): ReactNode {
  if (outcome.phase === 'loading') return <Loading t={t} />;
  if (outcome.error !== null) return <ErrorBlock t={t} failure={outcome.error} />;
  const result = outcome.result;
  if (result === null) return null;
  if (result.ok && result.response) {
    const { output, status, requestId, durationMs } = result.response;
    return (
      <div className="dshc-u-listitem" role="status">
        <strong>{t('Request succeeded')}</strong>
        <pre className="dshc-u-json">{typeof output === 'string' ? output : jsonText(output)}</pre>
        <details className="dshc-im-commons-details">
          <summary>{t('Technical details')}</summary>
          <KV label={t('Status')} value={status} />
          <KV label={t('Request ID')} value={requestId} />
          <KV label={t('Attempts')} value={result.attempts} />
          <KV label={t('Duration')} value={t('{duration} ms', { duration: durationMs ?? 0 })} />
        </details>
      </div>
    );
  }
  if (!result.ok && result.error) {
    return (
      <div className="dshc-u-error" role="alert">
        <strong>{t('The request failed')}</strong>
        <p className="dshc-u-muted">{String(result.error.message ?? '')}</p>
        <details className="dshc-im-commons-details">
          <summary>{t('Technical details')}</summary>
          <KV label={t('Error code')} value={String(result.error.code ?? 'INVOKE_FAILED')} />
          <KV label={t('Status')} value={result.status} />
          <KV label={t('Attempts')} value={result.attempts} />
          <KV label={t('Retryable')} value={result.retryable === true ? t('Yes') : t('No')} />
          {result.error.details === undefined ? null : (
            <pre className="dshc-u-json">{jsonText(result.error.details)}</pre>
          )}
        </details>
      </div>
    );
  }
  return <pre className="dshc-u-json">{jsonText(result)}</pre>;
}

/** The request form is scoped to the selected node and exact capability version. */
function InvokeForm({
  t,
  peer,
  manifest,
}: {
  t: Translate;
  peer: string;
  manifest: Manifest;
}): ReactNode {
  const schema = manifest.input?.schema;
  const fields = requestFields(schema);
  const [customInput, setCustomInput] = useState(false);
  const [payload, setPayload] = useState<string>();
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [outcome, setOutcome] = useState<InvokeOutcome>({
    phase: 'idle',
    result: null,
    error: null,
  });
  const usesJson = fields === null || customInput;
  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (outcome.phase === 'loading') return;
    let input: unknown;
    try {
      input = usesJson
        ? JSON.parse(payload?.trim() || '{}')
        : formInput(fields, event.currentTarget);
    } catch {
      setOutcome({ phase: 'error', result: null, error: invalidJson(t) });
      return;
    }
    const key = idempotencyKey.trim();
    const body = {
      node: peer,
      capabilityId: manifest.id,
      version: manifest.version,
      input,
      ...(key === '' ? {} : { idempotencyKey: key }),
    };
    setOutcome({ phase: 'loading', result: null, error: null });
    try {
      const data = await postJson<{ result?: InvokeOutcome['result'] }>('invoke', body);
      setOutcome({ phase: 'ready', result: data?.result ?? null, error: null });
    } catch (error) {
      setOutcome({ phase: 'error', result: null, error: failureOf(error) });
    }
  };
  return (
    <>
      <form className="dshc-u-form" onSubmit={(event) => void submit(event)}>
        {manifest.description ? (
          <p className="dshc-im-commons-copy">{manifest.description}</p>
        ) : null}
        {fields === null || fields.length === 0 ? null : (
          <fieldset className="dshc-im-commons-fields" disabled={usesJson} hidden={usesJson}>
            {fields.map((field) => (
              <ParameterField key={field.name} field={field} t={t} />
            ))}
          </fieldset>
        )}
        {usesJson ? (
          <Field label={t('Request data (JSON)')}>
            <TextArea value={payload ?? '{}'} onChange={setPayload} />
          </Field>
        ) : null}
        <details className="dshc-im-commons-details" open={fields === null || undefined}>
          <summary>{t('Advanced request options')}</summary>
          {fields === null ? null : (
            <label className="dshc-im-commons-check">
              <input
                type="checkbox"
                checked={customInput}
                onChange={(event) => {
                  if (payload === undefined && fields.length > 0 && event.currentTarget.checked) {
                    const form = event.currentTarget.form;
                    if (form !== null) setPayload(jsonText(formInput(fields, form)));
                  }
                  setCustomInput(event.currentTarget.checked);
                }}
              />
              {t('Enter request data as JSON')}
            </label>
          )}
          {schema === undefined ? null : (
            <details className="dshc-im-commons-details">
              <summary>{t('Expected request format')}</summary>
              <pre className="dshc-u-json">{jsonText(schema)}</pre>
            </details>
          )}
          <Field label={t('Retry key (optional)')}>
            <TextInput value={idempotencyKey} onChange={setIdempotencyKey} />
            <span className="dshc-u-muted">
              {t('Reuse the same key when retrying the same request.')}
            </span>
          </Field>
        </details>
        <Button
          type="submit"
          primary
          label={t('Send request')}
          disabled={outcome.phase === 'loading'}
        />
      </form>
      <InvokeResult t={t} outcome={outcome} />
    </>
  );
}

function PeerCapabilities({ t, peer }: { t: Translate; peer: string }): ReactNode {
  const [capability, setCapability] = useState('');
  const [catalog, runCatalog] = useRequest<CatalogPayload>();
  const loadCatalog = useCallback(
    () =>
      void runCatalog(() => postJson<CatalogPayload>('catalog', { action: 'peer', node: peer })),
    [peer, runCatalog],
  );
  useEffect(loadCatalog, [loadCatalog]);
  if (catalog.error !== null)
    return <ErrorBlock t={t} failure={catalog.error} onRetry={loadCatalog} />;
  if (isInitialRequest(catalog)) return <SkeletonBlocks t={t} />;
  const entries = Array.isArray(catalog.data?.entries) ? catalog.data.entries : [];
  if (entries.length === 0) return <Empty text={t('This node published no capabilities.')} />;
  const manifest = entries.find((entry) => capabilityKey(entry) === capability)?.manifest;
  return (
    <>
      <Field label={t('Capability')}>
        <select
          className="dshc-u-select"
          value={capability}
          onChange={(event) => setCapability(event.currentTarget.value)}
        >
          <option value="">{t('Choose a capability')}</option>
          {entries.map((entry) => (
            <option key={capabilityKey(entry)} value={capabilityKey(entry)}>
              {`${entry.manifest.title ?? entry.manifest.id} · ${entry.manifest.version}`}
            </option>
          ))}
        </select>
      </Field>
      {manifest === undefined ? null : (
        <InvokeForm key={capability} t={t} peer={peer} manifest={manifest} />
      )}
    </>
  );
}

/** Choose a remote node and run one of its published capabilities. */
export function InvokeSection({ t, peers }: { t: Translate; peers: NodeHealth[] }): ReactNode {
  const [selected, setSelected] = useState('');
  const peer = peers.find(({ alias }) => alias === selected) ?? peers[0];
  if (peer === undefined) return null;
  return (
    <div className="dshc-u-section">
      <p className="dshc-im-commons-copy">
        {t('Choose a node and the capability you want it to run.')}
      </p>
      <Field label={t('Remote node')}>
        <select
          className="dshc-u-select"
          value={peer.alias}
          onChange={(event) => setSelected(event.currentTarget.value)}
        >
          {peers.map(({ alias, name, online }) => (
            <option value={alias} key={alias}>
              {`${name ?? alias}${online === false ? ` · ${t('offline')}` : ''}`}
            </option>
          ))}
        </select>
      </Field>
      <PeerCapabilities key={peer.alias} t={t} peer={peer.alias} />
    </div>
  );
}
