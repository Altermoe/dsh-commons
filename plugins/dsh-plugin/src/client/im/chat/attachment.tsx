import type { ReactNode } from 'react';
import { API } from '../../constants.js';
import { Icon } from '../icons.js';
import { formatBytes } from '../model.js';
import type { ImAttachment } from '../types.js';

export function FileCard({
  name,
  size,
  extension,
  downloadUrl,
}: {
  name: string;
  size: number;
  extension?: string;
  downloadUrl?: string;
}): ReactNode {
  const details = (
    <>
      <span className="dshc-im-file__tile" aria-hidden="true">
        <Icon name="file" size={19} />
      </span>
      <span className="dshc-im-file__body">
        <span className="dshc-im-file__name">{name}</span>
        <span className="dshc-im-file__meta">
          {extension ? `${extension.toUpperCase()} · ` : ''}
          {formatBytes(size)}
        </span>
      </span>
      <span className="dshc-im-file__download" aria-hidden="true">
        <Icon name="download" size={17} />
      </span>
    </>
  );
  if (downloadUrl) {
    return (
      <a className="dshc-im-file" href={downloadUrl} download={name}>
        {details}
      </a>
    );
  }
  return <div className="dshc-im-file">{details}</div>;
}

export function Attachment({ file }: { file: ImAttachment }): ReactNode {
  const extensionStart = file.name.lastIndexOf('.');
  const downloadUrl = file.url.startsWith(`/${API}im/media?`) ? `${file.url}&download=1` : file.url;
  return (
    <div className="dshc-im-message-file">
      {file.kind === 'image' ? <img src={file.url} alt={file.name} loading="lazy" /> : null}
      {file.kind === 'audio' ? (
        <audio src={file.url} controls preload="none" aria-label={file.name} />
      ) : null}
      {file.kind === 'video' ? (
        <video src={file.url} controls preload="none" aria-label={file.name} />
      ) : null}
      <FileCard
        name={file.name}
        size={file.size}
        extension={extensionStart > 0 ? file.name.slice(extensionStart + 1) : undefined}
        downloadUrl={downloadUrl}
      />
    </div>
  );
}
