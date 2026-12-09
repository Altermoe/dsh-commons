import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import type { Translate } from '../../types.js';
import {
  canWriteDraftClipboard,
  readDraftTransfer,
  setDraftTransfer,
  writeDraftClipboard,
} from './draft-clipboard.js';
import { draftText, MAX_DRAFT_MEDIA, textDraft, type DraftPart } from './draft.js';

type DraftMedia = Extract<DraftPart, { type: 'media' }>;
type MediaCache = Map<string, { part: DraftMedia; url?: string }>;
// Native editing history retains removed DOM nodes. Release their previews immediately,
// but keep the File for exactly as long as the browser can restore the chip.
const chipFiles = new WeakMap<HTMLElement, DraftMedia>();

export interface DraftEditorHandle {
  focus(): void;
  insertText(text: string): void;
  insertFiles(files: File[]): void;
}

interface DraftEditorProps {
  value: DraftPart[];
  onChange: (parts: DraftPart[]) => void;
  onError: (message: string) => void;
  onSubmit: () => void;
  mediaEnabled: boolean;
  disabled?: boolean;
  maxLength?: number;
  t: Translate;
}

const TOO_LONG = 'The message is too long. Shorten the text and try again.';
const CLIPBOARD_ERROR =
  'Clipboard access failed. Allow clipboard access or use the keyboard shortcut to copy the attachment.';

function mediaPart(chip: HTMLElement, media: MediaCache): DraftMedia | undefined {
  const id = chip.dataset.mediaId;
  if (!id) return;
  const active = media.get(id);
  if (active) return active.part;
  const restored = chipFiles.get(chip);
  if (restored) {
    const image = chip.querySelector('img');
    const url = image ? URL.createObjectURL(restored.file) : undefined;
    if (image && url) image.src = url;
    media.set(id, { part: restored, url });
  }
  return restored;
}

function editorParts(root: Node, media: MediaCache): DraftPart[] {
  const parts: DraftPart[] = [];
  function append(text: string): void {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.type === 'text') last.text += text;
    else parts.push({ type: 'text', text });
  }
  function visit(node: Node): void {
    if (node.nodeType === Node.TEXT_NODE) {
      append(node.textContent ?? '');
    } else if (node instanceof HTMLElement) {
      const attachment = mediaPart(node, media);
      if (attachment) {
        parts.push(attachment);
      } else if (node.tagName === 'BR') {
        // Browsers leave a trailing <br> as a caret placeholder in an empty line.
        if (node.nextSibling) append('\n');
      } else {
        if (node.previousSibling && (node.tagName === 'DIV' || node.tagName === 'P')) append('\n');
        node.childNodes.forEach(visit);
      }
    }
  }
  root.childNodes.forEach(visit);
  return parts;
}

function editorNode(part: DraftPart, media: MediaCache): Node {
  if (part.type === 'text') return document.createTextNode(part.text);
  const { file, id } = part;
  const chip = document.createElement('span');
  chip.className = 'dshc-im-composer__media';
  chip.dataset.mediaId = id;
  chip.contentEditable = 'false';
  chip.tabIndex = 0;
  chip.setAttribute('role', 'button');
  chip.setAttribute('aria-label', file.name);
  chip.setAttribute('aria-pressed', 'false');
  chip.title = file.name;
  const url = file.type.startsWith('image/')
    ? (media.get(id)?.url ?? URL.createObjectURL(file))
    : undefined;
  media.set(id, { part, url });
  chipFiles.set(chip, part);
  if (url) {
    const image = document.createElement('img');
    image.className = 'dshc-im-composer__thumb';
    image.alt = '';
    image.draggable = false;
    image.src = url;
    chip.append(image);
  } else {
    const ext = document.createElement('span');
    ext.className = 'dshc-im-composer__file-ext';
    ext.textContent = (
      /\.([a-z\d]{1,5})$/i.exec(file.name)?.[1] ||
      (file.type.startsWith('audio/') ? 'audio' : '') ||
      'file'
    ).toUpperCase();
    ext.setAttribute('aria-hidden', 'true');
    chip.append(ext);
  }
  const name = document.createElement('span');
  name.className = 'dshc-im-composer__filename';
  name.textContent = file.name;
  chip.append(name);
  return chip;
}

// Chromium places a caret before a terminal newline unless it has a visible line after it.
function ensureTrailingCaret(root: HTMLElement): void {
  if (root.lastChild?.nodeName !== 'BR' && root.textContent?.endsWith('\n')) {
    root.append(document.createElement('br'));
  }
}

function releaseUnused(media: MediaCache, parts: DraftPart[]): void {
  const ids = new Set(parts.flatMap((part) => (part.type === 'media' ? [part.id] : [])));
  for (const [id, entry] of media) {
    if (ids.has(id)) continue;
    if (entry.url) URL.revokeObjectURL(entry.url);
    media.delete(id);
  }
}

function sameDraft(left: DraftPart[], right: DraftPart[]): boolean {
  return (
    left.length === right.length &&
    left.every((a, index) => {
      const b = right[index];
      return a.type === 'text'
        ? b?.type === 'text' && a.text === b.text
        : b?.type === 'media' && a.id === b.id && a.file === b.file;
    })
  );
}

function currentRange(root: HTMLElement): Range | null {
  const selection = root.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  return range && root.contains(range.commonAncestorContainer) ? range : null;
}

/** The browser owns text nodes during editing and IME composition, React owns the draft. */
export const DraftEditor = forwardRef<DraftEditorHandle, DraftEditorProps>(function DraftEditor(
  { value, onChange, onError, onSubmit, mediaEnabled, disabled, maxLength, t },
  ref,
) {
  const editor = useRef<HTMLDivElement>(null);
  const media = useRef<MediaCache>(new Map());
  const saved = useRef<Range | null>(null);
  const composing = useRef(false);
  const [selected, setSelected] = useState<string | null>(null);

  function rememberRange(): void {
    const root = editor.current;
    if (!root) return;
    const range = currentRange(root);
    if (range) saved.current = range.cloneRange();
  }

  function editingRange(root: HTMLElement): Range {
    const range = currentRange(root) ?? saved.current;
    if (range && root.contains(range.commonAncestorContainer)) return range.cloneRange();
    const end = document.createRange();
    end.selectNodeContents(root);
    end.collapse(false);
    return end;
  }

  function selectRange(range: Range): void {
    editor.current?.focus();
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    saved.current = range.cloneRange();
  }

  function publish(): void {
    const root = editor.current;
    if (!root || composing.current) return;
    const parts = editorParts(root, media.current);
    if (maxLength !== undefined && draftText(parts).length > maxLength) {
      root.replaceChildren(...value.map((part) => editorNode(part, media.current)));
      ensureTrailingCaret(root);
      const end = document.createRange();
      end.selectNodeContents(root);
      end.collapse(false);
      selectRange(end);
      onError(TOO_LONG);
      return;
    }
    releaseUnused(media.current, parts);
    onChange(parts);
    rememberRange();
  }

  function insert(parts: DraftPart[], target?: Range): void {
    const root = editor.current;
    if (!root || disabled || composing.current) return;
    const range = target ?? editingRange(root);
    const existing = editorParts(root, media.current);
    const replaced = editorParts(range.cloneContents(), media.current);
    const fileCount = (draft: DraftPart[]) => draft.filter((part) => part.type === 'media').length;
    const files = fileCount(parts);
    if (files > 0 && !mediaEnabled) {
      onError('This conversation cannot attach files. Paste text instead.');
      return;
    }
    if (fileCount(existing) - fileCount(replaced) + files > MAX_DRAFT_MEDIA) {
      onError('Choose up to four attachments.');
      return;
    }
    if (
      maxLength !== undefined &&
      draftText(existing).length - draftText(replaced).length + draftText(parts).length > maxLength
    ) {
      onError(TOO_LONG);
      return;
    }
    const fragment = document.createDocumentFragment();
    fragment.append(...parts.map((part) => editorNode(part, media.current)));
    const last = fragment.lastChild;
    range.deleteContents();
    if (last) {
      range.insertNode(fragment);
      if (last instanceof Text) range.setStart(last, last.length);
      else range.setStartAfter(last);
      ensureTrailingCaret(root);
    }
    range.collapse(true);
    selectRange(range);
    setSelected(null);
    publish();
  }

  useImperativeHandle(ref, () => ({
    focus: () => editor.current?.focus(),
    insertText: (text) => insert(textDraft(text)),
    insertFiles: (files) => {
      if (files.length)
        insert(files.map((file) => ({ type: 'media', id: crypto.randomUUID(), file })));
    },
  }));

  useLayoutEffect(() => {
    const root = editor.current;
    if (!root || composing.current || sameDraft(editorParts(root, media.current), value)) return;
    root.replaceChildren(...value.map((part) => editorNode(part, media.current)));
    ensureTrailingCaret(root);
    releaseUnused(media.current, value);
    saved.current = null;
    setSelected(null);
  }, [value]);

  useEffect(() => {
    const entries = media.current;
    return () => releaseUnused(entries, []);
  }, []);

  function selectChip(chip: HTMLElement): void {
    if (disabled) return;
    const range = document.createRange();
    range.selectNode(chip);
    selectRange(range);
    setSelected(chip.dataset.mediaId ?? null);
  }

  function selectedChip(): HTMLElement | undefined {
    return Array.from(editor.current?.querySelectorAll<HTMLElement>('[data-media-id]') ?? []).find(
      (chip) => chip.dataset.mediaId === selected,
    );
  }

  useLayoutEffect(() => {
    const root = editor.current;
    for (const chip of root?.querySelectorAll<HTMLElement>('[data-media-id]') ?? []) {
      chip.setAttribute('aria-pressed', String(chip.dataset.mediaId === selected));
    }
  }, [selected]);

  function handleKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (disabled || composing.current || event.nativeEvent.isComposing || event.keyCode === 229)
      return;
    const chip =
      event.target instanceof HTMLElement
        ? event.target.closest<HTMLElement>('[data-media-id]')
        : null;
    if (chip && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      selectChip(chip);
    } else if (chip && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      const range = document.createRange();
      range.selectNode(chip);
      insert([], range);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) insert(textDraft('\n'));
      else onSubmit();
    } else if (event.key === 'Escape' && selected) {
      event.stopPropagation();
      const range = editingRange(event.currentTarget);
      range.collapse(false);
      selectRange(range);
      setSelected(null);
    } else if (event.key !== 'Tab' && !event.metaKey && !event.ctrlKey) {
      setSelected(null);
    }
  }

  function handleCopy(event: ClipboardEvent<HTMLDivElement>, cut: boolean): void {
    const range = currentRange(event.currentTarget);
    if (!range || range.collapsed) return;
    const parts = editorParts(range.cloneContents(), media.current);
    if (!parts.some((part) => part.type === 'media')) return;
    event.preventDefault();
    setDraftTransfer(event.clipboardData, parts);
    // The native event already provides a same-session fallback if the async API is denied.
    if (canWriteDraftClipboard()) {
      const part = parts.length === 1 ? parts[0] : undefined;
      const image =
        part?.type === 'media'
          ? event.currentTarget.querySelector<HTMLImageElement>(`[data-media-id="${part.id}"] img`)
          : null;
      void writeDraftClipboard(parts, image).catch(() => {});
    }
    if (cut && !disabled) insert([], range);
  }

  async function mediaAction(action: 'Copy' | 'Cut' | 'Delete'): Promise<void> {
    const chip = selectedChip();
    const part = selected ? media.current.get(selected)?.part : undefined;
    if (!chip || !part || disabled) return;
    if (action !== 'Delete') {
      try {
        if (canWriteDraftClipboard()) await writeDraftClipboard([part], chip.querySelector('img'));
        else {
          selectChip(chip);
          if (!document.execCommand('copy')) throw new Error();
        }
      } catch {
        onError(CLIPBOARD_ERROR);
        return;
      }
    }
    // A clipboard permission prompt may outlive this selection or conversation.
    if (action !== 'Copy' && editor.current?.contains(chip) && editor.current.isContentEditable) {
      const range = document.createRange();
      range.selectNode(chip);
      insert([], range);
    }
  }

  return (
    <div
      className="dshc-im-composer__editor"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setSelected(null);
      }}
    >
      <div
        ref={editor}
        className="dshc-im-composer__input"
        role="textbox"
        aria-label={t('Write a message')}
        aria-multiline="true"
        aria-disabled={disabled}
        data-placeholder={t('Write a message')}
        data-empty={value.length === 0}
        contentEditable={!disabled}
        suppressContentEditableWarning
        spellCheck={false}
        onFocus={rememberRange}
        onBlur={rememberRange}
        onKeyUp={rememberRange}
        onPointerUp={rememberRange}
        onInput={() => {
          setSelected(null);
          publish();
        }}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
          publish();
        }}
        onKeyDown={handleKey}
        onClick={(event) => {
          const chip =
            event.target instanceof Element
              ? event.target.closest<HTMLElement>('[data-media-id]')
              : null;
          if (chip) selectChip(chip);
          else setSelected(null);
        }}
        onPaste={(event) => {
          event.preventDefault();
          const parts = readDraftTransfer(event.clipboardData);
          if (parts.length) insert(parts);
        }}
        onDrop={(event) => {
          event.preventDefault();
          const parts = readDraftTransfer(event.dataTransfer);
          if (parts.length) insert(parts);
        }}
        onCopy={(event) => handleCopy(event, false)}
        onCut={(event) => handleCopy(event, true)}
      />
      {selected && !disabled ? (
        <div
          role="group"
          aria-label={t('Attachment actions')}
          className="dshc-im-composer__media-actions"
        >
          {(['Copy', 'Cut', 'Delete'] as const).map((action) => (
            <button
              key={action}
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void mediaAction(action)}
            >
              {t(action)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
});
