/**
 * Identity strings the browser half shares with the Host half and the DSH page.
 * @module
 */

/** Copy namespace registered with the Host locale service. */
export const NS = 'commons';

/** Tab-type implementation id, and the key its body registers under. */
export const TAB_ID = '@dsh-commons/dsh-plugin';

/** Tab kind used by the header action and the guide entry. */
export const TAB_KIND = 'commons';

/** Session-header action id. */
export const ACTION_ID = 'commons';

/** Base of the Host route surface; every call is relative to the page origin. */
export const API = 'api/dsh-commons/';

/** Refresh open Commons tabs after another settings surface applies a change. */
export const SETTINGS_CHANGED = 'dsh-commons:settings-changed';
