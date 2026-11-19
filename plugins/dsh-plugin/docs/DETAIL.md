# DSH Commons

Connects DSH to a Commons capability plane: one read-only
catalog tool for the model, a right-sidebar panel for people, and explicit
per-session opt-in for peer capability tools. Everything the panel shows comes
from the Host half's `/api/dsh-commons/*` routes.

## Setup

Prerequisites:

- DSH 0.2.2-rc.2 (the verified host version; see `docs/compatibility.md` in the
  repository).
- A built repository (`pnpm install && pnpm build`).
- A Commons node identity: an Ed25519 key file in the format the node server
  uses (`pnpm node:keygen`), or an existing node key file.

Install the local bundle in DSH:

- Web: **Plugins** → **Add plugin** → choose the `plugins/dsh-plugin`
  directory.
- CLI: `dsh plugin --profile <profile> add link:/path/to/dsh-commons/plugins/dsh-plugin`.

The first install starts unconfigured: the panel explains what is missing and
the model sees no Commons tools until a valid configuration exists.

## Configuration

Override the inserted row in the profile's `cordis.patch.yml`:

```yaml
- id: dsh-commons
  name: '@dsh-commons/dsh-plugin'
  config:
    identity:
      # Absolute path recommended. Omit it to fall back to DSH_KEY_FILE or
      # DSH_PRIVATE_KEY_JWK.
      keyFile: /srv/dsh-commons/.data/node-key.json
    node:
      alias: local
      endpoint: 'http://127.0.0.1:8080'
    peers:
      - alias: b
        endpoint: 'http://127.0.0.1:18082'
        nodeId: 'dsh:...'
        publicKeyJwk:
          kty: OKP
          crv: Ed25519
          x: '...'
    subject: 'node:dsh:...' # optional; defaults to node:<identity nodeId>
    admin:
      enabled: false
      tokenKey: DSH_COMMONS_ADMIN_TOKEN
    tools:
      autoEnable: []
    limits:
      timeoutMs: 15000
      envelopeTtlSeconds: 60
      maxOutputChars: 6000
```

Reload DSH (or let HMR reload the row) after editing the config. The panel and
the tools use the same configuration.

The admin token is resolved from DSH credentials under `admin.tokenKey`, then
from `process.env[tokenKey]`. The configuration never contains the token value.

## Tool exposure policy

- `commons_catalog` is the only default model tool. It lists configured nodes and
  their verified capabilities and cannot invoke anything.
- A peer capability becomes a tool only after a person enables it in the panel
  for the current session. Disabling it removes the tool immediately.
- Capability tool names derive from the node alias and capability id, are
  sanitized to `[A-Za-z0-9_-]`, and stay at or below 64 characters.
- Tool parameters come from the manifest input schema, projected into the JSON
  Schema subset DSH supports; a schema that cannot be projected degrades to one
  `input` object parameter.
- There is no generic invocation tool and no admin tool. Administration exists
  only in the panel with an admin token.
- Tools resolve subject and scopes from configuration and the manifest; the
  model cannot choose them. Calls are not retried unless an idempotency key is
  supplied.

## Panel sections

Open the panel from the right-sidebar guide page (**Commons**) or from the
session-header **Commons** button. The panel is session-scoped.

- **Status bar** — identity node id, subject, local node health, peer count,
  admin on/off badge, refresh.
- **Targets** — the local node and every pinned peer with their online state.
- **Channels** — search the verified catalog of the selected node; clicking a
  row opens that channel's IM conversation. Tap the conversation header for the
  channel detail page, whose **Function** tab carries the manifest (provider,
  scopes, input schema, generated tool name) and the session enable/disable
  controls. Drop notices report entries that failed signature or manifest
  verification.
- **Invoke a peer capability** — pick a peer and one of its capabilities, edit
  the JSON input, optionally add an idempotency key, and read the result status,
  request id, attempts, duration and output.
- **Enabled tools in this session** — the read-only catalog tool and every
  enabled capability tool, each with a disable control.
- **Administration** (only when `admin.enabled`) — grants, peers, audit and a
  publishing request console, all through the Host's owner-only admin route.
- **Admin token** — token configured/missing state and a write-only form. The
  token value is never read back or displayed.

Errors render with their stable code, message and optional details; loading and
empty states are explicit.

## Security boundaries

- The browser only calls relative `/api/dsh-commons/*` routes on the DSH origin.
  It never contacts a Commons node, so no node address, private key or admin
  token reaches the page.
- The Host half holds the node private key in memory only; it is never logged,
  returned, or rendered.
- Catalog entries are shown only after signature and manifest verification;
  rejected entries are reported as dropped and never rendered as capabilities.
- Remote manifest and invocation text is rendered as plain text. The only raw
  HTML insertion is the panel's own static stylesheet.
- A local node cannot invoke its own capabilities: the protocol requires the
  issuer to be a registered peer, so the panel only enables and invokes peers.
- Failure is safe: unreachable nodes, missing tokens and invalid configuration
  return stable error codes instead of crashing another plugin.

## Known limitations

- Enablement is in-process memory. A DSH restart returns to "catalog tool only";
  tools also disappear when the session ends.
- Grants and audit lists need the node admin token. A user without an admin token
  cannot see them; a user-level API is out of scope for this version.
- A node cannot invoke its own capabilities. Registering the node as a peer of
  itself works around the protocol rule but is not recommended.
- No automatic key generation: the identity must point to an existing key file
  or an inline JWK.
- A manifest schema outside the supported JSON Schema subset serves as a single
  `input` object parameter rather than a typed argument list.

## Verification status

Adapter and Host routes are covered by automated tests (fake DSH context plus
real in-process nodes). The panel's visual behaviour and installation into a
live DSH profile are verified by the user in the target profile; this document
does not claim otherwise.
