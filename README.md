# DSH Commons

> **A federated capability layer for independent DSH communities.**

English · [简体中文](README.zh.md)

------------------------------------------------------------------------

## Overview

**DSH Commons** is an open capability protocol and reference
implementation for DeepSeek Harness (DSH). It enables independently
operated nodes to publish, discover, authorize, and invoke capabilities
provided by DSH agents, remote tools, and knowledge services.

DSH Commons is not a centrally operated community platform. It provides
a self-hostable, interoperable **capability plane**. Each operator
controls their own node, data, keys, providers, and access policies.
Nodes communicate directly when their configured trust and network
policies permit it; no Commons-operated central service is required for
node-to-node invocation.

An underlying federated IM system provides messaging, membership, and
channel interactions. Commons provides capability manifests, versions,
node identity, trust, authorization, remote invocation, and audit
metadata. The two are integrated through adapters rather than tightly
coupled.

## Principles

-   **Operator autonomy:** anyone can run a Commons Node without
    registering with the project maintainers.
-   **Federation:** independent nodes interoperate without sharing a
    database or central account system.
-   **Capabilities first:** channels can serve as discovery and
    discussion entry points for reusable services.
-   **Explicit authorization:** membership, peer trust, discovery, and
    invocation grants are separate.
-   **Replaceable IM:** use adapters for existing federated messaging
    systems instead of rebuilding an IM stack.
-   **Independent agents:** user-side and provider-side DSH instances
    remain independently operated.
-   **Progressive validation:** prove secure invocation between two
    independent nodes before building a full community experience.

## Architecture

The system has three logical planes:

1.  **Agent Layer:** user-side DSH plugins, provider-side DSH agents,
    tool registration, and session integration.
2.  **Commons Capability Plane:** independently deployed node identity,
    capability registry, trust and policy enforcement, invocation
    gateway, provider management, and audit metadata.
3.  **Federated IM Plane:** independently operated messaging servers
    connected through their own federation protocol. Commons integrates
    through an IM adapter.

Public directories, hosted instances, recommendation services, and
community portals may exist, but they are optional. They must not become
mandatory dependencies for communication between already-known nodes.

## Core concepts

-   **Commons Node:** an independently operated service with its own
    data, keys, capabilities, and policies.
-   **Node Identity:** a stable identifier, endpoint, and public-key
    information for a node.
-   **Peer / Trust Relationship:** an explicitly configured relationship
    with a defined interaction scope.
-   **Capability Manifest:** a structured declaration of capability
    identity, version, schemas, provider, and required scopes.
-   **Capability Release:** an immutable published version with
    compatibility and integrity metadata.
-   **Provider:** the endpoint, worker, local tool, or DSH agent that
    executes a capability.
-   **Capability Grant:** an authorization record for a subject,
    capability, and scope.
-   **Invocation:** a remote call with request identity, status, result
    summary, and audit metadata.
-   **IM Adapter:** an integration layer for a specific messaging
    system.
-   **Directory:** an optional discovery index, not an authority that
    controls publication or every invocation.

## Invocation flow

1.  A user-side DSH discovers a capability and its version through a
    channel or trusted node.
2.  The user reviews the publisher, required scopes, data requirements,
    and side effects.
3.  The user explicitly enables the capability and grants the required
    permissions.
4.  The caller sends an authenticated request containing the request ID,
    target capability, version, subject, scopes, expiry, and input.
5.  The target node validates the caller, request freshness, replay
    protections, local authorization policy, and quotas.
6.  The target node routes the request to its provider and handles
    timeouts, idempotency, and errors.
7.  A structured result is returned, while necessary invocation metadata
    is audited locally.
8.  The user-side DSH decides how to present the result and whether it
    should be posted back to an IM channel.

A node signature proves control of a signing key; it does not by itself
prove that the asserted user is authorized. The target node must make
its own authorization decision.

## Security model

-   Default deny and least-privilege scopes.
-   Channel membership does not automatically grant capability access.
-   Peer trust, IM membership, and capability authorization remain
    distinct.
-   Messages, manifests, skills, tool results, and agent outputs are
    untrusted inputs.
-   Local files, environment variables, secrets, and private sessions
    remain private by default.
-   Capability discovery never automatically installs or executes local
    code.
-   Requests require expiry, unique identifiers, replay protections, and
    appropriate rate limits.
-   Revocation, key rotation, audit retention, and failure semantics
    must be specified and tested.
-   Nodes can reject peers and restrict inbound or outbound federation.

## Roadmap

Implementation plans: [`docs/plans/p0.md`](docs/plans/p0.md) and [`docs/plans/p1.md`](docs/plans/p1.md) (in Chinese). Architecture decisions are recorded in [`docs/adr/`](docs/adr/).

**P0-A --- Single-node capability flow**

-   Establish the TypeScript project, CI, and local development
    environment.
-   Verify the target DSH plugin API and lifecycle.
-   Define Node Identity and Capability Manifest.
-   Implement local provider registration, authorization, and
    invocation.
-   Test success, denial, timeout, and revocation.

**P0-B --- Two-node interoperability**

-   Run two independent nodes with separate databases and keys.
-   Define peer trust and remote directory retrieval.
-   Implement authenticated, authorized, replay-protected RPC.
-   Test revocation, denial, node outages, and timeouts.

**P0-C --- Federated IM integration**

-   Define the IM adapter contract.
-   Evaluate Matrix as the first federated IM integration.
-   Expose capability discovery through channel interactions.
-   Document encrypted-room and bot-identity limitations.

**P1 --- Operable capability network**

-   Versioned releases, compatibility, integrity checks, quotas, audit,
    and key rotation.
-   Standard providers for remote tools, channel agents, and knowledge
    services.
-   Native user and administrator DSH plugin with a right-side panel and
    opt-in, session-scoped capability tools (see
    [`docs/guides/dsh-plugin.md`](docs/guides/dsh-plugin.md)).
-   Optional directories without mandatory central dependencies.
-   Observability, backup, and recovery.

**P2 --- Federated collaboration**

-   Controlled agent delegation and cross-node workflows.
-   Optional discovery and recommendation services.
-   Additional IM adapters and deployment modes.
-   More automated discovery without a mandatory central authority.

## Non-goals

-   Rebuilding a complete IM server or requiring one central community.
-   Requiring a project-maintained global identity, directory, or
    invocation gateway.
-   Replacing the DSH agent loop, model runtime, or plugin framework.
-   Granting all capabilities implicitly through membership or peer
    trust.
-   Automatically installing or executing third-party local code.
-   Building complex billing or token economics during P0.

## Project status

-   **Stage:** Pre-alpha — P0 capability plane implemented
    (single node, two nodes, IM discovery); native DSH plugin and
    right-side panel landed
-   **DSH integration:** `plugins/dsh-plugin` (native bundle) and
    `packages/dsh-adapter`; see [`docs/guides/dsh-plugin.md`](docs/guides/dsh-plugin.md)
    and [`ADR-0005`](docs/adr/0005-dsh-native-plugin-bundle.md)
-   **Verification:** [`docs/evidence/p0-verification.md`](docs/evidence/p0-verification.md)
-   **Known gaps:** real Synapse and container validation pending
    (see [`docs/reference/compatibility.md`](docs/reference/compatibility.md))
-   **Audience:** DSH users, independent operators, channel agents, and
    capability providers
-   **Core deliverables:** open protocol, self-hostable Commons Node,
    DSH plugins, SDK, and adapters
-   **Preferred stack:** TypeScript / Node.js
-   **IM strategy:** adapters for existing federated IM systems; Matrix
    is the first candidate to validate
-   **License:** To be decided

Protocol details, data models, IM selection, and DSH integration remain
subject to validation. Before committing to the full implementation,
verify the upstream DSH APIs and the two-node invocation flow, and
record major choices in `docs/adr/`.
