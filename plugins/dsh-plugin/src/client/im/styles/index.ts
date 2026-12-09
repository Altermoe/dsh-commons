/**
 * Aggregation of every hand-written IM stylesheet.
 *
 * Layout is hand-authored CSS scoped under `.dshc-im-app` (the IM surface is
 * much denser than the atomic-shortcut layer that predates it). Selectors are
 * validated by `im-css.spec.ts`; colours only ever come from host `--dsw-*`
 * tokens or payload content colours.
 *
 * Order matters: base primitives, then shell chrome, then per-area blocks.
 * @module
 */
import { BASE_CSS } from './base.js';
import { CAPABILITY_CSS } from './capability.js';
import { CHAT_CSS } from './chat.js';
import { CHATS_CSS } from './chats.js';
import { COMPOSER_CSS } from './composer.js';
import { DISCOVERY_CSS } from './discovery.js';
import { GOVERNANCE_CSS } from './governance.js';
import { INFO_CSS } from './info.js';
import { ONBOARDING_CSS } from './onboarding.js';
import { OPS_CSS } from './ops.js';
import { SELECT_CSS } from './select.js';
import { SETTINGS_CSS } from './settings.js';
import { SHELL_CSS } from './shell.js';

/** Full IM stylesheet injected with the panel stylesheet. */
export const IM_CSS = `${BASE_CSS}
${SHELL_CSS}
${SELECT_CSS}
${CHATS_CSS}
${CAPABILITY_CSS}
${DISCOVERY_CSS}
${GOVERNANCE_CSS}
${CHAT_CSS}
${COMPOSER_CSS}
${INFO_CSS}
${OPS_CSS}
${ONBOARDING_CSS}
${SETTINGS_CSS}`;
