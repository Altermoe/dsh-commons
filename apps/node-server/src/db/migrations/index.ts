import { migration0001 } from './0001-init.js';
import type { Migration } from '../migrator.js';

export const MIGRATIONS: readonly Migration[] = [migration0001];
