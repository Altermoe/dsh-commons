import type { ImContent, ImPoll, ImRoomKind } from './types.js';
import type { ImDiscoveryErrorCode } from './discovery.js';

export interface ImRoomDetails {
  title: string;
  description: string;
  color: string;
  kind: ImRoomKind;
}

type ImPersonalChange =
  | { operation: 'pin' | 'mute' | 'archive'; value: boolean }
  | { operation: 'hide' | 'clear' }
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
  | { action: 'im.discovery.sign-in'; origin: string; mode: 'create' | 'existing' }
  | { action: 'im.discovery.join'; previewId: string }
  | ImDiscoverySourceCommand;

/** The panel-to-preview command contract. The transport binds the actor. */
export type ImCommand =
  | ImDiscoveryCommand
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
    }
  | { action: 'im.messages.edit'; chatId: string; messageId: string; text: string }
  | { action: 'im.messages.forward'; chatId: string; fromChatId: string; messageIds: string[] }
  | { action: 'im.messages.announce'; chatId: string; text: string }
  | { action: 'im.messages.pin'; chatId: string; messageId: string | null }
  | { action: 'im.messages.delete'; chatId: string; messageIds: string[] }
  | { action: 'im.messages.clear'; chatId: string }
  | ({ action: 'im.personal.update'; chatId: string } & ImPersonalChange);

export interface ImCommandReceipt {
  ok: true;
  id?: string;
}

export type ImErrorCode =
  | ImDiscoveryErrorCode
  | 'IM_FORBIDDEN'
  | 'IM_NOT_FOUND'
  | 'IM_INVALID_INPUT'
  | 'IM_CONFLICT'
  | 'IM_ROOM_ARCHIVED'
  | 'IM_SLOWMODE';
