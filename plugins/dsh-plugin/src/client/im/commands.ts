import type { ImContent, ImFavoriteKind, ImPoll, ImRoomKind } from './types.js';
import type { ImDiscoveryErrorCode } from './discovery.js';

export interface ImRoomDetails {
  title: string;
  description: string;
  color: string;
  kind: ImRoomKind;
}

type ImPersonalChange =
  | { operation: 'pin' | 'mute' | 'archive'; value: boolean }
  | { operation: 'hide' | 'clear' | 'mark-unread' | 'mark-read' }
  | { operation: 'read'; messageId: string }
  | { operation: 'hide-messages'; messageIds: string[] };

export interface ImDiscoverySourceCommand {
  action:
    | 'im.discovery.preview-source'
    | 'im.discovery.subscribe'
    | 'im.discovery.refresh-source'
    | 'im.discovery.remove-source';
  url: string;
}

export type ImDiscoveryCommand =
  | { action: 'im.discovery.browse-site'; address: string }
  | { action: 'im.discovery.preview-community'; url: string; fromDirectory: boolean }
  | {
      action: 'im.discovery.sign-in';
      origin: string;
      mode: 'create' | 'existing' | 'operate' | 'add-passkey' | 'recover';
    }
  | { action: 'im.discovery.join'; previewId: string }
  | { action: 'im.discovery.export-sites' }
  | { action: 'im.discovery.import-sites'; sites: string[] }
  | ImDiscoverySourceCommand;

/** The panel-to-Host command contract. The Host binds the actor and site. */
export type ImCommand =
  | ImDiscoveryCommand
  | { action: 'im.favorites.update'; kind: ImFavoriteKind; targetId: string; selected: boolean }
  | {
      action:
        | 'im.account.sessions'
        | 'im.account.credentials'
        | 'im.account.forget'
        | 'im.account.recovery-codes';
      origin: string;
    }
  | { action: 'im.account.revoke'; origin: string; sessionId: string }
  | { action: 'im.account.remove-passkey'; origin: string; credentialId: string }
  | { action: 'im.account.profile'; origin: string; displayName: string }
  | { action: 'im.account.avatar'; origin: string; image: string | null }
  | {
      action: 'im.community.policy';
      communityId: string;
      listed: boolean;
      joinPolicy: 'open' | 'invite';
    }
  | { action: 'im.community.invite'; communityId: string; expiresAt: string; maxUses: number }
  | { action: 'im.community.list-invites'; communityId: string; after?: string }
  | { action: 'im.community.revoke-invite'; communityId: string; inviteId: string }
  | { action: 'im.community.ban' | 'im.community.remove'; communityId: string; userId: string }
  | {
      action: 'im.package.delegate';
      packageId: string;
      accountId: string;
      scopes: ('create' | 'rooms' | 'communities')[];
      expiresAt: string;
    }
  | { action: 'im.package.revoke'; packageId: string; accountId: string }
  | {
      action: 'im.community.create';
      packageId: string;
      title: string;
      description: string;
      color: string;
    }
  | { action: 'im.community.join' | 'im.community.leave'; communityId: string }
  | ({
      action: 'im.channel.create';
      packageId: string;
      communityId?: string;
      isPublic: boolean;
    } & ImRoomDetails)
  | ({ action: 'im.channel.update'; chatId: string } & ImRoomDetails)
  | { action: 'im.channel.move'; chatId: string; communityId: string | null }
  | { action: 'im.channel.archive'; chatId: string; archived: boolean }
  | { action: 'im.channel.delete'; chatId: string }
  | { action: 'im.channel.slowmode'; chatId: string; seconds: number }
  | { action: 'im.members.join' | 'im.members.leave'; chatId: string }
  | { action: 'im.members.add'; chatId: string; accountId: string }
  | {
      action: 'im.members.add' | 'im.members.remove' | 'im.members.ban';
      chatId: string;
      userId: string;
    }
  | { action: 'im.members.role'; chatId: string; userId: string; role: 'admin' | 'member' }
  | {
      action: 'im.messages.send';
      chatId: string;
      content: ImContent;
      replyToId?: string;
      poll?: ImPoll;
      mediaIds?: string[];
    }
  | { action: 'im.messages.edit'; chatId: string; messageId: string; text: string }
  | {
      action: 'im.messages.react';
      chatId: string;
      messageId: string;
      emoji: string;
      selected: boolean;
    }
  | { action: 'im.messages.vote'; chatId: string; messageId: string; choices: number[] }
  | {
      action: 'im.messages.poll';
      chatId: string;
      poll: { question: string; options: string[]; multiple: boolean; anonymous: boolean };
    }
  | { action: 'im.messages.forward'; chatId: string; fromChatId: string; messageIds: string[] }
  | { action: 'im.messages.announce'; chatId: string; text: string }
  | { action: 'im.messages.pin'; chatId: string; messageId: string | null }
  | { action: 'im.messages.delete'; chatId: string; messageIds: string[] }
  | { action: 'im.messages.clear'; chatId: string }
  | ({ action: 'im.personal.update'; chatId: string } & ImPersonalChange);

export interface ImCommandReceipt {
  ok: true;
  id?: string;
  data?: unknown;
}

export type ImErrorCode =
  | ImDiscoveryErrorCode
  | 'IM_FORBIDDEN'
  | 'IM_NOT_FOUND'
  | 'IM_INVALID_INPUT'
  | 'IM_CONFLICT'
  | 'IM_ROOM_ARCHIVED'
  | 'IM_SLOWMODE';
