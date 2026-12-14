# @dsh-commons/dsh-plugin

Native DSH bundle with a right-side panel for community discovery, group messaging, channel announcements, and room operations. The capability plane provides the read-only `commons_catalog` tool and per-session opt-in capability tools. The panel uses the Host's `/api/dsh-commons/*` routes for both community and capability requests.

Installation, configuration, the route contract and known limitations live in the repository guide [`docs/guides/dsh-plugin.md`](../../docs/guides/dsh-plugin.md).

Requires DSH `0.3.0-rc.1` or a compatible 0.3 release and a built checkout (`pnpm install && pnpm build`).
