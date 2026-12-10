import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { CommonsPluginError, type CredentialStoreLike } from '@dsh-commons/dsh-adapter';
import { DshError, nodeIdSchema, nodeRootCredentialSchema, sha256Hex } from '@dsh-commons/protocol';
import { z } from 'zod';

const endpoint = z
  .url({ protocol: /^https?$/ })
  .max(2048)
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return !url.username && !url.password && !/[?#\\]/.test(value);
  }, 'Enter an HTTP or HTTPS node address without credentials, query parameters or fragments.')
  .transform((value) => new URL(value).href.replace(/\/+$/, ''));

const nodeSchema = z.strictObject({
  id: z.uuid(),
  revision: z.uuid(),
  name: z.string().trim().min(1).max(120),
  endpoint,
  auth: z.enum(['token', 'iam']),
  nodeId: nodeIdSchema.optional(),
});
const registrySchema = z.strictObject({ version: z.literal(1), nodes: z.array(nodeSchema) });
export const managedNodeWriteSchema = nodeSchema
  .omit({ nodeId: true })
  .partial({ id: true, revision: true })
  .extend({
    auth: nodeSchema.shape.auth.default('token'),
    token: z.string().trim().min(1).max(4096).optional(),
  })
  .refine((node) => (node.id === undefined) === (node.revision === undefined), {
    message: 'Reload the node list and edit the current version of this node.',
  });
export type ManagedNode = z.output<typeof nodeSchema>;
export type ManagedNodeWrite = z.output<typeof managedNodeWriteSchema>;
export type ManagedNodeConnection = Pick<ManagedNode, 'name' | 'endpoint' | 'auth'> & {
  token: string;
};
type NodeToVerify = Omit<ManagedNodeConnection, 'token'> & { token?: string; nodeId?: string };

// DSH may briefly have two live plugin instances for the same profile during reload.
const pendingWrites = new Map<string, Promise<ManagedNode>>();
const pendingRootWrites = new Map<string, Promise<string>>();

function credentialKey(file: string, revision: string): string {
  return `DSH_COMMONS_MANAGED_NODE_${sha256Hex(file + revision).toUpperCase()}`;
}

function storageError() {
  return new CommonsPluginError(
    'COMMONS_PLUGIN_SETTINGS_UNAVAILABLE',
    'The managed node list is unavailable. Ask the DSH profile administrator to check the profile directory and its permissions.',
  );
}

function credentialError() {
  return new CommonsPluginError(
    'COMMONS_PLUGIN_CREDENTIALS_UNAVAILABLE',
    'The node credential is unavailable. Ask the DSH profile administrator to check credential storage, then enter the node credential again.',
  );
}

function findNode(nodes: ManagedNode[], id: string, revision: string | undefined) {
  const node = nodes.find((entry) => entry.id === id);
  if (!node)
    throw new CommonsPluginError(
      'COMMONS_PLUGIN_UNKNOWN_NODE',
      'The managed node could not be found. Reload the node list and select a node again.',
    );
  if (node.revision !== revision)
    throw new CommonsPluginError(
      'COMMONS_PLUGIN_SETTINGS_CONFLICT',
      'The managed node changed. Reload the node list and select it again.',
    );
  return node;
}

export class ManagedNodes {
  private readonly file?: string;

  constructor(
    profile: unknown,
    private readonly credentials: () => CredentialStoreLike | undefined,
  ) {
    const dir = z.object({ dir: z.string() }).safeParse(profile).data?.dir;
    if (dir && isAbsolute(dir)) this.file = join(dir, 'dsh-commons-managed-nodes.json');
  }

  async list(): Promise<{ nodes: ManagedNode[]; writable: boolean }> {
    if (!this.file) return { nodes: [], writable: false };
    return { nodes: await this.read(this.file), writable: true };
  }

  async target(id: string, revision: string): Promise<ManagedNode> {
    if (!this.file) throw storageError();
    return findNode(await this.read(this.file), id, revision);
  }

  async connection(id: string, revision: string): Promise<ManagedNodeConnection> {
    const connection = await this.savedConnection(id, revision);
    if (!connection) throw credentialError();
    return connection;
  }

  async savedConnection(id: string, revision: string): Promise<ManagedNodeConnection | undefined> {
    if (!this.file) throw storageError();
    const node = await this.target(id, revision);
    const token = await this.tokenFor(this.file, node);
    return token ? { name: node.name, endpoint: node.endpoint, auth: node.auth, token } : undefined;
  }

  async save(
    input: ManagedNodeWrite,
    verify: (connection: NodeToVerify) => Promise<string | void>,
  ): Promise<ManagedNode> {
    const change = managedNodeWriteSchema.parse(input);
    const file = this.file;
    if (!file) throw storageError();
    const store = this.credentials();
    const previous = pendingWrites.get(file);
    const result = (previous?.catch(() => undefined) ?? Promise.resolve()).then(async () => {
      const nodes = await this.read(file);
      const existing = change.id ? findNode(nodes, change.id, change.revision) : undefined;
      if (nodes.some((node) => node.id !== existing?.id && node.endpoint === change.endpoint))
        throw new DshError('BAD_REQUEST', 'This address is already saved. Edit the existing node.');
      let token = change.token;
      if (!token && existing) {
        if (change.endpoint === existing.endpoint && change.auth === existing.auth) {
          token = await this.tokenFor(file, existing);
          if (!token && !existing.nodeId) throw credentialError();
        } else if (!existing.nodeId) {
          throw new DshError(
            'BAD_REQUEST',
            'Enter a credential issued for this node and authentication method.',
          );
        }
      }
      const connection = { name: change.name, endpoint: change.endpoint, auth: change.auth };
      if (token && !store) throw credentialError();
      const pinned = existing?.endpoint === change.endpoint ? existing.nodeId : undefined;
      const nodeId = await verify({
        ...connection,
        ...(token ? { token } : {}),
        ...(pinned ? { nodeId: pinned } : {}),
      });
      const next = {
        ...connection,
        id: existing?.id ?? randomUUID(),
        revision: randomUUID(),
        ...(nodeId ? { nodeId } : {}),
      };
      const key = credentialKey(file, next.revision);
      // A unique credential per revision keeps the previous endpoint/token pair usable until rename commits.
      try {
        if (token) await store!.set(key, token);
      } catch {
        throw credentialError();
      }
      const updated = existing
        ? nodes.map((node) => (node.id === next.id ? next : node))
        : [...nodes, next];
      const temp = `${file}.${next.revision}.tmp`;
      try {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 });
        await writeFile(temp, JSON.stringify({ version: 1, nodes: updated }), {
          flag: 'wx',
          mode: 0o600,
        });
        await rename(temp, file);
      } catch {
        if (token) await store?.unset(key).catch(() => undefined);
        throw storageError();
      } finally {
        await unlink(temp).catch(() => undefined);
      }
      if (existing)
        await store?.unset(credentialKey(file, existing.revision)).catch(() => undefined);
      return next;
    });
    pendingWrites.set(file, result);
    try {
      return await result;
    } finally {
      if (pendingWrites.get(file) === result) pendingWrites.delete(file);
    }
  }

  async rootCredential(endpoint: string, nodeId: string, create: true): Promise<string>;
  async rootCredential(endpoint: string, nodeId: string): Promise<string | undefined>;
  async rootCredential(
    endpoint: string,
    nodeId: string,
    create = false,
  ): Promise<string | undefined> {
    const store = this.credentials();
    if (!this.file || !store) {
      if (create) throw credentialError();
      return undefined;
    }
    const address = new URL(endpoint).href.replace(/\/+$/, '');
    const key = `DSH_COMMONS_NODE_ROOT_${sha256Hex(JSON.stringify([this.file, address, nodeId])).toUpperCase()}`;
    const read = async () =>
      nodeRootCredentialSchema.safeParse((await store.resolve(key))?.value).data;
    try {
      const pending = pendingRootWrites.get(key);
      if (pending) return await pending;
      if (!create) return await read();
      const writing = read().then(async (existing) => {
        if (existing) return existing;
        const credential = `dsh-root-${randomBytes(32).toString('base64url')}`;
        await store.set(key, credential);
        if ((await read()) !== credential) throw credentialError();
        return credential;
      });
      pendingRootWrites.set(key, writing);
      try {
        return await writing;
      } finally {
        pendingRootWrites.delete(key);
      }
    } catch {
      throw credentialError();
    }
  }

  private async read(file: string): Promise<ManagedNode[]> {
    try {
      const raw = await readFile(file, 'utf8');
      return registrySchema.parse(JSON.parse(raw) as unknown).nodes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw storageError();
    }
  }

  private async tokenFor(file: string, node: ManagedNode): Promise<string | undefined> {
    const result = await this.credentials()
      ?.resolve(credentialKey(file, node.revision))
      .catch(() => null);
    return result?.value || undefined;
  }
}
