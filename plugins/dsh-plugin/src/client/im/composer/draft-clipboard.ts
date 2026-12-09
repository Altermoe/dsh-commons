import { MAX_DRAFT_MEDIA, textDraft, type DraftPart } from './draft.js';

const SELECTION_FORMAT = 'application/x-dsh-commons-draft';
let lastCopy: { token: string; parts: DraftPart[] } | undefined;

const plainText = (parts: DraftPart[]) =>
  parts.map((part) => (part.type === 'text' ? part.text : part.file.name)).join('');

function asDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Expected a data URL'));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Portable HTML keeps the original file bytes, names and order across chat sessions. */
async function clipboardHtml(parts: DraftPart[]): Promise<Blob> {
  const root = document.createElement('div');
  root.dataset.dshcDraft = '1';
  for (const part of parts) {
    if (part.type === 'text') {
      root.append(part.text);
      continue;
    }
    const link = document.createElement('a');
    link.download = part.file.name;
    link.href = await asDataUrl(part.file);
    link.textContent = part.file.name;
    root.append(link);
  }
  return new Blob([root.outerHTML], { type: 'text/html' });
}

/** Use an already decoded preview for applications that accept images only as PNG. */
function asPng(image: HTMLImageElement): Promise<Blob> | undefined {
  if (!image.complete || !image.naturalWidth) return;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed'))),
      'image/png',
    );
  });
}

export async function writeDraftClipboard(
  parts: DraftPart[],
  image?: HTMLImageElement | null,
): Promise<void> {
  const portable = {
    'text/plain': new Blob([plainText(parts)], { type: 'text/plain' }),
    'text/html': clipboardHtml(parts),
  };
  const formats: Record<string, Blob | Promise<Blob>> = { ...portable };
  const single = parts.length === 1 ? parts[0] : undefined;
  if (single?.type === 'media') {
    const { file } = single;
    if (file.type === 'image/png' || (!formats[file.type] && ClipboardItem.supports?.(file.type))) {
      formats[file.type] = file;
    } else if (image && ['image/webp', 'image/jpeg'].includes(file.type)) {
      const png = asPng(image);
      if (png) formats['image/png'] = png;
    }
  }
  try {
    // Call write during the original user gesture, even while encoding the representations.
    await navigator.clipboard.write([new ClipboardItem(formats)]);
  } catch (error) {
    if (
      Object.keys(formats).length === 2 ||
      (error instanceof DOMException && error.name === 'NotAllowedError')
    )
      throw error;
    // A native image decoder can reject a file that can still be copied byte-for-byte as HTML.
    await navigator.clipboard.write([new ClipboardItem(portable)]);
  }
}

export function canWriteDraftClipboard(): boolean {
  return typeof ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
}

/** Synchronous copy events can carry a session reference even in older hosts. */
export function setDraftTransfer(data: DataTransfer, parts: DraftPart[]): void {
  const token = crypto.randomUUID();
  data.setData('text/plain', plainText(parts));
  data.setData(SELECTION_FORMAT, token);
  lastCopy = { token, parts };
}

function readDraftHtml(html: string): DraftPart[] | undefined {
  if (!html.includes('data-dshc-draft')) return;
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content.querySelector('[data-dshc-draft="1"]');
  if (!root || root.querySelectorAll('a').length > MAX_DRAFT_MEDIA) return;
  const parts: DraftPart[] = [];
  for (const node of root.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(...textDraft(node.textContent ?? ''));
      continue;
    }
    if (!(node instanceof HTMLAnchorElement)) return;
    const url = node.getAttribute('href') ?? '';
    const comma = url.indexOf(',');
    const mime = /^data:([^,]*);base64$/i.exec(url.slice(0, comma));
    if (!mime || comma < 0) return;
    try {
      const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (char) => char.charCodeAt(0));
      const file = new File([bytes], node.download || node.textContent || 'file', {
        type: mime[1],
      });
      parts.push({ type: 'media', file, id: crypto.randomUUID() });
    } catch {
      return;
    }
  }
  return parts;
}

export function readDraftTransfer(data: DataTransfer): DraftPart[] {
  if (lastCopy && data.getData(SELECTION_FORMAT) === lastCopy.token) {
    return lastCopy.parts.map((part) =>
      part.type === 'media' ? { ...part, id: crypto.randomUUID() } : part,
    );
  }
  const portable = readDraftHtml(data.getData('text/html'));
  if (portable) return portable;
  if (data.files.length) {
    return Array.from(data.files, (file) => ({ type: 'media', file, id: crypto.randomUUID() }));
  }
  return textDraft(data.getData('text/plain').replace(/\r\n?/g, '\n'));
}
