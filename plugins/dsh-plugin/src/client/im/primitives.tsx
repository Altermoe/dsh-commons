/**
 * Shared building blocks of the community-IM surface.
 *
 * These primitives carry no data access: screens compose them and every class
 * maps to one rule in `im/styles/base.ts` or `im/styles/shell.ts`. They exist so
 * fifteen screens do not each reinvent an avatar, a settings row, a switch or a
 * screen header.
 * @module
 */

import { useId, useRef } from 'react';
import type { ChangeEvent, CSSProperties, MouseEventHandler, ReactNode } from 'react';
import { SkeletonFeed } from '../components/skeleton.js';
import type { Failure } from '../types.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { IconName } from './icons.js';

/** Avatar sizes; the CSS layer owns the pixel geometry. */
export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';

/** Props of `<Avatar>`. */
export interface AvatarProps {
  /** Display name used for the initials fallback. */
  name: string;
  src?: string;
  /** Content colour of the avatar; theme colours are not allowed here. */
  color?: string;
  size?: AvatarSize;
  /** Overrides the initials, e.g. a channel glyph emoji. */
  emoji?: string;
  /** Overrides the initials with a themed icon. */
  icon?: IconName;
  /** Renders the online dot. */
  online?: boolean;
  /** Renders the verified check beside nothing; the badge belongs to headers. */
  verified?: boolean;
  /** Accessible label; avatars are decorative by default. */
  title?: string;
}

/** Avatar glyph: two Latin letters, or the single leading CJK character. */
export function avatarInitials(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}]/gu, '');
  const first = cleaned.slice(0, 1);
  if (/[\u3400-\u9fff]/.test(first)) return first;
  return cleaned.slice(0, 2).toUpperCase() || '?';
}

/** Round avatar with an initials/emoji/icon fallback and an optional presence dot. */
export function Avatar({
  name,
  src,
  color,
  size = 'md',
  emoji,
  icon,
  online = false,
  title,
}: AvatarProps): ReactNode {
  const classes = [`dshc-im-avatar`, `dshc-im-avatar--${size}`];
  const style =
    color === undefined ? undefined : ({ ['--dshc-im-avatar-color']: color } as CSSProperties);
  return (
    <span
      className={classes.join(' ')}
      style={style}
      title={title}
      aria-hidden={title === undefined}
    >
      {src ? (
        <img className="dshc-im-avatar__image" src={src} alt="" loading="lazy" />
      ) : icon === undefined ? (
        emoji === undefined ? (
          <span className="dshc-im-avatar__text">{avatarInitials(name)}</span>
        ) : (
          <span className="dshc-im-avatar__emoji">{emoji}</span>
        )
      ) : (
        <Icon name={icon} size={size === 'hero' ? 36 : 20} />
      )}
      {online ? <span className="dshc-im-presence" aria-hidden="true" /> : null}
    </span>
  );
}

/** Props of `<IconButton>`. */
export interface IconButtonProps {
  icon: IconName;
  label: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  size?: 'sm' | 'md';
  tone?: 'default' | 'accent' | 'danger';
  active?: boolean;
  disabled?: boolean;
  hasPopup?: 'dialog';
  /** Extra class names for placement (e.g. history-more buttons). */
  className?: string;
}

/** Round, transparent icon button used by every header and bubble row. */
export function IconButton({
  icon,
  label,
  onClick,
  size = 'md',
  tone = 'default',
  active,
  disabled = false,
  hasPopup,
  className,
}: IconButtonProps): ReactNode {
  const classes = ['dshc-im-iconbtn', `dshc-im-iconbtn--${size}`, `dshc-im-iconbtn--${tone}`];
  if (active) classes.push('dshc-im-iconbtn--active');
  if (className !== undefined) classes.push(className);
  return (
    <button
      type="button"
      className={classes.join(' ')}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      aria-haspopup={hasPopup}
      title={label}
    >
      <Icon name={icon} size={size === 'sm' ? 18 : 21} />
    </button>
  );
}

/** Props of `<UnreadBadge>`. */
export interface UnreadBadgeProps {
  count: number;
  muted?: boolean;
}

/** Unread counter pill; muted chats use the secondary tone. */
export function UnreadBadge({ count, muted = false }: UnreadBadgeProps): ReactNode {
  if (count <= 0) return null;
  return (
    <span
      className={muted ? 'dshc-im-unread dshc-im-unread--muted' : 'dshc-im-unread'}
      aria-label={`${count} unread`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** Props of `<CheckBadge>`. */
export function VerifiedBadge({ title }: { title: string }): ReactNode {
  return (
    <span className="dshc-im-verified" title={title} role="img" aria-label={title}>
      <Icon name="check" size={12} />
    </span>
  );
}

/** Props of `<Switch>`. */
export interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}

/** Accessible toggle used by every settings row. */
export function Switch({ checked, onChange, label, disabled = false }: SwitchProps): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={checked ? 'dshc-im-switch dshc-im-switch--on' : 'dshc-im-switch'}
      onClick={() => onChange(!checked)}
    >
      <span className="dshc-im-switch__thumb" aria-hidden="true" />
    </button>
  );
}

/** Colour tone of a leading icon tile. */
export type RowTone = 'accent' | 'success' | 'warn' | 'error' | 'idle' | 'neutral';

/** Props of `<ListRow>`. */
export interface ListRowProps {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: IconName;
  emoji?: string;
  tone?: RowTone;
  /** Right-aligned value, e.g. a switch, a timestamp, or a chevron. */
  right?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  current?: boolean;
  danger?: boolean;
  /** Extra class for layout overrides. */
  className?: string;
  disabled?: boolean;
}

/** One settings/contact row; renders a button only when it is actionable. */
export function ListRow({
  title,
  subtitle,
  icon,
  emoji,
  tone = 'accent',
  right,
  onClick,
  chevron = false,
  current,
  danger = false,
  className,
  disabled = false,
}: ListRowProps): ReactNode {
  const classes = ['dshc-im-row'];
  if (danger) classes.push('dshc-im-row--danger');
  if (className !== undefined) classes.push(className);
  const content = (
    <>
      {icon === undefined && emoji === undefined ? null : (
        <span className={`dshc-im-row__tile dshc-im-row__tile--${tone}`} aria-hidden="true">
          {emoji === undefined ? <Icon name={icon ?? 'info'} size={18} /> : emoji}
        </span>
      )}
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{title}</span>
        {subtitle === undefined ? null : <span className="dshc-im-row__subtitle">{subtitle}</span>}
      </span>
      {right === undefined ? null : <span className="dshc-im-row__value">{right}</span>}
      {chevron ? (
        <span className="dshc-im-row__chevron" aria-hidden="true">
          <Icon name="chevron-right" size={18} />
        </span>
      ) : null}
    </>
  );
  if (onClick === undefined) {
    return <div className={classes.join(' ')}>{content}</div>;
  }
  return (
    <button
      type="button"
      className={classes.join(' ')}
      onClick={onClick}
      disabled={disabled}
      aria-label={typeof title === 'string' ? title : undefined}
      aria-current={current ? 'page' : undefined}
    >
      {content}
    </button>
  );
}

/** Props of `<Section>`. */
export interface SectionProps {
  title?: ReactNode;
  footnote?: ReactNode;
  children: ReactNode;
  /** Remove the outer horizontal padding for full-bleed lists. */
  flush?: boolean;
}

/** Grouped settings/list section with an optional caption. */
export function Section({ title, footnote, children, flush = false }: SectionProps): ReactNode {
  return (
    <section className={flush ? 'dshc-im-section dshc-im-section--flush' : 'dshc-im-section'}>
      {title === undefined ? null : <h3 className="dshc-im-section__title">{title}</h3>}
      <div className="dshc-im-section__body">{children}</div>
      {footnote === undefined ? null : <p className="dshc-im-section__footnote">{footnote}</p>}
    </section>
  );
}

/** Props of `<EmptyState>`. */
export interface EmptyStateProps {
  title: string;
  text?: string;
  emoji?: string;
  icon?: IconName;
  action?: ReactNode;
}

/** Centered empty state with a decorative glyph and an optional action. */
export function EmptyState({ title, text, emoji, icon, action }: EmptyStateProps): ReactNode {
  return (
    <div className="dshc-im-empty" role="status">
      <span className="dshc-im-empty__glyph" aria-hidden="true">
        {emoji ?? <Icon name={icon ?? 'sparkle'} size={34} />}
      </span>
      <p className="dshc-im-empty__title">{title}</p>
      {text === undefined ? null : <p className="dshc-im-empty__text">{text}</p>}
      {action === undefined ? null : <div className="dshc-im-empty__action">{action}</div>}
    </div>
  );
}

/** One option of a horizontal chip strip. */
export interface ChipOption<T extends string> {
  value: T;
  label: string;
  badge?: number;
}

interface ChipOptionsProps<T extends string> {
  value: T;
  options: readonly ChipOption<T>[];
  onChange: (next: T) => void;
  label: string;
}

function ChipBadge({ count }: { count?: number }): ReactNode {
  return count === undefined || count <= 0 ? null : (
    <span className="dshc-im-chip__badge">{count}</span>
  );
}

/** Horizontally scrollable chip tabs for switching inside a screen. */
export function ChipTabs<T extends string>({
  value,
  options,
  onChange,
  label,
}: ChipOptionsProps<T>): ReactNode {
  return (
    <div className="dshc-im-chips" role="tablist" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={option.value === value}
          className={option.value === value ? 'dshc-im-chip dshc-im-chip--on' : 'dshc-im-chip'}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          <ChipBadge count={option.badge} />
        </button>
      ))}
    </div>
  );
}

/** Native radio group for filters that update the current list. */
export function ChipRadios<T extends string>({
  value,
  options,
  onChange,
  label,
}: ChipOptionsProps<T>): ReactNode {
  const name = useId();
  return (
    <div className="dshc-im-chips" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label
          key={option.value}
          className={option.value === value ? 'dshc-im-chip dshc-im-chip--on' : 'dshc-im-chip'}
        >
          <input
            type="radio"
            className="dshc-im-chip__radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onFocus={(event) =>
              event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            }
            onChange={() => onChange(option.value)}
          />
          <span className="dshc-im-chip__label">{option.label}</span>
          <ChipBadge count={option.badge} />
        </label>
      ))}
    </div>
  );
}

/** Props of `<SearchField>`. */
export interface SearchFieldProps {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  autoFocus?: boolean;
  maxLength?: number;
  onBack?: () => void;
}

/** Full-width search field used by the tabs and the search screen. */
export function SearchField({
  value,
  onChange,
  placeholder,
  autoFocus = false,
  maxLength,
  onBack,
}: SearchFieldProps): ReactNode {
  const { t } = useImApp();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="dshc-im-search">
      {onBack === undefined ? null : (
        <IconButton icon="back" label={t('Back')} size="sm" onClick={onBack} />
      )}
      <span className="dshc-im-search__glyph" aria-hidden="true">
        <Icon name="search" size={17} />
      </span>
      <input
        ref={input}
        type="search"
        className="dshc-im-search__input"
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        autoFocus={autoFocus}
        maxLength={maxLength}
        spellCheck={false}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      />
      {value === '' ? null : (
        <IconButton
          icon="close"
          label={t('Clear search')}
          size="sm"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        />
      )}
    </div>
  );
}

export function PageFeedback({
  busy,
  failure,
  retry,
  count = 3,
}: {
  busy: boolean;
  failure?: Failure;
  retry: () => void;
  count?: number;
}): ReactNode {
  const { t } = useImApp();
  if (failure) {
    return (
      <div className="dshc-im-pad" role="alert">
        {t(failure.code)} <TextButton label={t('Retry')} onClick={retry} />
      </div>
    );
  }
  return busy ? <SkeletonFeed t={t} count={count} /> : null;
}

/** Props of `<TextField>`. */
export interface TextFieldProps {
  label: string;
  value: string;
  onChange?: (next: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  multiline?: boolean;
  hint?: string;
  maxLength?: number;
}

/** Labelled text input/textarea used by the profile and creation forms. */
export function TextField({
  label,
  value,
  onChange,
  readOnly,
  placeholder,
  multiline = false,
  hint,
  maxLength,
}: TextFieldProps): ReactNode {
  return (
    <label className="dshc-im-field">
      <span className="dshc-im-field__label">{label}</span>
      {multiline ? (
        <textarea
          className="dshc-im-field__input dshc-im-field__input--area"
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          spellCheck={false}
          rows={3}
          maxLength={maxLength}
          onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange?.(event.target.value)}
        />
      ) : (
        <input
          type="text"
          className="dshc-im-field__input"
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          spellCheck={false}
          maxLength={maxLength}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onChange?.(event.target.value)}
        />
      )}
      {hint === undefined ? null : <span className="dshc-im-field__hint">{hint}</span>}
    </label>
  );
}

/** Labelled choice field used by room forms. */
export function SelectField({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly { id: string; title: string }[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
}): ReactNode {
  return (
    <label className="dshc-im-field">
      <span className="dshc-im-field__label">{label}</span>
      <select
        className="dshc-im-field__input"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.title}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Props of `<PrimaryButton>`. */
export interface PrimaryButtonProps {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  tone?: 'accent' | 'danger';
  type?: 'button' | 'submit';
}

/** Filled call-to-action button. */
export function PrimaryButton({
  label,
  onClick,
  disabled = false,
  tone = 'accent',
  type = 'button',
}: PrimaryButtonProps): ReactNode {
  return (
    <button
      type={type}
      className={
        tone === 'danger'
          ? 'dshc-im-button dshc-im-button--filled dshc-im-button--danger'
          : 'dshc-im-button dshc-im-button--filled'
      }
      onClick={onClick}
      disabled={disabled}
    >
      {label}
    </button>
  );
}

/** Props of `<TextButton>`. */
export interface TextButtonProps {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  current?: boolean;
  tone?: 'accent' | 'danger';
}

/** Borderless text button. */
export function TextButton({
  label,
  onClick,
  disabled = false,
  current,
  tone = 'accent',
}: TextButtonProps): ReactNode {
  return (
    <button
      type="button"
      className={
        tone === 'danger'
          ? 'dshc-im-button dshc-im-button--text dshc-im-button--danger'
          : 'dshc-im-button dshc-im-button--text'
      }
      onClick={onClick}
      disabled={disabled}
      aria-current={current ? 'page' : undefined}
    >
      {label}
    </button>
  );
}

/** Props of `<Screen>`. */
export interface ScreenProps {
  header?: ReactNode;
  children: ReactNode;
  /** Pinned footer above the safe area, e.g. a composer. */
  footer?: ReactNode;
  className?: string;
  /** Hide the scroll container and let children own scrolling/height. */
  fixed?: boolean;
}

/** Full-height screen column with an optional header and footer. */
export function Screen({
  header,
  children,
  footer,
  className,
  fixed = false,
}: ScreenProps): ReactNode {
  const classes = ['dshc-im-screen'];
  if (className !== undefined) classes.push(className);
  return (
    <div className={classes.join(' ')}>
      {header}
      {fixed ? (
        <div className="dshc-im-screen__fixed">{children}</div>
      ) : (
        <div className="dshc-im-screen__scroll">{children}</div>
      )}
      {footer}
    </div>
  );
}

/** Props of `<ScreenHeader>`. */
export interface ScreenHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  onBack?: () => void;
  avatar?: ReactNode;
  onTitleClick?: () => void;
  actions?: ReactNode;
  /** Renders the identity (avatar + title) as the tappable center. */
  center?: boolean;
  /** Converts the title row into a large two-line header (profile/settings). */
  large?: boolean;
  className?: string;
}

/** Standard drill-in header: back, optional avatar, title/subtitle, actions. */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  avatar,
  onTitleClick,
  actions,
  center = false,
  large = false,
  className,
}: ScreenHeaderProps): ReactNode {
  const { t } = useImApp();
  const classes = ['dshc-im-header'];
  if (large) classes.push('dshc-im-header--large');
  if (center) classes.push('dshc-im-header--center');
  if (className !== undefined) classes.push(className);
  const identity = (
    <>
      {avatar}
      <span className="dshc-im-header__names">
        <span
          className="dshc-im-header__title"
          role={onTitleClick === undefined ? 'heading' : undefined}
          aria-level={onTitleClick === undefined ? 2 : undefined}
          tabIndex={onTitleClick === undefined ? -1 : undefined}
        >
          {title}
        </span>
        {subtitle === undefined ? null : (
          <span className="dshc-im-header__subtitle">{subtitle}</span>
        )}
      </span>
    </>
  );
  return (
    <header className={classes.join(' ')}>
      {onBack === undefined ? null : <IconButton icon="back" label={t('Back')} onClick={onBack} />}
      {onTitleClick === undefined ? (
        <div className="dshc-im-header__identity">{identity}</div>
      ) : (
        <button
          type="button"
          className="dshc-im-header__identity dshc-im-header__identity--action"
          onClick={onTitleClick}
        >
          {identity}
        </button>
      )}
      <span className="dshc-im-header__actions">{actions}</span>
    </header>
  );
}

/** Props of `<TabHeader>`. */
export interface TabHeaderProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** Additional controls below the title row. */
  children?: ReactNode;
}

/** Root-tab header: app title, subtitle and actions, with a content strip below. */
export function TabHeader({ title, subtitle, actions, children }: TabHeaderProps): ReactNode {
  return (
    <header className="dshc-im-tabhead">
      <div className="dshc-im-tabhead__row">
        <span className="dshc-im-tabhead__titles">
          <span className="dshc-im-tabhead__title" role="heading" aria-level={2} tabIndex={-1}>
            {title}
          </span>
          {subtitle === undefined ? null : (
            <span className="dshc-im-tabhead__subtitle">{subtitle}</span>
          )}
        </span>
        <span className="dshc-im-tabhead__actions">{actions}</span>
      </div>
      {children}
    </header>
  );
}

/** Props of `<ToggleRow>`. */
export interface ToggleRowProps {
  title: string;
  subtitle?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

/** Settings row with a trailing switch. */
export function ToggleRow({
  title,
  subtitle,
  checked,
  disabled,
  onChange,
}: ToggleRowProps): ReactNode {
  return (
    <div className="dshc-im-row">
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{title}</span>
        {subtitle === undefined ? null : <span className="dshc-im-row__subtitle">{subtitle}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={title} disabled={disabled} />
    </div>
  );
}

/** Props of `<CheckRow>`. */
export interface CheckRowProps {
  title: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

/** Selectable row with a leading checkbox, used by creation/folder forms. */
export function CheckRow({ title, checked, onChange }: CheckRowProps): ReactNode {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      className={checked ? 'dshc-im-row dshc-im-row--checked' : 'dshc-im-row'}
      onClick={() => onChange(!checked)}
    >
      <span className="dshc-im-checkbox" aria-hidden="true">
        {checked ? <Icon name="check" size={14} /> : null}
      </span>
      <span className="dshc-im-row__body">
        <span className="dshc-im-row__title">{title}</span>
      </span>
    </button>
  );
}

/** Props of `<StatLine>`. */
export function StatLine({ label, value }: { label: string; value: ReactNode }): ReactNode {
  return (
    <div className="dshc-im-stat">
      <span className="dshc-im-stat__label">{label}</span>
      <span className="dshc-im-stat__value">{value}</span>
    </div>
  );
}

/** Props of `<ProgressBar>`. */
export function ProgressBar({ value, label }: { value: number; label?: string }): ReactNode {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      className="dshc-im-progress"
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
    >
      <span className="dshc-im-progress__fill" style={{ width: `${clamped}%` }} />
    </div>
  );
}

/** Props of `<QuoteBlock>`. */
export function QuoteBlock({ children }: { children: ReactNode }): ReactNode {
  return <blockquote className="dshc-im-quote">{children}</blockquote>;
}
