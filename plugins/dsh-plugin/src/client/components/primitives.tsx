/**
 * Presentational primitives shared by every panel section. They carry no data
 * access and no state: the panel composes them, and every class name maps to one
 * rule in the panel stylesheet.
 * @module
 */
import type { ChangeEvent, ReactNode } from 'react';
import { jsonText } from '../api.js';
import type { Failure, Translate } from '../types.js';

/** Inline loading line for one section. */
export function Loading({ t }: { t: Translate }): ReactNode {
  return <div className="dshc-state">{t('Loading…')}</div>;
}

/** Muted empty-state paragraph. */
export function Empty({ text }: { text: string }): ReactNode {
  return <p className="dshc-state">{text}</p>;
}

/** Label/value row used by manifest and invoke details. */
export function KV({ label, value }: { label: ReactNode; value: ReactNode }): ReactNode {
  return (
    <div className="dshc-kv">
      <span className="dshc-kv-label">{label}</span>
      <span className="dshc-kv-value">{value}</span>
    </div>
  );
}

/** Labelled form control. */
export function Field({ label, children }: { label: ReactNode; children: ReactNode }): ReactNode {
  return (
    <label className="dshc-field">
      <span className="dshc-field-label">{label}</span>
      {children}
    </label>
  );
}

/** Section with an `h3` title. */
export function Section({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}): ReactNode {
  return (
    <div className="dshc-section">
      <h3 className="dshc-title">{title}</h3>
      {children}
    </div>
  );
}

/** Section header with a trailing slot pushed to the right. */
export function SectionHead({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}): ReactNode {
  return (
    <div className="dshc-head">
      <h3 className="dshc-title">{title}</h3>
      <span className="dshc-spacer" />
      {children}
    </div>
  );
}

/** Button style variants. */
export interface ButtonProps {
  label: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  small?: boolean;
  disabled?: boolean;
  title?: string;
  /** `submit` participates in the surrounding form; the panel's forms need it. */
  type?: 'button' | 'submit';
}

/** One clickable button; `primary` selects the filled style. */
export function Button({
  label,
  onClick,
  primary = false,
  small = false,
  disabled = false,
  title,
  type = 'button',
}: ButtonProps): ReactNode {
  const classes = ['dshc-btn'];
  if (primary) classes.push('dshc-btn-primary');
  if (small) classes.push('dshc-btn-small');
  return (
    <button
      type={type}
      className={classes.join(' ')}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {label}
    </button>
  );
}

/** Stable error panel: code, message, optional details, optional retry. */
export function ErrorBlock({
  t,
  failure,
  onRetry,
}: {
  t: Translate;
  failure: Failure;
  onRetry?: () => void;
}): ReactNode {
  return (
    <div className="dshc-error">
      <span className="dshc-error-code">{failure.code}</span>
      <p className="dshc-muted">{failure.message}</p>
      {failure.details === undefined ? null : (
        <pre className="dshc-json">{jsonText(failure.details)}</pre>
      )}
      {onRetry === undefined ? null : <Button small label={t('Retry')} onClick={onRetry} />}
    </div>
  );
}

/** Single-line text input bound to a string value. */
export function TextInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}): ReactNode {
  return (
    <input
      type="text"
      className="dshc-input"
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
    />
  );
}

/** Multi-line text input bound to a string value. */
export function TextArea({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}): ReactNode {
  return (
    <textarea
      className="dshc-textarea"
      value={value}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
    />
  );
}

/** Search input; the placeholder doubles as its accessibility label. */
export function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}): ReactNode {
  return (
    <input
      type="search"
      className="dshc-input"
      value={value}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
    />
  );
}

/** Secret input: the value is written once and never read back. */
export function PasswordInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  return (
    <input
      type="password"
      className="dshc-input"
      value={value}
      autoComplete="off"
      spellCheck={false}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
    />
  );
}
