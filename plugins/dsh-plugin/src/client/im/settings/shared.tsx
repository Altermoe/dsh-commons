/**
 * Shared chrome of the settings sub-pages.
 *
 * Every settings page is a drill-in screen with a back header; the pages differ
 * in body only. The colour picker is used by community and room forms.
 * @module
 */

import type { ReactNode } from 'react';
import { AVATAR_COLORS } from '../content.js';
import { useImApp } from '../context.js';
import { Icon } from '../icons.js';
import { Screen, ScreenHeader } from '../primitives.js';

/** Props of `<SettingsPageShell>`. */
export interface SettingsPageShellProps {
  title: string;
  children: ReactNode;
  subtitle?: string;
  actions?: ReactNode;
  /** Pinned action row above the safe area (usually the save button). */
  footer?: ReactNode;
}

/** Drill-in settings screen: back header, scrolling body, optional footer. */
export function SettingsPageShell({
  title,
  children,
  subtitle,
  actions,
  footer,
}: SettingsPageShellProps): ReactNode {
  const { ui } = useImApp();
  return (
    <Screen
      header={<ScreenHeader title={title} subtitle={subtitle} actions={actions} onBack={ui.back} />}
      footer={footer}
    >
      <div className="dshc-im-pane dshc-im-settings-pane">{children}</div>
    </Screen>
  );
}

/** Muted explanatory paragraph used at the bottom of settings pages. */
export function InfoNote({
  children,
  role,
}: {
  children: ReactNode;
  role?: 'alert' | 'status';
}): ReactNode {
  return (
    <p className="dshc-im-note" role={role}>
      {children}
    </p>
  );
}

/** Collapsible section row that keeps its form fields available for submission. */
export function SettingsDisclosure({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <details
      className="dshc-im-settings-disclosure"
      onInvalid={(event) => {
        event.currentTarget.open = true;
      }}
    >
      <summary className="dshc-im-row">
        <span className="dshc-im-settings-disclosure__title">{title}</span>
        <span className="dshc-im-row__chevron" aria-hidden="true">
          <Icon name="chevron-right" size={18} />
        </span>
      </summary>
      <div className="dshc-im-settings-disclosure__body">{children}</div>
    </details>
  );
}

/** Props of `<AvatarColorPicker>`. */
export interface AvatarColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  /** Accessible name of the group and of each swatch (numbered). */
  label: string;
}

/** Palette swatches for avatar/content colours; selection is a ring plus a check. */
export function AvatarColorPicker({ value, onChange, label }: AvatarColorPickerProps): ReactNode {
  return (
    <div className="dshc-im-colors" role="radiogroup" aria-label={label}>
      {AVATAR_COLORS.map((color, index) => {
        const selected = color === value;
        return (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${label} ${index + 1}`}
            className={selected ? 'dshc-im-color dshc-im-color--on' : 'dshc-im-color'}
            style={{ backgroundColor: color }}
            onClick={() => onChange(color)}
          >
            {selected ? (
              <span className="dshc-im-color__mark" aria-hidden="true">
                <Icon name="check" size={13} />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Pinned footer row holding the primary action of a form page. */
export function SettingsFooter({ children }: { children: ReactNode }): ReactNode {
  return <div className="dshc-im-footer">{children}</div>;
}
