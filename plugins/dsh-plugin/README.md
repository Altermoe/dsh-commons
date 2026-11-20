# @dsh-commons/dsh-plugin

Native DSH bundle for the Commons capability plane: one read-only `commons_catalog` tool, per-session opt-in capability tools, and a right-side panel. The browser only talks to the Host's `/api/dsh-commons/*` routes; node private keys never leave the Host.

Installation, configuration, the route contract and known limitations live in the repository guide [`docs/guides/dsh-plugin.md`](../../docs/guides/dsh-plugin.md).

Requires DSH `0.2.2-rc.2` and a built checkout (`pnpm install && pnpm build`).
