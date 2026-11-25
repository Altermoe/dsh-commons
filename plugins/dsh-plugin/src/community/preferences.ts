import type { ImSettings } from '../client/im/types.js';

export const DEFAULT_SETTINGS: ImSettings = {
  groupNotifications: true,
  channelNotifications: true,
  inAppPreview: true,
  inAppSounds: true,
  saveToGallery: true,
  autoDownload: 'wifi',
  textSize: 100,
  wallpaper: 'plain',
  corners: 'default',
};
