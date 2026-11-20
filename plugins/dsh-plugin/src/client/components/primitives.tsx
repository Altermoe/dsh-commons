/**
 * Presentational primitives shared by every panel section. They carry no data
 * access and no state: the panel composes them, and every class name maps to one
 * rule in the panel stylesheet.
 * @module
 */
import type { ChangeEvent, ReactNode } from 'react';
import { jsonText } from '../api.js';
import type { Failure, Translate } from '../types.js';
import { SearchGlyph } from './nav-icons.js';
import { SkeletonBlocks } from './skeleton.js';

/** Inline loading placeholder for one section. */
export function Loading({ t }: { t: Translate }): ReactNode {
  return <SkeletonBlocks t={t} count={2} />;
}

/** Muted empty-state paragraph. */
export function Empty({ text }: { text: string }): ReactNode {
  return <p className="dshc-u-state-text">{text}</p>;
}

/** Label/value row used by manifest and invoke details. */
export function KV({ label, value }: { label: ReactNode; value: ReactNode }): ReactNode {
  return (
    <div className="dshc-u-kv">
      <span className="dshc-u-kvlabel">{label}</span>
      <span className="dshc-u-kvvalue">{value}</span>
    </div>
  );
}

/** Labelled form control. `wide` spans the full row of a two-column form. */
export function Field({
  label,
  children,
  wide = false,
}: {
  label: ReactNode;
  children: ReactNode;
  /** Take the whole row in the expanded two-column admin form layout. */
  wide?: boolean;
}): ReactNode {
  return (
    <label className={wide ? 'dshc-u-field dshc-u-field-wide' : 'dshc-u-field'}>
      <span className="dshc-u-fieldlabel">{label}</span>
      {children}
    </label>
  );
}

/** Section whose only content is an empty-state line. */
export function ListEmptySection({ title, text }: { title: ReactNode; text: string }): ReactNode {
  return (
    <div className="dshc-u-section">
      <h3 className="dshc-u-title">{title}</h3>
      <Empty text={text} />
    </div>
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
    <div className="dshc-u-section">
      <h3 className="dshc-u-title">{title}</h3>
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
    <div className="dshc-u-sectionhead">
      <h3 className="dshc-u-title">{title}</h3>
      <span className="dshc-u-spacer" />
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
  const classes = ['dshc-u-btn'];
  if (primary) classes.push('dshc-u-btn-primary');
  if (small) classes.push('dshc-u-btn-small');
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
    <div className="dshc-u-error">
      <span className="dshc-u-errorcode">{failure.code}</span>
      <p className="dshc-u-muted">{failure.message}</p>
      {failure.details === undefined ? null : (
        <pre className="dshc-u-json">{jsonText(failure.details)}</pre>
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
      className="dshc-u-input"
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
      className="dshc-u-textarea"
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
    <span className="dshc-u-search">
      <span className="dshc-u-searchglyph" aria-hidden="true">
        <SearchGlyph />
      </span>
      <input
        type="search"
        className="dshc-u-searchinput"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      />
    </span>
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
      className="dshc-u-input"
      value={value}
      autoComplete="off"
      spellCheck={false}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
    />
  );
}
