import { migration0001 } from './0001-init.js';
import { migration0002 } from './0002-community.js';
import type { Migration } from '../migrator.js';

export const MIGRATIONS: readonly Migration[] = [migration0001, migration0002];
