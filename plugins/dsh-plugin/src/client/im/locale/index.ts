/**
 * Chinese dictionary fragments of the community-IM surface.
 *
 * English source text doubles as the translation key, exactly like the
 * pre-existing panel dictionary: `t('English text')` is already correct before
 * a dictionary loads, and this module only adds the Chinese rendering.
 * @module
 */
import { IM_CHAT_ZH } from './chat.js';
import { IM_CHATS_ZH } from './chats.js';
import { IM_COMPOSER_ZH } from './composer.js';
import { IM_CONTROL_ZH } from './control.js';
import { IM_DISCOVERY_ZH } from './discovery.js';
import { IM_FAVORITES_ZH } from './favorites.js';
import { IM_GOVERNANCE_ZH } from './governance.js';
import { IM_HOST_NOTIFICATIONS_ZH } from './host-notifications.js';
import { IM_INFO_ZH } from './info.js';
import { IM_OPS_ZH } from './ops.js';
import { IM_SETTINGS_ZH } from './settings.js';
import { IM_SHELL_ZH } from './shell.js';

/** Merged Chinese dictionary of the IM surface. */
export const IM_ZH: Record<string, string> = {
  ...IM_SHELL_ZH,
  ...IM_CHATS_ZH,
  ...IM_CHAT_ZH,
  ...IM_COMPOSER_ZH,
  ...IM_CONTROL_ZH,
  ...IM_INFO_ZH,
  ...IM_SETTINGS_ZH,
  ...IM_OPS_ZH,
  ...IM_DISCOVERY_ZH,
  ...IM_FAVORITES_ZH,
  ...IM_GOVERNANCE_ZH,
  ...IM_HOST_NOTIFICATIONS_ZH,
};
