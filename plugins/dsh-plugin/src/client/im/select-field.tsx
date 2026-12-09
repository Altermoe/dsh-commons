import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { Translate } from '../types.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { ImSelectOption, ImSelectSheetConfig } from './nav.js';

/** A labelled button that opens the searchable choice sheet for this field. */
export function SelectField({
  label,
  options,
  value,
  onChange,
  disabled,
  hideLabel = false,
  placeholder,
  dialogTitle,
  searchPlaceholder,
}: {
  label: string;
  options: readonly ImSelectOption[];
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  hideLabel?: boolean;
  placeholder?: string;
  dialogTitle?: string;
  searchPlaceholder?: string;
}): ReactNode {
  const { t, ui } = useImApp();
  const labelId = useId();
  const valueId = useId();
  const selected = options.find((option) => option.id === value);

  return (
    <div className="dshc-im-field">
      <span className="dshc-im-field__label" hidden={hideLabel} id={labelId}>
        {label}
      </span>
      <button
        type="button"
        className="dshc-im-field__input dshc-im-select-trigger"
        aria-haspopup="dialog"
        aria-labelledby={`${labelId} ${valueId}`}
        disabled={disabled || options.length === 0}
        onClick={(event) => {
          ui.sheet(
            {
              kind: 'select',
              title: dialogTitle ?? label,
              searchPlaceholder: searchPlaceholder ?? t('Search options'),
              options,
              value,
              onChange,
            },
            event.currentTarget,
          );
        }}
      >
        {selected?.icon === undefined ? null : (
          <span className="dshc-im-select-icon" aria-hidden="true">
            {selected.icon}
          </span>
        )}
        <span className="dshc-im-select-label dshc-im-truncate" id={valueId}>
          {selected?.title ?? placeholder ?? t('Select an option')}
        </span>
        <Icon name="chevron-down" size={16} />
      </button>
    </div>
  );
}

function normalizeSearch(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim();
}

/** Search stays focused while arrow keys move the active option in the list. */
export function SelectSheet({
  config,
  t,
  onClose,
}: {
  config: ImSelectSheetConfig;
  t: Translate;
  onClose: () => void;
}): ReactNode {
  const { options, value } = config;
  const titleId = useId();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const activeOption = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState(value);
  const search = normalizeSearch(query);
  const visible =
    search === ''
      ? options
      : options.filter(({ title, keywords }) =>
          normalizeSearch(`${title} ${keywords ?? ''}`).includes(search),
        );
  const activeIndex = Math.max(
    0,
    visible.findIndex((option) => option.id === activeId),
  );
  const active = visible[activeIndex];

  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const option = activeOption.current;
    const viewport = list.current;
    if (!option || !viewport) return;
    const optionRect = option.getBoundingClientRect();
    const viewportRect = viewport.getBoundingClientRect();
    if (optionRect.top < viewportRect.top) {
      viewport.scrollTop += optionRect.top - viewportRect.top;
    } else if (optionRect.bottom > viewportRect.bottom) {
      viewport.scrollTop += optionRect.bottom - viewportRect.bottom;
    }
  }, [active?.id, activeIndex, query]);

  const choose = (id: string): void => {
    onClose();
    if (id !== value) config.onChange(id);
  };

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (active !== undefined) choose(active.id);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = visible[Math.max(0, Math.min(visible.length - 1, activeIndex + step))];
      if (next !== undefined) setActiveId(next.id);
    }
  };

  return (
    <div className="dshc-im-backdrop" role="presentation" onClick={onClose}>
      <div
        className="dshc-im-sheet dshc-im-select-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          event.preventDefault();
          (event.target === close.current ? input.current : close.current)?.focus();
        }}
      >
        <div className="dshc-im-select-sheet__header">
          <h2 className="dshc-im-sheet__title" id={titleId}>
            {config.title}
          </h2>
          <button
            ref={close}
            className="dshc-im-iconbtn"
            type="button"
            aria-label={t('Close')}
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="dshc-im-search">
          <span className="dshc-im-search__glyph" aria-hidden="true">
            <Icon name="search" size={17} />
          </span>
          <input
            ref={input}
            className="dshc-im-search__input"
            type="text"
            role="combobox"
            aria-label={config.searchPlaceholder}
            aria-controls={listId}
            aria-expanded="true"
            aria-autocomplete="list"
            aria-activedescendant={active === undefined ? undefined : `${listId}-${activeIndex}`}
            placeholder={config.searchPlaceholder}
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setActiveId(value);
            }}
            onKeyDown={onSearchKeyDown}
          />
        </div>
        <div
          className="dshc-im-select-sheet__list"
          ref={list}
          id={listId}
          role="listbox"
          aria-labelledby={titleId}
        >
          {visible.map((option, index) => (
            <button
              key={option.id}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={option.id === value}
              tabIndex={-1}
              className="dshc-im-select-sheet__option"
              data-active={index === activeIndex}
              ref={index === activeIndex ? activeOption : undefined}
              onClick={() => choose(option.id)}
            >
              {option.icon === undefined ? null : (
                <span className="dshc-im-select-icon" aria-hidden="true">
                  {option.icon}
                </span>
              )}
              <span className="dshc-im-select-label dshc-im-truncate" title={option.title}>
                {option.title}
              </span>
              {option.id === value && (
                <span className="dshc-im-sheet__check">
                  <Icon name="check" size={18} />
                </span>
              )}
            </button>
          ))}
        </div>
        {visible.length === 0 && (
          <p role="status" className="dshc-im-select-sheet__empty">
            {t('No matching options. Try a different search.')}
          </p>
        )}
      </div>
    </div>
  );
}
