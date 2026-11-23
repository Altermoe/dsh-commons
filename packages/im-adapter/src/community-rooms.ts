/** Room operations use the assigned Matrix identity and a stable operation reference. */
export interface CommunityRooms {
  probe(): Promise<void>;
  accountId(accountId: string): string;
  announcerId(roomId: string): string;
  create(input: {
    roomId: string;
    title: string;
    kind: RoomKind;
    operationId: string;
  }): Promise<string>;
  join(matrixId: string, accountId: string): Promise<void>;
  remove(matrixId: string, accountId: string): Promise<void>;
  update(matrixId: string, roomId: string, title: string, kind: RoomKind): Promise<void>;
  send(input: RoomSend): Promise<string>;
  redact(matrixId: string, eventId: string, transactionId: string): Promise<void>;
}

export type RoomKind = 'group' | 'channel';
export interface RoomSend {
  matrixId: string;
  roomId: string;
  accountId: string;
  transactionId: string;
  text: string;
  announcement?: boolean;
  replyEventId?: string;
  editEventId?: string;
  mediaIds?: string[];
}
