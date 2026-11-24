import { useEffect, useState, type ReactNode } from 'react';
import { copyText } from './chat/context-menu.js';
import { useImApp } from './context.js';
import { communityById } from './model.js';
import {
  EmptyState,
  ListRow,
  PrimaryButton,
  Screen,
  ScreenHeader,
  Section,
  SelectField,
  TextButton,
  TextField,
  ToggleRow,
} from './primitives.js';

type Invite = { id: string; expiresAt: string; remaining: number; revokedAt: string | null };

export function CommunityInvitesScreen({ communityId }: { communityId: string }): ReactNode {
  const { t, state, commands, ui } = useImApp();
  const community = communityById(state, communityId);
  const [days, setDays] = useState('7');
  const [uses, setUses] = useState('1');
  const [link, setLink] = useState('');
  const [invites, setInvites] = useState<Invite[]>([]);
  const [after, setAfter] = useState<string>();
  useEffect(() => {
    setLink('');
    setInvites([]);
    setAfter(undefined);
  }, [communityId, community?.canManage]);
  const refresh = async (cursor?: string) => {
    const result = await commands.submit({
      action: 'im.community.list-invites',
      communityId,
      after: cursor,
    });
    if (!result) return;
    const page = result.data as { items: Invite[]; next?: string };
    setInvites((previous) => (cursor ? [...previous, ...page.items] : page.items));
    setAfter(page.next);
  };
  const header = <ScreenHeader title={t('Discovery and invitations')} onBack={ui.back} />;
  if (!community?.canManage || community.joinPolicy === undefined) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="lock"
          title={t('You do not have permission for this community action.')}
        />
      </Screen>
    );
  }
  const maxUses = Number(uses);
  return (
    <Screen header={header}>
      <div className="dshc-im-pane">
        <Section title={t('Discovery')}>
          <ToggleRow
            title={t('Publicly listed')}
            checked={community.listed === true}
            disabled={commands.busy}
            onChange={(listed) =>
              void commands.submit({
                action: 'im.community.policy',
                communityId,
                listed,
                joinPolicy: community.joinPolicy ?? 'invite',
              })
            }
          />
          <SelectField
            label={t('Joining policy')}
            value={community.joinPolicy}
            disabled={commands.busy}
            options={[
              { id: 'invite', title: t('Invitation required') },
              { id: 'open', title: t('Open to join') },
            ]}
            onChange={(mode) =>
              void commands.submit({
                action: 'im.community.policy',
                communityId,
                listed: community.listed === true,
                joinPolicy: mode === 'open' ? 'open' : 'invite',
              })
            }
          />
          {community.publicUrl ? (
            <TextButton
              label={t('Copy community link')}
              onClick={() =>
                void copyText(community.publicUrl ?? '').then(() => ui.toast(t('Link copied')))
              }
            />
          ) : null}
        </Section>
        <Section title={t('Create invitation')}>
          <SelectField
            label={t('Expires in')}
            value={days}
            onChange={setDays}
            options={[1, 7, 30].map((day) => ({
              id: String(day),
              title: t('{count} days', { count: day }),
            }))}
          />
          <TextField label={t('Maximum uses')} value={uses} onChange={setUses} maxLength={5} />
          <PrimaryButton
            label={t('Create invitation')}
            disabled={
              commands.busy || !Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10_000
            }
            onClick={() =>
              void commands
                .submit({
                  action: 'im.community.invite',
                  communityId,
                  maxUses,
                  expiresAt: new Date(Date.now() + Number(days) * 86_400_000).toISOString(),
                })
                .then((receipt) => {
                  if (receipt) setLink((receipt.data as { url: string }).url);
                })
            }
          />
          {link ? <TextField label={t('Invitation link')} value={link} readOnly /> : null}
          {link ? (
            <TextButton
              label={t('Copy invitation link')}
              onClick={() => void copyText(link).then(() => ui.toast(t('Link copied')))}
            />
          ) : null}
        </Section>
        <Section title={t('Invitations')}>
          <TextButton
            label={t('Refresh')}
            disabled={commands.busy}
            onClick={() => void refresh()}
          />
          {invites.map((item) => (
            <ListRow
              key={item.id}
              icon="link"
              title={t('{count} uses remaining', { count: item.remaining })}
              subtitle={new Date(item.expiresAt).toLocaleString()}
              right={
                item.revokedAt ? (
                  t('Revoked')
                ) : (
                  <TextButton
                    label={t('Revoke')}
                    disabled={commands.busy}
                    onClick={() =>
                      void commands
                        .submit({
                          action: 'im.community.revoke-invite',
                          communityId,
                          inviteId: item.id,
                        })
                        .then((result) => {
                          if (result) void refresh();
                        })
                    }
                  />
                )
              }
            />
          ))}
          {after ? (
            <TextButton
              label={t('Load more')}
              disabled={commands.busy}
              onClick={() => void refresh(after)}
            />
          ) : null}
        </Section>
      </div>
    </Screen>
  );
}
