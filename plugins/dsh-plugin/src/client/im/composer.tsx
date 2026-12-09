/**
 * Conversation composer: reply/edit context, text draft, attachments, polls,
 * emoji picker and voice recorder.
 *
 * Each room keeps an ordered draft. Local files enter the media upload route
 * only when the user submits it.
 * @module
 */

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { failureOf } from '../api.js';
import { DraftEditor, type DraftEditorHandle } from './composer/draft-editor.js';
import {
  draftText,
  MAX_DRAFT_MEDIA,
  MAX_DRAFT_TEXT,
  textDraft,
  type DraftPart,
} from './composer/draft.js';
import { sendDraft } from './composer/send-draft.js';
import { ComposerPicker } from './composer/picker-panel.js';
import type { ComposerPickerTab } from './composer/picker-panel.js';
import { PollEditor } from './composer/poll-editor.js';
import type { ComposerPollDraft } from './composer/poll-editor.js';
import { startVoiceRecording, type VoiceRecording } from './composer/recording.js';
import type { ComposerProps } from './contracts.js';
import { MEDIA_GRADIENTS } from './content.js';
import { useImApp } from './context.js';
import { Icon, type IconName } from './icons.js';
import { excerptOf, formatDuration, localId, memberDirectory, userName } from './model.js';
import { IconButton } from './primitives.js';
import type { ImContent, ImGif, ImPoll, ImStickerPack } from './types.js';

/** Recording cap, in seconds. */
const MAX_VOICE_SECONDS = 60;
type Recording = { startedAt: number; capture: VoiceRecording; controller: AbortController };
type Panel = 'tools' | 'poll' | 'voice' | ComposerPickerTab;
const EMPTY_DRAFT: DraftPart[] = [];
const RECORDING_ERROR = 'Could not record audio. Check microphone access and try again.';

/** Number of waveform bars carried by a voice message. */
const VOICE_BARS = 24;

/** A gradient pair from the product content palette, cycling deterministically. */
function paletteGradient(index: number): [string, string] {
  const gradient = MEDIA_GRADIENTS[index % MEDIA_GRADIENTS.length];
  return gradient === undefined ? ['#a1c4fd', '#c2e9fb'] : [gradient[0], gradient[1]];
}

/**
 * Deterministic waveform of one voice message: `VOICE_BARS` values in 20–100,
 * stable for a given duration so the preview looks identical after a re-render.
 */
function voiceWaveform(seconds: number): number[] {
  return Array.from({ length: VOICE_BARS }, (_unused, index) => {
    const wave =
      Math.sin((index + 1) * 0.9 + seconds * 0.6) * 0.6 + Math.sin((index + 1) * 0.37) * 0.4;
    return Math.max(20, Math.min(100, Math.round(60 + wave * 40)));
  });
}

/** Reply/edit context currently shown above the input row. */
interface ComposerContext {
  kind: 'reply' | 'edit';
  title: string;
  message: NonNullable<ComposerProps['replyTo']>;
}

/** Message composer pinned under the conversation. */
export function Composer({
  chatId,
  replyTo,
  editing,
  onClearContext,
  onSent,
  disabled = false,
  disabledHint,
}: ComposerProps): ReactNode {
  const { t, state, dispatch, ui, commands } = useImApp();
  const { submit: sendCommand, busy } = commands;
  const live = state.features !== undefined;
  const room = state.chats.find((item) => item.id === chatId);
  const mediaEnabled = room?.mediaEnabled === true;
  const pollEnabled = !live || room?.interactions === true;
  const voiceEnabled =
    mediaEnabled &&
    typeof MediaRecorder === 'function' &&
    typeof AudioContext === 'function' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function';
  const fileInput = useRef<HTMLInputElement>(null);
  const editor = useRef<DraftEditorHandle>(null);
  const more = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const drawerId = useId();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(false);
  const [error, setError] = useState('');
  const [editDraft, setEditDraft] = useState(() =>
    textDraft(editing?.content.type === 'text' ? editing.content.text : ''),
  );
  const draft = editing ? editDraft : (state.drafts[chatId] ?? EMPTY_DRAFT);
  const updateDraft = (parts: DraftPart[]) => {
    setError('');
    if (editing) setEditDraft(parts);
    else dispatch({ type: 'set-draft', chatId, draft: parts });
  };
  const [recording, setRecording] = useState<Recording | null>(null);
  const [preparingVoice, setPreparingVoice] = useState(false);
  const [recordedFile, setRecordedFile] = useState<File>();
  const [elapsed, setElapsed] = useState(0);
  const paletteIndex = useRef(0);
  const recordingRef = useRef<Recording | null>(null);
  const voiceRequest = useRef<AbortController>();
  useLayoutEffect(() => {
    mounted.current = !disabled;
    if (!disabled) editor.current?.focus();
    return () => {
      mounted.current = false;
      voiceRequest.current?.abort();
    };
  }, [disabled]);
  useLayoutEffect(() => {
    if (panel === 'poll') drawer.current?.querySelector<HTMLInputElement>('input')?.focus();
    else if (panel)
      drawer.current
        ?.querySelector<HTMLElement>('input:not([type=hidden]), button:not(:disabled)')
        ?.focus();
  }, [panel]);

  function closePanel() {
    setPanel(null);
    more.current?.focus();
  }

  /** Legacy content actions leave the local text and media draft in place. */
  const sendContent = useCallback(
    (content: ImContent, poll?: ImPoll): void => {
      if (disabled || busy) return;
      void sendCommand({
        action: 'im.messages.send',
        chatId,
        content,
        poll,
        replyToId: replyTo?.id,
      }).then((result) => {
        if (result === null || !mounted.current) return;
        onClearContext();
        onSent?.();
        setPanel(null);
      });
    },
    [busy, chatId, disabled, onClearContext, onSent, replyTo?.id, sendCommand],
  );

  const hasMedia = draft.some((part) => part.type === 'media');
  const canSend =
    !disabled &&
    !busy &&
    !submitting &&
    !preparingVoice &&
    !recording &&
    (hasMedia ? mediaEnabled : draftText(draft).trim() !== '');

  async function submit() {
    if (!canSend || sending.current) return;
    sending.current = true;
    setPanel(null);
    setSubmitting(true);
    setError('');
    try {
      const receipt = editing
        ? await sendCommand({
            action: 'im.messages.edit',
            chatId,
            messageId: editing.id,
            text: draftText(draft).trim(),
          })
        : await sendDraft(
            { chatId, parts: draft, replyToId: replyTo?.id, isCurrent: () => mounted.current },
            sendCommand,
          );
      if (!receipt) return;
      if (!editing) dispatch({ type: 'message-sent', chatId, draft });
      if (!mounted.current) return;
      onClearContext();
      if (!editing) onSent?.();
      setPanel(null);
    } catch (cause) {
      if (mounted.current) {
        const code = failureOf(cause).code;
        setError(
          code === 'IM_MEDIA_TOO_LARGE'
            ? 'Attachment too large. Remove it and choose a smaller file.'
            : 'Upload failed. Check the connection or replace the attachment, then send again.',
        );
      }
    } finally {
      sending.current = false;
      if (mounted.current) {
        setSubmitting(false);
        requestAnimationFrame(() => editor.current?.focus());
      }
    }
  }

  // Restore the editable field before inserting the finished recording at its saved caret.
  useLayoutEffect(() => {
    if (!recordedFile || panel === 'voice') return;
    editor.current?.insertFiles([recordedFile]);
    setRecordedFile(undefined);
  }, [panel, recordedFile]);

  const addRecording = useCallback(async (): Promise<void> => {
    const active = recordingRef.current;
    if (!active) return;
    recordingRef.current = null;
    setRecording(null);
    setPreparingVoice(true);
    let file: File | undefined;
    try {
      file = await active.capture.finish(true);
    } catch {
      if (!active.controller.signal.aborted) setError(RECORDING_ERROR);
    } finally {
      if (voiceRequest.current === active.controller && mounted.current) {
        voiceRequest.current = undefined;
        setPreparingVoice(false);
        setPanel(null);
        if (file && !active.controller.signal.aborted) setRecordedFile(file);
      }
    }
  }, []);

  // Advance the recording timer; at the cap the recording is added to the draft.
  useEffect(() => {
    if (recording === null) return undefined;
    const tick = (): void => {
      const seconds = Math.floor((Date.now() - recording.startedAt) / 1000);
      setElapsed(seconds);
      if (seconds >= MAX_VOICE_SECONDS) void addRecording();
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [addRecording, recording]);

  /** Advance the content palette so consecutive attachments differ. */
  const nextPaletteIndex = (): number => {
    const index = paletteIndex.current;
    paletteIndex.current += 1;
    return index;
  };

  const sendLocation = (): void => {
    sendContent({
      type: 'location',
      title: t('Community hub'),
      address: t('12 Harbor Lane, Riverside'),
      gradient: paletteGradient(nextPaletteIndex()),
    });
  };

  const sendSticker = (pack: ImStickerPack, emoji: string): void => {
    sendContent({ type: 'sticker', emoji, label: pack.name });
  };

  const sendGif = (gif: ImGif): void => {
    sendContent({ type: 'gif', emoji: gif.emoji, label: gif.label });
  };

  /** Publish a poll and its message together. */
  const createPoll = (draftPoll: ComposerPollDraft): void => {
    if (live) {
      const { question, options, multiple, anonymous } = draftPoll;
      void sendCommand({
        action: 'im.messages.poll',
        chatId,
        poll: { question, options, multiple, anonymous },
      }).then((receipt) => {
        if (receipt && mounted.current) {
          onClearContext();
          setPanel(null);
          onSent?.();
        }
      });
      return;
    }
    const pollId = localId('poll');
    const poll: ImPoll = {
      id: pollId,
      question: draftPoll.question,
      options: draftPoll.options.map((text, index) => ({
        id: `${pollId}-o${index + 1}`,
        text,
        votes: 0,
      })),
      multiple: draftPoll.multiple,
      anonymous: draftPoll.anonymous,
      quiz: draftPoll.quiz,
      myVotes: [],
    };
    sendContent({ type: 'poll', pollId }, poll);
  };

  const openContactPicker = (): void => {
    const members = memberDirectory(state);
    if (members.length === 0) {
      ui.toast(t('No members yet'));
      return;
    }
    ui.sheet({
      title: t('Share member profile'),
      cancelLabel: t('Cancel'),
      items: members.slice(0, 24).map((user) => ({
        id: user.id,
        emoji: '👤',
        label: user.name,
        hint: user.username === undefined ? undefined : `@${user.username}`,
        onSelect: () => sendContent({ type: 'contact', userId: user.id }),
      })),
    });
  };

  const chooseFiles = (accept: string): void => {
    const input = fileInput.current;
    if (!input) return;
    closePanel();
    input.accept = accept;
    input.click();
  };

  const startRecording = async () => {
    if (recordingRef.current || voiceRequest.current || !voiceEnabled) return;
    if (draft.filter((part) => part.type === 'media').length >= MAX_DRAFT_MEDIA) {
      setError('Remove an attachment before recording. Each message can include up to four.');
      return;
    }
    setError('');
    setElapsed(0);
    setPanel('voice');
    const controller = new AbortController();
    voiceRequest.current = controller;
    setPreparingVoice(true);
    try {
      const capture = await startVoiceRecording(controller.signal);
      if (!capture || controller.signal.aborted) return;
      const active = { startedAt: Date.now(), capture, controller };
      recordingRef.current = active;
      setRecording(active);
      setElapsed(0);
    } catch {
      if (!controller.signal.aborted) {
        setError(RECORDING_ERROR);
        closePanel();
      }
    } finally {
      if (voiceRequest.current === controller) {
        if (!recordingRef.current) voiceRequest.current = undefined;
        if (mounted.current) setPreparingVoice(false);
      }
    }
  };

  function dismissPanel() {
    if (panel === 'voice') {
      voiceRequest.current?.abort();
      voiceRequest.current = undefined;
      recordingRef.current = null;
      setRecording(null);
      setPreparingVoice(false);
    }
    closePanel();
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape') return;
    if (panel) {
      event.stopPropagation();
      dismissPanel();
    } else if (replyTo || editing) {
      event.stopPropagation();
      onClearContext();
    }
  };

  const tool = (icon: IconName, label: string, action: () => void, name?: string) => (
    <button
      className="dshc-im-composer__tool"
      type="button"
      aria-label={name && t(name)}
      onClick={action}
    >
      <Icon name={icon} size={21} />
      <span>{t(label)}</span>
    </button>
  );

  const context: ComposerContext | null =
    editing !== undefined
      ? { kind: 'edit', title: t('Editing message'), message: editing }
      : replyTo !== undefined
        ? {
            kind: 'reply',
            title: t('Replying to {name}', {
              name: replyTo.senderId === '' ? t('Channel') : userName(state, replyTo.senderId),
            }),
            message: replyTo,
          }
        : null;

  if (disabled) {
    return (
      <div className="dshc-im-composer dshc-im-composer--readonly">
        <div className="dshc-im-composer__readonly">
          <span className="dshc-im-composer__readonly-glyph" aria-hidden="true">
            <Icon name="bell-off" size={17} />
          </span>
          <span>{disabledHint ?? t('This channel is read-only')}</span>
        </div>
      </div>
    );
  }

  const waveform = voiceWaveform(Math.max(elapsed, 1));

  return (
    <div className="dshc-im-composer" onKeyDown={handleKeyDown}>
      {context === null ? null : (
        <div
          className={
            context.kind === 'edit'
              ? 'dshc-im-composer__context dshc-im-composer__context--edit'
              : 'dshc-im-composer__context'
          }
        >
          <span className="dshc-im-composer__context-glyph" aria-hidden="true">
            <Icon name={context.kind === 'edit' ? 'edit' : 'reply'} size={16} />
          </span>
          <span className="dshc-im-composer__context-body">
            <span className="dshc-im-composer__context-title">{context.title}</span>
            <span className="dshc-im-composer__context-text">
              {excerptOf(context.message.content, t)}
            </span>
          </span>
          <IconButton
            icon="close"
            size="sm"
            label={context.kind === 'edit' ? t('Cancel editing') : t('Cancel reply')}
            onClick={onClearContext}
          />
        </div>
      )}
      {error || (hasMedia && !mediaEnabled) ? (
        <p className="dshc-im-discovery-error" role="alert">
          {t(error || 'Attachments are unavailable in this room. Remove them to send the text.')}
        </p>
      ) : null}
      {submitting && hasMedia ? (
        <p className="dshc-im-note" role="status">
          {t('Sending attachments…')}
        </p>
      ) : null}
      {mediaEnabled && !editing ? (
        <input
          type="file"
          ref={fileInput}
          hidden
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            if (files.length) editor.current?.insertFiles(files);
          }}
        />
      ) : null}
      <div className="dshc-im-composer__bar">
        <button
          type="button"
          ref={more}
          className="dshc-im-composer__more"
          aria-label={t('Message tools')}
          title={t('Message tools')}
          aria-expanded={panel !== null}
          aria-controls={panel ? drawerId : undefined}
          disabled={submitting}
          onClick={() => (panel ? dismissPanel() : setPanel('tools'))}
        >
          <Icon name="add" size={23} />
        </button>
        <div className="dshc-im-composer__field">
          <DraftEditor
            ref={editor}
            value={draft}
            onChange={updateDraft}
            onSubmit={() => void submit()}
            onError={setError}
            mediaEnabled={mediaEnabled && !editing}
            disabled={submitting || panel === 'voice'}
            maxLength={MAX_DRAFT_TEXT}
            t={t}
          />
        </div>
        <button
          type="button"
          className="dshc-im-composer__send"
          aria-label={t('Send')}
          title={t('Send')}
          disabled={!canSend}
          onClick={() => void submit()}
        >
          <Icon name="send" size={19} />
        </button>
      </div>
      {panel && (
        <div
          id={drawerId}
          ref={drawer}
          className="dshc-im-composer__drawer"
          role="region"
          aria-label={t('Message tools')}
        >
          {panel === 'tools' ? (
            <div className="dshc-im-composer__tools">
              {tool('emoji', 'Emoji', () => setPanel('emoji'))}
              {!editing && mediaEnabled && (
                <>
                  {tool('image', 'Photo', () => chooseFiles('image/*'))}
                  {tool('file', 'File', () => chooseFiles(''))}
                </>
              )}
              {!editing &&
                voiceEnabled &&
                tool('mic', 'Voice', () => void startRecording(), 'Record voice message')}
              {!editing && pollEnabled && tool('poll', 'Poll', () => setPanel('poll'))}
              {!editing && !live && (
                <>
                  {tool('location', 'Location', sendLocation)}
                  {tool('contact-card', 'Member', openContactPicker)}
                  {tool('sticker', 'Sticker', () => setPanel('stickers'))}
                  {tool('video', 'GIF', () => setPanel('gifs'))}
                </>
              )}
            </div>
          ) : panel === 'poll' ? (
            <PollEditor t={t} live={live} onCreate={createPoll} onCancel={closePanel} />
          ) : panel === 'voice' ? (
            <div
              className="dshc-im-composer__recording"
              role="status"
              aria-live="polite"
              aria-label={t('Recording voice message')}
            >
              <span className="dshc-im-composer__dot" aria-hidden="true" />
              <span className="dshc-im-composer__timer">{formatDuration(elapsed)}</span>
              <div className="dshc-im-composer__recwave" aria-hidden="true">
                {waveform.map((value, index) => (
                  <span
                    key={index}
                    className="dshc-im-composer__recbar"
                    style={{ height: `${value}%` }}
                  />
                ))}
              </div>
              <div className="dshc-im-composer__recactions">
                <IconButton icon="close" label={t('Cancel recording')} onClick={dismissPanel} />
                <button
                  type="button"
                  className="dshc-im-composer__send"
                  aria-label={t('Add recording to draft')}
                  title={t('Add recording to draft')}
                  disabled={!recording || preparingVoice}
                  onClick={() => void addRecording()}
                >
                  <Icon name="check" size={20} />
                </button>
              </div>
            </div>
          ) : (
            <ComposerPicker
              tab={panel}
              emojiOnly={live || !!editing}
              onTabChange={setPanel}
              onClose={closePanel}
              packs={state.stickerPacks}
              gifs={state.gifs}
              onEmoji={(emoji) => editor.current?.insertText(emoji)}
              onSticker={sendSticker}
              onGif={sendGif}
              t={t}
            />
          )}
        </div>
      )}
    </div>
  );
}
