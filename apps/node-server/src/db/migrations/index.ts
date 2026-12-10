import { migration0001 } from './0001-init.js';
import { migration0002 } from './0002-community.js';
import { migration0003 } from './0003-capability-operations.js';
import { migration0004 } from './0004-community-profile.js';
import { migration0005 } from './0005-peer-expiry.js';
import { migration0006 } from './0006-community-interactions.js';
import { migration0007 } from './0007-channel-governance.js';
import { migration0008 } from './0008-node-root-admin.js';
import { migration0009 } from './0009-node-settings.js';
import { migration0010 } from './0010-community-operator-grants.js';
import type { Migration } from '../migrator.js';

export const MIGRATIONS: readonly Migration[] = [
  migration0001,
  migration0002,
  migration0003,
  migration0004,
  migration0005,
  migration0006,
  migration0007,
  migration0008,
  migration0009,
  migration0010,
];
