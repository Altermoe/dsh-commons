/**
 * Conversation composer: reply/edit context, text draft, attachments, polls,
 * emoji picker and voice recorder.
 *
 * The draft stays in the reducer. Attachments for real rooms are uploaded in
 * bounded parts before a send. The attachment sheet also displays sample
 * content actions for older snapshots.
 * @module
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { failureOf, uploadImMedia } from '../api.js';
import { ComposerPicker } from './composer/picker-panel.js';
import type { ComposerPickerTab } from './composer/picker-panel.js';
import { PollEditor } from './composer/poll-editor.js';
import type { ComposerPollDraft } from './composer/poll-editor.js';
import { startVoiceRecording, type VoiceRecording } from './composer/recording.js';
import type { ComposerProps } from './contracts.js';
import { MEDIA_EMOJI, MEDIA_GRADIENTS } from './content.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import { excerptOf, formatDuration, localId, memberDirectory, userName } from './model.js';
import type { ImSheetItem } from './nav.js';
import { IconButton } from './primitives.js';
import type { ImContent, ImGif, ImPoll, ImStickerPack } from './types.js';

/** Recording cap, in seconds. */
const MAX_VOICE_SECONDS = 60;
type Recording = { startedAt: number; capture?: VoiceRecording; controller?: AbortController };

/** Number of waveform bars carried by a voice message. */
const VOICE_BARS = 24;

/** A gradient pair from the product content palette, cycling deterministically. */
function paletteGradient(index: number): [string, string] {
  const gradient = MEDIA_GRADIENTS[index % MEDIA_GRADIENTS.length];
  return gradient === undefined ? ['#a1c4fd', '#c2e9fb'] : [gradient[0], gradient[1]];
}

/** An emoji from the product content palette, cycling deterministically. */
function paletteEmoji(index: number): string {
  return MEDIA_EMOJI[index % MEDIA_EMOJI.length] ?? '🌅';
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
    !live ||
    (mediaEnabled &&
      typeof MediaRecorder === 'function' &&
      typeof AudioContext === 'function' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function');
  const fileInput = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const draft = state.drafts[chatId] ?? '';
  const [picker, setPicker] = useState<ComposerPickerTab | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [preparingVoice, setPreparingVoice] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const caretRef = useRef<number | null>(null);
  const paletteIndex = useRef(0);
  const recordingRef = useRef<Recording | null>(null);
  const voiceRequest = useRef<AbortController>();
  const finishVoiceRef = useRef<(send: boolean) => void>(() => {});

  /** Write the controlled draft through the reducer. */
  const updateDraft = useCallback(
    (text: string): void => {
      dispatch({ type: 'set-draft', chatId, text });
    },
    [chatId, dispatch],
  );

  // Grow the textarea with its content; the CSS max-height clamps it to 4 lines
  // and turns the overflow into a scroll area.
  useEffect(() => {
    const node = textareaRef.current;
    if (node === null) return;
    node.style.height = '0px';
    node.style.height = `${node.scrollHeight}px`;
  }, [chatId, draft]);

  // Restore the caret after an emoji was appended at the previous selection.
  useEffect(() => {
    const caret = caretRef.current;
    if (caret === null) return;
    caretRef.current = null;
    const node = textareaRef.current;
    if (node === null) return;
    node.focus();
    node.setSelectionRange(caret, caret);
    node.scrollTop = node.scrollHeight;
  }, [draft]);

  // Switching conversation drops transient panels, timers and the recorder.
  useEffect(() => {
    setPicker(null);
    setPollOpen(false);
    setRecording(null);
    setPreparingVoice(false);
    recordingRef.current = null;
    setElapsed(0);
    if (!disabled) textareaRef.current?.focus();
    return () => {
      voiceRequest.current?.abort();
      voiceRequest.current = undefined;
    };
  }, [chatId, disabled]);

  // Entering edit mode replaces the draft with the message text once per target
  // message; the ref keeps a cleared draft from being refilled on every render.
  const prefilledFor = useRef<string | null>(null);
  useEffect(() => {
    if (editing === undefined) {
      prefilledFor.current = null;
      return;
    }
    if (prefilledFor.current === editing.id) return;
    prefilledFor.current = editing.id;
    if (editing.content.type === 'text') {
      dispatch({ type: 'set-draft', chatId, text: editing.content.text });
    }
  }, [chatId, dispatch, editing]);

  /** Attachments leave the text draft in the composer. */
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
        if (result === null) return;
        onClearContext();
        onSent?.();
        setPicker(null);
        setPollOpen(false);
      });
    },
    [busy, chatId, disabled, onClearContext, onSent, replyTo?.id, sendCommand],
  );

  const sendFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || busy || uploading || disabled) return;
      if (files.length > 4) {
        setUploadError('Choose up to four attachments.');
        return;
      }
      setUploading(true);
      setUploadError('');
      try {
        const mediaIds = [];
        for (const file of files) mediaIds.push(await uploadImMedia(chatId, file));
        const receipt = await sendCommand({
          action: 'im.messages.send',
          chatId,
          mediaIds,
          content: { type: 'text', text: draft.trim() },
          replyToId: replyTo?.id,
        });
        if (receipt) {
          dispatch({ type: 'message-sent', chatId, draft });
          onClearContext();
          onSent?.();
        }
      } catch (error) {
        setUploadError(failureOf(error).code);
      } finally {
        setUploading(false);
      }
    },
    [
      busy,
      chatId,
      disabled,
      dispatch,
      draft,
      onClearContext,
      onSent,
      replyTo?.id,
      sendCommand,
      uploading,
    ],
  );

  const submit = useCallback((): void => {
    const text = draft.trim();
    if (disabled || busy || uploading || text === '') return;
    void sendCommand(
      editing === undefined
        ? {
            action: 'im.messages.send',
            chatId,
            content: { type: 'text', text },
            replyToId: replyTo?.id,
          }
        : { action: 'im.messages.edit', chatId, messageId: editing.id, text },
    ).then((result) => {
      if (result === null) return;
      dispatch({ type: 'message-sent', chatId, draft });
      onClearContext();
      if (editing === undefined) onSent?.();
      setPicker(null);
      setPollOpen(false);
      textareaRef.current?.focus();
    });
  }, [
    busy,
    chatId,
    disabled,
    dispatch,
    draft,
    editing,
    onClearContext,
    onSent,
    replyTo?.id,
    sendCommand,
    uploading,
  ]);

  const finishVoice = useCallback(
    (send: boolean): void => {
      const active = recordingRef.current;
      if (active === null) return;
      recordingRef.current = null;
      setRecording(null);
      setElapsed(0);
      if (active.capture && active.controller) {
        const { controller } = active;
        setPreparingVoice(send);
        void active.capture
          .finish(send)
          .then((file) => {
            if (file && !controller.signal.aborted) return sendFiles([file]);
          })
          .catch(() => {
            if (!controller.signal.aborted) setUploadError('Could not record audio.');
          })
          .finally(() => {
            if (voiceRequest.current === controller) {
              voiceRequest.current = undefined;
              setPreparingVoice(false);
            }
          });
        return;
      }
      if (!send) return;
      const durationSec = Math.max(
        1,
        Math.min(MAX_VOICE_SECONDS, Math.round((Date.now() - active.startedAt) / 1000)),
      );
      sendContent({ type: 'voice', durationSec, waveform: voiceWaveform(durationSec) });
    },
    [sendContent, sendFiles],
  );
  useEffect(() => {
    finishVoiceRef.current = finishVoice;
  }, [finishVoice]);

  // Advance the recording timer; at the 60s cap the message sends itself.
  useEffect(() => {
    if (recording === null) return undefined;
    const tick = (): void => {
      const seconds = Math.floor((Date.now() - recording.startedAt) / 1000);
      setElapsed(seconds);
      if (seconds >= MAX_VOICE_SECONDS) finishVoiceRef.current(true);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [recording]);

  /** Append an emoji at the current selection of the input. */
  const insertEmoji = (emoji: string): void => {
    const node = textareaRef.current;
    if (node === null) {
      updateDraft(`${draft}${emoji}`);
      return;
    }
    const start = node.selectionStart ?? draft.length;
    const end = node.selectionEnd ?? draft.length;
    caretRef.current = start + emoji.length;
    updateDraft(`${draft.slice(0, start)}${emoji}${draft.slice(end)}`);
  };

  /** Advance the content palette so consecutive attachments differ. */
  const nextPaletteIndex = (): number => {
    const index = paletteIndex.current;
    paletteIndex.current += 1;
    return index;
  };

  const sendPhoto = (): void => {
    const index = nextPaletteIndex();
    sendContent({
      type: 'photo',
      media: [
        {
          id: localId('media'),
          kind: 'photo',
          gradient: paletteGradient(index),
          emoji: paletteEmoji(index),
        },
      ],
    });
  };

  const sendFile = (): void => {
    sendContent({ type: 'file', name: 'meeting-notes.pdf', sizeBytes: 348_160, ext: 'pdf' });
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
        if (receipt) {
          onClearContext();
          setPollOpen(false);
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
    input.accept = accept;
    input.click();
  };

  const openAttachSheet = (trigger: HTMLButtonElement): void => {
    setPicker(null);
    const items: ImSheetItem[] = [];
    if (!live || mediaEnabled) {
      items.push(
        {
          id: 'photo',
          icon: 'image',
          label: t('Photo'),
          onSelect: live ? () => chooseFiles('image/*') : sendPhoto,
        },
        {
          id: 'file',
          icon: 'file',
          label: t('File'),
          onSelect: live ? () => chooseFiles('') : sendFile,
        },
      );
    }
    if (pollEnabled) {
      items.push({ id: 'poll', icon: 'poll', label: t('Poll'), onSelect: () => setPollOpen(true) });
    }
    if (!live) {
      items.push(
        { id: 'location', icon: 'location', label: t('Location'), onSelect: sendLocation },
        { id: 'contact', icon: 'contact-card', label: t('Member'), onSelect: openContactPicker },
        {
          id: 'sticker',
          icon: 'sticker',
          label: t('Sticker'),
          onSelect: () => {
            setPollOpen(false);
            setPicker('stickers');
          },
        },
        {
          id: 'gif',
          emoji: '🎞️',
          label: t('GIF'),
          onSelect: () => {
            setPollOpen(false);
            setPicker('gifs');
          },
        },
      );
    }
    ui.sheet({ title: t('Attach'), items }, trigger);
  };

  const startRecording = async () => {
    if (recordingRef.current || voiceRequest.current) return;
    setPicker(null);
    setPollOpen(false);
    setUploadError('');
    const active: Recording = { startedAt: Date.now() };
    if (live) {
      const controller = new AbortController();
      voiceRequest.current = controller;
      setPreparingVoice(true);
      try {
        const capture = await startVoiceRecording(controller.signal);
        if (!capture || controller.signal.aborted) return;
        Object.assign(active, { capture, controller, startedAt: Date.now() });
      } catch {
        if (!controller.signal.aborted) setUploadError('Could not record audio.');
        return;
      } finally {
        if (voiceRequest.current === controller) {
          if (!active.capture) voiceRequest.current = undefined;
          setPreparingVoice(false);
        }
      }
    }
    recordingRef.current = active;
    setRecording(active);
    setElapsed(0);
  };

  const togglePicker = (): void => {
    setPollOpen(false);
    setPicker((current) => (current === null ? 'emoji' : null));
  };

  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    // Never send while an IME composition is open (CJK input).
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  // Escape closes the innermost composer layer first and only then unwinds the
  // navigation stack (the shell's own Escape listener), so panels behave like
  // popovers instead of leaving the conversation.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape') return;
    if (picker !== null) {
      event.stopPropagation();
      setPicker(null);
      return;
    }
    if (pollOpen) {
      event.stopPropagation();
      setPollOpen(false);
      return;
    }
    if (recording !== null) {
      event.stopPropagation();
      finishVoice(false);
      return;
    }
    if (replyTo !== undefined || editing !== undefined) {
      event.stopPropagation();
      onClearContext();
    }
  };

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
      {pollOpen ? (
        <PollEditor t={t} live={live} onCreate={createPoll} onCancel={() => setPollOpen(false)} />
      ) : null}
      {uploadError ? (
        <p className="dshc-im-discovery-error" role="alert">
          {t(uploadError)}
        </p>
      ) : null}
      {uploading ? (
        <p className="dshc-im-note" role="status">
          {t('Uploading attachments')}
        </p>
      ) : null}
      {mediaEnabled ? (
        <input
          type="file"
          ref={fileInput}
          hidden
          multiple
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            void sendFiles(files);
          }}
        />
      ) : null}
      {recording === null ? (
        <div className="dshc-im-composer__bar">
          {editing === undefined && (mediaEnabled || pollEnabled) ? (
            <IconButton
              icon="attach"
              label={t('Attach')}
              hasPopup="dialog"
              disabled={busy || uploading || preparingVoice}
              onClick={(event) => openAttachSheet(event.currentTarget)}
            />
          ) : null}
          <div className="dshc-im-composer__field">
            <textarea
              ref={textareaRef}
              className="dshc-im-composer__input"
              rows={1}
              value={draft}
              placeholder={t('Write a message')}
              aria-label={t('Write a message')}
              spellCheck={false}
              maxLength={live ? 8000 : undefined}
              disabled={preparingVoice}
              onChange={(event) => updateDraft(event.target.value)}
              onKeyDown={handleTextareaKeyDown}
            />
          </div>
          <IconButton
            icon="emoji"
            label={t(live ? 'Emoji' : 'Emoji and stickers')}
            active={picker !== null}
            disabled={preparingVoice}
            onClick={togglePicker}
          />
          {draft.trim() === '' ? (
            voiceEnabled && !editing ? (
              <IconButton
                icon="mic"
                label={t('Record voice message')}
                disabled={busy || uploading || preparingVoice}
                onClick={() => void startRecording()}
              />
            ) : null
          ) : (
            <button
              type="button"
              className="dshc-im-composer__send"
              aria-label={t('Send')}
              title={t('Send')}
              disabled={busy || uploading || preparingVoice}
              onClick={submit}
            >
              <Icon name="send" size={20} />
            </button>
          )}
        </div>
      ) : (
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
            <IconButton
              icon="close"
              label={t('Cancel recording')}
              onClick={() => finishVoice(false)}
            />
            <button
              type="button"
              className="dshc-im-composer__send"
              aria-label={t('Send voice message')}
              title={t('Send voice message')}
              onClick={() => finishVoice(true)}
            >
              <Icon name="send" size={20} />
            </button>
          </div>
        </div>
      )}
      {picker === null || recording !== null ? null : (
        <ComposerPicker
          tab={picker}
          emojiOnly={live}
          onTabChange={setPicker}
          onClose={() => setPicker(null)}
          packs={state.stickerPacks}
          gifs={state.gifs}
          onEmoji={insertEmoji}
          onSticker={sendSticker}
          onGif={sendGif}
          t={t}
        />
      )}
    </div>
  );
}
