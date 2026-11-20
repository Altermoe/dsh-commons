/**
 * Mock voice/video call overlay.
 *
 * There is no telephony in the MVP: the overlay simulates the ring/connect
 * states, keeps a local talk timer and writes the finished call into the local
 * call history before closing. The shell owns mounting and Escape, so `onClose`
 * is the only way out and is guarded to run once.
 * @module
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CallOverlayProps } from './contracts.js';
import { STORY_GRADIENTS, gradientCss } from './content.js';
import { useImApp } from './context.js';
import { Icon } from './icons.js';
import type { IconName } from './icons.js';
import { formatDuration, localId, nowIso, userById, userName } from './model.js';
import { Avatar } from './primitives.js';

/** Content gradient of the mock video feed; a payload colour, not a theme one. */
const VIDEO_GRADIENT = STORY_GRADIENTS[5] ?? (['#667eea', '#764ba2'] as const);

/** One circular control under the call identity. */
function CallControl({
  icon,
  label,
  active,
  danger = false,
  onClick,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  danger?: boolean;
  onClick: () => void;
}): ReactNode {
  const classes = ['dshc-im-callctl'];
  if (active === true) classes.push('dshc-im-callctl--on');
  if (danger) classes.push('dshc-im-callctl--hangup');
  return (
    <button
      type="button"
      className={classes.join(' ')}
      onClick={onClick}
      aria-pressed={active === undefined ? undefined : active}
    >
      <span className="dshc-im-callctl__icon">
        <Icon name={icon} size={22} />
      </span>
      <span className="dshc-im-callctl__label">{label}</span>
    </button>
  );
}

/** Mock call overlay. */
export function CallOverlay({ request, onClose }: CallOverlayProps): ReactNode {
  const { t, state, dispatch } = useImApp();
  const user = userById(state, request.userId);
  const [connected, setConnected] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [videoOn, setVideoOn] = useState(request.kind === 'video');
  const connectedRef = useRef(false);
  const elapsedRef = useRef(0);
  const closedRef = useRef(false);

  // Ring for two seconds, then connect and start the talk timer.
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      connectedRef.current = true;
      setConnected(true);
    }, 2_000);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!connected) return;
    const interval = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [connected]);

  const logCall = useCallback(
    (durationSec: number): void => {
      dispatch({
        type: 'add-call',
        call: {
          id: localId('call'),
          userId: request.userId,
          kind: request.kind,
          direction: 'outgoing',
          at: nowIso(),
          durationSec,
        },
      });
    },
    [dispatch, request.kind, request.userId],
  );

  const hangUp = useCallback((): void => {
    if (closedRef.current) return;
    closedRef.current = true;
    logCall(connectedRef.current ? elapsedRef.current : 0);
    onClose();
  }, [logCall, onClose]);

  // Escape is handled by the shell and unmounts without going through
  // `hangUp`; a connected call still belongs in the history.
  useEffect(() => {
    return () => {
      if (closedRef.current || !connectedRef.current) return;
      closedRef.current = true;
      logCall(elapsedRef.current);
    };
  }, [logCall]);

  const name = user === undefined ? userName(state, request.userId) : user.name;

  return (
    <div
      className="dshc-im-overlay dshc-im-overlay--dark dshc-im-calloverlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('Call with {name}', { name })}
    >
      <div className="dshc-im-calloverlay__who">
        <Avatar name={name} color={user?.color} size="hero" online={connected} />
        <span className="dshc-im-calloverlay__name">{name}</span>
        <span className="dshc-im-calloverlay__status">
          {connected ? `${t('Connected')} · ${formatDuration(elapsed)}` : t('Calling…')}
        </span>
      </div>
      {videoOn ? (
        <div
          className="dshc-im-calloverlay__video"
          style={{ backgroundImage: gradientCss(VIDEO_GRADIENT) }}
          aria-hidden="true"
        >
          <Icon name="video" size={28} />
        </div>
      ) : (
        <span className="dshc-im-calloverlay__spacer" aria-hidden="true" />
      )}
      <div className="dshc-im-calloverlay__controls">
        <CallControl
          icon="mic"
          label={muted ? t('Unmute') : t('Mute')}
          active={muted}
          onClick={() => setMuted((current) => !current)}
        />
        <CallControl
          icon="speaker"
          label={t('Speaker')}
          active={speaker}
          onClick={() => setSpeaker((current) => !current)}
        />
        <CallControl
          icon="video"
          label={t('Video')}
          active={videoOn}
          onClick={() => setVideoOn((current) => !current)}
        />
        <CallControl icon="phone-off" label={t('Hang up')} danger onClick={hangUp} />
      </div>
    </div>
  );
}
