import type { ReactNode } from 'react';
import type { ImAttachment } from '../types.js';

export function Attachment({ file }: { file: ImAttachment }): ReactNode {
  return (
    <div className="dshc-im-message-file">
      {file.kind === 'image' ? <img src={file.url} alt={file.name} loading="lazy" /> : null}
      {file.kind === 'audio' ? (
        <audio src={file.url} controls preload="none" aria-label={file.name} />
      ) : null}
      {file.kind === 'video' ? (
        <video src={file.url} controls preload="none" aria-label={file.name} />
      ) : null}
      <a href={`${file.url}&download=1`} download={file.name}>
        {file.name}
      </a>
    </div>
  );
}
