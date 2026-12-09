import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useImApp } from './context.js';
import { ListRow, PrimaryButton, TextButton } from './primitives.js';

export function CommunityAvatarEditor({
  origin,
  current,
}: {
  origin: string;
  current?: string;
}): ReactNode {
  const { t, commands } = useImApp();
  const [source, setSource] = useState<ImageBitmap>();
  const [zoom, setZoom] = useState(100);
  const [issue, setIssue] = useState('');
  const input = useRef<HTMLInputElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const selection = useRef(0);
  const preview = source !== undefined;
  useEffect(() => () => source?.close(), [source]);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!source || !context) return;
    const side = (Math.min(source.height, source.width) * 100) / zoom;
    context.clearRect(0, 0, 128, 128);
    context.drawImage(
      source,
      (source.width - side) / 2,
      (source.height - side) / 2,
      side,
      side,
      0,
      0,
      128,
      128,
    );
  }, [source, zoom]);

  const choose = async (file: File) => {
    const request = ++selection.current;
    setIssue('');
    try {
      if (!file.type.startsWith('image/') || file.size > 16 * 1024 * 1024) throw new Error();
      const image = await createImageBitmap(file);
      if (!input.current || request !== selection.current) {
        image.close();
        return;
      }
      setZoom(100);
      setSource(image);
    } catch {
      if (input.current && request === selection.current)
        setIssue('Choose a supported picture under 16 MiB.');
    }
  };
  const save = async () => {
    const output = canvas.current?.toDataURL('image/png').split(',')[1];
    if (!output) return;
    const result = await commands.submit({ action: 'im.account.avatar', origin, image: output });
    if (result) setSource(undefined);
  };

  return (
    <>
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        ref={input}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void choose(file);
          event.currentTarget.value = '';
        }}
      />
      <ListRow
        icon="image"
        title={t('Choose and crop a photo')}
        disabled={commands.busy}
        onClick={() => input.current?.click()}
      />
      {issue ? (
        <p className="dshc-im-discovery-error" role="alert">
          {t(issue)}
        </p>
      ) : null}
      {preview ? (
        <div className="dshc-im-avatar-editor">
          <canvas
            className="dshc-im-avatar-editor__preview"
            width={128}
            height={128}
            ref={canvas}
            role="img"
            aria-label={t('Crop preview')}
          />
          <label className="dshc-im-range">
            <span>{t('Zoom')}</span>
            <input
              type="range"
              min={100}
              max={300}
              value={zoom}
              onChange={(event) => setZoom(event.currentTarget.valueAsNumber)}
            />
          </label>
          <PrimaryButton
            label={t('Save photo')}
            disabled={commands.busy}
            onClick={() => void save()}
          />
          <TextButton
            label={t('Cancel')}
            disabled={commands.busy}
            onClick={() => setSource(undefined)}
          />
        </div>
      ) : current ? (
        <div className="dshc-im-pad">
          <TextButton
            label={t('Remove photo')}
            disabled={commands.busy}
            onClick={() =>
              void commands.submit({ action: 'im.account.avatar', origin, image: null })
            }
          />
        </div>
      ) : null}
    </>
  );
}
