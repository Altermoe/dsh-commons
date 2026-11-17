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

/** Config block shown by the unconfigured banner. */
export const CONFIG_EXAMPLE = `- id: dsh-commons
  name: '@dsh-commons/dsh-plugin'
  config:
    identity: { keyFile: /srv/dsh-commons/.data/node-key.json }
    node: { alias: local, endpoint: 'http://127.0.0.1:8080' }
    peers:
      - alias: b
        endpoint: 'http://127.0.0.1:18082'
        nodeId: 'dsh:...'
        publicKeyJwk: { kty: OKP, crv: Ed25519, x: '...' }
    admin: { enabled: false, tokenKey: DSH_COMMONS_ADMIN_TOKEN }`;
