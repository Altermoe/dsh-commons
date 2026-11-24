/**
 * Inline poll-creation card of the conversation composer.
 *
 * Polls are created locally in the MVP: the composer registers the poll with
 * `add-poll` and sends a `poll` message that references it. The card keeps the
 * question/option draft local to itself so closing it does not touch the chat
 * draft string above.
 * @module
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Translate } from '../../types.js';
import { Icon } from '../icons.js';
import { PrimaryButton, Switch, TextButton } from '../primitives.js';

/** Values the poll editor hands back when the user confirms. */
export interface ComposerPollDraft {
  question: string;
  /** Trimmed, non-empty option texts in display order (2–4). */
  options: string[];
  multiple: boolean;
  anonymous: boolean;
  quiz: boolean;
}

/** Props of `<PollEditor>`. */
export interface PollEditorProps {
  t: Translate;
  onCreate: (draft: ComposerPollDraft) => void;
  onCancel: () => void;
  live?: boolean;
}

/** Minimum and maximum option counts of a poll. */
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;

/** Poll builder rendered above the composer input row. */
export function PollEditor({ t, live, onCreate, onCancel }: PollEditorProps): ReactNode {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [multiple, setMultiple] = useState(false);
  const [anonymous, setAnonymous] = useState(true);
  const [quiz, setQuiz] = useState(false);

  const filledOptions = options.map((option) => option.trim()).filter((option) => option !== '');
  const canCreate = question.trim() !== '' && filledOptions.length >= MIN_OPTIONS;

  const patchOption = (index: number, text: string): void => {
    setOptions((current) => current.map((option, at) => (at === index ? text : option)));
  };
  const addOption = (): void => {
    setOptions((current) => (current.length >= MAX_OPTIONS ? current : [...current, '']));
  };
  const removeOption = (index: number): void => {
    setOptions((current) =>
      current.length <= MIN_OPTIONS ? current : current.filter((_option, at) => at !== index),
    );
  };

  return (
    <section className="dshc-im-composer__poll" aria-label={t('Create poll')}>
      <div className="dshc-im-composer__poll-head">
        <span className="dshc-im-composer__context-glyph" aria-hidden="true">
          <Icon name="poll" size={18} />
        </span>
        <span className="dshc-im-composer__poll-title">{t('Create poll')}</span>
        <button
          type="button"
          className="dshc-im-iconbtn dshc-im-iconbtn--sm"
          aria-label={t('Cancel')}
          title={t('Cancel')}
          onClick={onCancel}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <input
        type="text"
        className="dshc-im-composer__poll-input"
        value={question}
        placeholder={t('Ask a question')}
        aria-label={t('Poll question')}
        spellCheck={false}
        maxLength={240}
        onChange={(event) => setQuestion(event.target.value)}
      />
      <div className="dshc-im-composer__poll-options">
        {options.map((option, index) => (
          <div key={index} className="dshc-im-composer__poll-row">
            <input
              type="text"
              className="dshc-im-composer__poll-input"
              value={option}
              placeholder={t('Option {index}', { index: index + 1 })}
              aria-label={t('Option {index}', { index: index + 1 })}
              spellCheck={false}
              maxLength={120}
              onChange={(event) => patchOption(index, event.target.value)}
            />
            <button
              type="button"
              className="dshc-im-iconbtn dshc-im-iconbtn--sm"
              aria-label={t('Remove option {index}', { index: index + 1 })}
              title={t('Remove option {index}', { index: index + 1 })}
              disabled={options.length <= MIN_OPTIONS}
              onClick={() => removeOption(index)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
      {options.length >= MAX_OPTIONS ? null : (
        <button
          type="button"
          className="dshc-im-composer__poll-add"
          aria-label={t('Add option')}
          onClick={addOption}
        >
          <Icon name="add" size={15} />
          {t('Add option')}
        </button>
      )}
      <div className="dshc-im-composer__poll-toggles">
        <span className="dshc-im-composer__poll-toggle">
          <span>{t('Multiple answers')}</span>
          <Switch checked={multiple} onChange={setMultiple} label={t('Multiple answers')} />
        </span>
        <span className="dshc-im-composer__poll-toggle">
          <span>{t('Anonymous')}</span>
          <Switch checked={anonymous} onChange={setAnonymous} label={t('Anonymous')} />
        </span>
        {live ? null : (
          <span className="dshc-im-composer__poll-toggle">
            <span>{t('Quiz mode')}</span>
            <Switch checked={quiz} onChange={setQuiz} label={t('Quiz mode')} />
          </span>
        )}
      </div>
      {canCreate ? null : (
        <p className="dshc-im-composer__poll-hint" role="status">
          {t('Add a question and at least two options.')}
        </p>
      )}
      <div className="dshc-im-composer__poll-actions">
        <TextButton label={t('Cancel')} onClick={onCancel} />
        <PrimaryButton
          label={t('Create poll')}
          disabled={!canCreate}
          onClick={() => {
            if (!canCreate) return;
            onCreate({
              question: question.trim(),
              options: filledOptions,
              multiple,
              anonymous,
              quiz,
            });
          }}
        />
      </div>
    </section>
  );
}
