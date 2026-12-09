import { useRef, useState, type ReactNode } from 'react';
import type {
  CommunityGovernance,
  CommunityGovernanceAgentGrant,
  CommunityGovernanceProposal,
  CommunityRoomAvatar,
} from '@dsh-commons/protocol/community';
import { avatarFileTypes, avatarPng } from './avatar-image.js';
import { copyText } from './chat/context-menu.js';
import { useImApp } from './context.js';
import { avatarDataUrl, type GovernanceWrite } from './governance-client.js';
import { PrimaryButton, Section, TextButton, TextField } from './primitives.js';
import type { ImChat } from './types.js';

const timeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
const localDate = (date: Date) =>
  new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function initialDates() {
  const closes = new Date(Date.now() + 10 * 60_000);
  const restore = new Date(closes);
  restore.setHours(24, 0, 0, 0);
  return { closesAt: localDate(closes), restoreAt: localDate(restore) };
}

function AvatarFileField({
  label,
  image,
  onChange,
}: {
  label: string;
  image?: string;
  onChange: (image: string | undefined) => void;
}): ReactNode {
  const { t } = useImApp();
  const [issue, setIssue] = useState(false);
  const [loading, setLoading] = useState(false);
  const selection = useRef(0);

  const choose = async (file: File) => {
    const request = ++selection.current;
    setIssue(false);
    setLoading(true);
    onChange(undefined);
    try {
      const next = await avatarPng(file);
      if (request === selection.current) onChange(next);
    } catch {
      if (request === selection.current) setIssue(true);
    } finally {
      if (request === selection.current) setLoading(false);
    }
  };

  return (
    <div className="dshc-im-governance-form">
      <label className="dshc-im-field">
        <span className="dshc-im-field__label">{label}</span>
        <input
          className="dshc-im-field__input"
          type="file"
          accept={avatarFileTypes}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void choose(file);
          }}
        />
      </label>
      {loading ? <span role="status">{t('Preparing image…')}</span> : null}
      {issue ? (
        <p className="dshc-im-discovery-error" role="alert">
          {t('Choose a supported picture under 16 MiB.')}
        </p>
      ) : null}
      {image ? (
        <img
          className="dshc-im-governance-avatar"
          src={avatarDataUrl(image)}
          alt={t('Crop preview')}
        />
      ) : null}
    </div>
  );
}

export function AvatarProposalForm({
  busy,
  write,
  onCreated,
}: {
  busy: boolean;
  write: GovernanceWrite;
  onCreated: (proposal: CommunityGovernanceProposal) => void;
}): ReactNode {
  const { t } = useImApp();
  const [expanded, setExpanded] = useState(false);
  const [dates, setDates] = useState(initialDates);
  const [text, setText] = useState('');
  const [image, setImage] = useState<string>();
  const [issue, setIssue] = useState(false);
  const intent = useRef<{ draft: string; id: string }>();

  const submit = async () => {
    if (!image || !text.trim()) return;
    const closes = new Date(dates.closesAt);
    const restore = new Date(dates.restoreAt);
    if (!(closes.valueOf() > Date.now() && restore > closes)) {
      setIssue(true);
      return;
    }
    setIssue(false);
    const item = {
      text: text.trim(),
      image,
      closesAt: closes.toISOString(),
      restoreAt: restore.toISOString(),
    };
    const draft = JSON.stringify(item);
    if (intent.current?.draft !== draft) intent.current = { draft, id: crypto.randomUUID() };
    const result = await write<{ proposal: CommunityGovernanceProposal }>('proposal', {
      id: intent.current.id,
      ...item,
    });
    if (!result) return;
    onCreated(result.proposal);
    setText('');
    setImage(undefined);
    setExpanded(false);
    intent.current = undefined;
  };

  return (
    <Section title={t('Propose a temporary avatar')}>
      <div className="dshc-im-pad">
        {expanded ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <fieldset className="dshc-im-governance-form" disabled={busy}>
              <TextField
                label={t('Reason for the proposal')}
                value={text}
                maxLength={1000}
                onChange={setText}
                multiline
                required
              />
              <AvatarFileField label={t('Candidate avatar')} image={image} onChange={setImage} />
              <p className="dshc-im-field__hint">
                {t('The reason and image are fixed once voting starts.')}
              </p>
              <label className="dshc-im-field">
                <span className="dshc-im-field__label">
                  {t('Voting closes ({zone})', { zone: timeZone })}
                </span>
                <input
                  className="dshc-im-field__input"
                  type="datetime-local"
                  required
                  value={dates.closesAt}
                  onChange={(event) => setDates({ ...dates, closesAt: event.currentTarget.value })}
                />
              </label>
              <label className="dshc-im-field">
                <span className="dshc-im-field__label">
                  {t('Avatar restores ({zone})', { zone: timeZone })}
                </span>
                <input
                  className="dshc-im-field__input"
                  type="datetime-local"
                  required
                  value={dates.restoreAt}
                  onChange={(event) => setDates({ ...dates, restoreAt: event.currentTarget.value })}
                />
              </label>
              {issue ? (
                <p className="dshc-im-discovery-error" role="alert">
                  {t('Choose a future voting deadline and a later restore time.')}
                </p>
              ) : null}
              <div className="dshc-im-governance-actions">
                <PrimaryButton
                  type="submit"
                  label={t('Start vote')}
                  disabled={!image || !text.trim()}
                />
                <TextButton label={t('Cancel')} onClick={() => setExpanded(false)} />
              </div>
            </fieldset>
          </form>
        ) : (
          <PrimaryButton
            label={t('New proposal')}
            disabled={busy}
            onClick={() => {
              if (!text && !image) setDates(initialDates());
              setExpanded(true);
            }}
          />
        )}
      </div>
    </Section>
  );
}

export function ChannelGovernanceSettings({
  chat,
  governance,
  busy,
  write,
}: {
  chat: ImChat;
  governance: CommunityGovernance;
  busy: boolean;
  write: GovernanceWrite;
}): ReactNode {
  const { t, ui } = useImApp();
  const [token, setToken] = useState<string>();
  const [reveal, setReveal] = useState(false);
  const [image, setImage] = useState<string>();
  const rule = governance.rule;
  const agent = governance.agent;

  const delegate = async (name: string | null) => {
    const result = await write<CommunityGovernanceAgentGrant>('agent', { name });
    if (!result) return;
    setToken(result.token);
    setReveal(false);
  };

  const saveAvatar = async (value: string | null) => {
    const result = await write<CommunityRoomAvatar>('avatar', {
      expectedVersion: chat.avatarVersion ?? 0,
      image: value,
    });
    if (result) setImage(undefined);
  };

  return (
    <>
      <Section title={t('Avatar rule')}>
        <form
          className="dshc-im-pad"
          onSubmit={(event) => {
            event.preventDefault();
            const rule = new FormData(event.currentTarget).get('rule');
            if (typeof rule === 'string' && rule.trim()) void write('rule', { text: rule.trim() });
          }}
        >
          <fieldset className="dshc-im-governance-form" disabled={busy}>
            <TextField
              key={rule?.version}
              name="rule"
              label={t('Requirements for candidate avatars')}
              defaultValue={rule?.text}
              maxLength={1000}
              hint={t(
                'Changing the rule cancels pending decisions governed by the previous version.',
              )}
              multiline
              required
            />
            <div className="dshc-im-governance-actions">
              <PrimaryButton type="submit" label={t('Save rule')} />
              {rule ? (
                <TextButton
                  label={t('Disable rule')}
                  onClick={() => void write('rule', { text: null })}
                />
              ) : null}
            </div>
          </fieldset>
        </form>
      </Section>
      <Section title={t('Channel Agent delegation')}>
        <form
          className="dshc-im-pad"
          onSubmit={(event) => {
            event.preventDefault();
            const agent = new FormData(event.currentTarget).get('agent');
            if (typeof agent === 'string' && agent.trim()) void delegate(agent.trim());
          }}
        >
          <fieldset className="dshc-im-governance-form" disabled={busy}>
            <TextField
              key={agent?.name}
              name="agent"
              label={t('Agent name')}
              maxLength={100}
              defaultValue={agent?.name}
              hint={t(
                'Delegation lets the Agent review passed proposals for this channel. Replacing it revokes the previous credential.',
              )}
              required
            />
            <div className="dshc-im-governance-actions">
              <PrimaryButton
                type="submit"
                label={t(agent ? 'Replace delegation' : 'Delegate to Agent')}
              />
              {agent ? (
                <TextButton label={t('Revoke delegation')} onClick={() => void delegate(null)} />
              ) : null}
            </div>
          </fieldset>
        </form>
        {token ? (
          <div className="dshc-im-pad dshc-im-governance-form">
            <TextField
              label={t('Agent credential')}
              type={reveal ? 'text' : 'password'}
              value={token}
              readOnly
              autoComplete="off"
              hint={t(
                'Copy this credential to the channel Agent’s private configuration. It is shown only after issuing it.',
              )}
            />
            <div className="dshc-im-governance-actions">
              <TextButton
                label={t('Copy credential')}
                onClick={async () => {
                  if (await copyText(token)) ui.toast(t('Copied'));
                  else setReveal(true);
                }}
              />
              <TextButton
                label={t(reveal ? 'Hide credential' : 'Reveal credential')}
                onClick={() => setReveal(!reveal)}
              />
              <TextButton label={t('Done')} onClick={() => setToken(undefined)} />
            </div>
          </div>
        ) : null}
      </Section>
      <Section title={t('Channel avatar')}>
        <div className="dshc-im-pad">
          <fieldset className="dshc-im-governance-form" disabled={busy}>
            <AvatarFileField
              label={t('Choose a channel avatar')}
              image={image}
              onChange={setImage}
            />
            <div className="dshc-im-governance-actions">
              <PrimaryButton
                label={t('Save channel avatar')}
                disabled={!image}
                onClick={() => image && void saveAvatar(image)}
              />
              {chat.avatarUrl ? (
                <TextButton
                  label={t('Remove channel avatar')}
                  onClick={() => void saveAvatar(null)}
                />
              ) : null}
            </div>
          </fieldset>
        </div>
      </Section>
    </>
  );
}
