import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { DshError } from '@dsh-commons/protocol';
import { z } from 'zod';
import {
  advanceGuide,
  GUIDE_BRANCHES,
  GUIDE_VERSION,
  HOSTING_STEPS,
  initialGuideProgress,
  PRACTICE_CHECKPOINTS,
  type GuideProgress,
} from './onboarding.js';

const progressSchema = z.strictObject({
  version: z.literal(GUIDE_VERSION),
  branch: z.enum(GUIDE_BRANCHES).optional(),
  practice: z.enum(PRACTICE_CHECKPOINTS),
  demo: z.enum(HOSTING_STEPS),
  hosting: z.enum(HOSTING_STEPS),
  skipped: z.boolean(),
});
const updateSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('select'), branch: z.enum(GUIDE_BRANCHES) }),
  z.strictObject({ action: z.literal('skip') }),
  z.strictObject({ action: z.literal('practice'), step: z.enum(PRACTICE_CHECKPOINTS) }),
  z.strictObject({ action: z.enum(['demo', 'hosting']), step: z.enum(HOSTING_STEPS) }),
]);
// The same profile may briefly have two plugin instances during a settings reload.
const pending = new Map<string, Promise<GuideProgress>>();

export class OnboardingStorage {
  private readonly file: string | undefined;

  constructor(profile: unknown) {
    const dir = z.object({ dir: z.string() }).safeParse(profile).data?.dir;
    if (dir && isAbsolute(dir)) this.file = join(dir, 'dsh-commons-onboarding.json');
  }

  async read(): Promise<{ persistent: boolean; progress: GuideProgress }> {
    if (!this.file) return { persistent: false, progress: initialGuideProgress };
    try {
      return {
        persistent: true,
        progress: await (pending.get(this.file) ?? this.load(this.file)),
      };
    } catch {
      return { persistent: false, progress: initialGuideProgress };
    }
  }

  async update(body: unknown): Promise<GuideProgress> {
    const update = updateSchema.parse(body);
    const file = this.file;
    if (!file) throw new DshError('IM_FEATURE_UNAVAILABLE', 'DSH profile storage is unavailable');

    const previous = pending.get(file);
    const result = (previous?.catch(() => undefined) ?? Promise.resolve()).then(async () => {
      const progress = advanceGuide(await this.load(file), update);
      const temp = `${file}.${randomUUID()}.tmp`;
      try {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        await writeFile(temp, JSON.stringify(progress), { flag: 'wx', mode: 0o600 });
        await rename(temp, file);
        return progress;
      } catch {
        throw new DshError('IM_BACKEND_UNAVAILABLE', 'Cannot save onboarding progress');
      } finally {
        await unlink(temp).catch(() => undefined);
      }
    });
    pending.set(file, result);
    try {
      return await result;
    } finally {
      if (pending.get(file) === result) pending.delete(file);
    }
  }

  private async load(file: string): Promise<GuideProgress> {
    try {
      const raw = await readFile(file, 'utf8');
      if (raw.length > 1_024) throw new Error('Onboarding state exceeds size limit');
      const parsed: unknown = JSON.parse(raw);
      // Each tutorial version starts at its own checkpoints.
      if (z.object({ version: z.number().int() }).parse(parsed).version !== GUIDE_VERSION)
        return initialGuideProgress;
      return progressSchema.parse(parsed);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        // On Windows a path under a regular file may also fail with ENOENT.
        const parent = await stat(dirname(file)).catch((failure: unknown) => {
          if ((failure as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
          return null;
        });
        if (parent === undefined || parent?.isDirectory()) return initialGuideProgress;
      }
      throw new DshError('IM_BACKEND_UNAVAILABLE', 'Cannot read onboarding progress');
    }
  }
}
