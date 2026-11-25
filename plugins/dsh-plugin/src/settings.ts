import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  CommonsPluginError,
  dshCommonsConfigSchema,
  loadIdentity,
  parseDshCommonsConfig,
  type ParsedDshCommonsConfig,
  type PluginContextLike,
} from '@dsh-commons/dsh-adapter';
import { z } from 'zod';

type LoaderEntry = NonNullable<NonNullable<PluginContextLike['fiber']>['entry']>;

/** DSH owns the patch file, its write lock, reconciliation and rollback. */
interface ConfigEditor {
  entries(): LoaderEntry[];
  edit(
    entry: LoaderEntry,
    change: (current: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<void>;
}

const defaults = dshCommonsConfigSchema.parse({});
const settingsWrite = z.strictObject({
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  config: dshCommonsConfigSchema,
});

function revision(raw: unknown): string {
  return createHash('sha256').update(JSON.stringify(raw)).digest('hex');
}

/** Project only declared fields, even when an old or malformed Loader row needs repair. */
function project(raw: unknown) {
  const parsed = dshCommonsConfigSchema.safeParse(raw);
  if (parsed.success) return { config: parsed.data };
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const config = { ...defaults };
  for (const [key, schema] of Object.entries(dshCommonsConfigSchema.shape)) {
    const field = schema.safeParse(source[key]);
    if (field.success) Object.assign(config, { [key]: field.data });
  }
  return { config, invalid: true };
}

export class PluginSettings {
  constructor(
    private readonly ctx: PluginContextLike,
    private readonly raw: unknown,
    private readonly retryCapabilities: () => Promise<void>,
  ) {}

  private editorFor(entry?: LoaderEntry): ConfigEditor | undefined {
    const editor = this.ctx.get('configEditor') as Partial<ConfigEditor> | undefined;
    if (entry && typeof editor?.edit === 'function' && editor.entries?.().includes(entry))
      return editor as ConfigEditor;
    return undefined;
  }

  read() {
    const entry = this.ctx.fiber?.entry;
    const raw = entry ? (entry.options.config ?? {}) : (this.raw ?? {});
    return {
      ...project(raw),
      revision: revision(raw),
      writable: this.editorFor(entry) !== undefined,
    };
  }

  isDefault(): boolean {
    const { config, invalid } = this.read();
    return !invalid && isDeepStrictEqual(config, defaults);
  }

  async write(body: unknown) {
    const { config, revision: expected } = settingsWrite.parse(body);
    const entry = this.ctx.fiber?.entry;
    const editor = this.editorFor(entry);
    if (!entry || !editor)
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SETTINGS_UNAVAILABLE',
        'This profile has no writable Commons configuration entry.',
      );

    // Validate a newly selected file before replacing a working configuration.
    // Community-only edits are independent of the Host environment and signing key.
    const previous = project(entry.options.config ?? {}).config;
    if (config.identity.keyFile && config.identity.keyFile !== previous.identity.keyFile)
      await loadIdentity(parseDshCommonsConfig(config, { env: {} }));

    try {
      await editor.edit(entry, (current) => {
        if (revision(current) !== expected)
          throw new CommonsPluginError(
            'COMMONS_PLUGIN_SETTINGS_CONFLICT',
            'Commons settings changed. Reload the current settings before saving.',
          );
        return Object.fromEntries(
          Object.entries(config).filter(
            ([key, value]) =>
              Object.hasOwn(current, key) ||
              !isDeepStrictEqual(value, defaults[key as keyof ParsedDshCommonsConfig]),
          ),
        );
      });
    } catch (error) {
      if (error instanceof CommonsPluginError) throw error;
      throw new CommonsPluginError(
        'COMMONS_PLUGIN_SETTINGS_UNAVAILABLE',
        'DSH could not apply the profile change. Check whether this entry is writable or overridden by another patch.',
      );
    }
    // Loader keeps the existing fiber when the effective configuration is unchanged.
    await this.retryCapabilities();
    return { saved: true };
  }
}
