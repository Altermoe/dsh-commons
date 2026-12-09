# DSH Commons

English · [简体中文](README.zh.md)

DSH Commons gives independent communities a place of their own on DeepSeek Harness (DSH). Each circle chooses where to host its channels and whom to invite. A circle can run its own server without depending on a Commons-operated central server, global account, or public directory. The project focuses on **shared governance** so members can propose changes and decide them together under rules set by their channel owner. [Site identity and room ownership](docs/adr/0006-community-service-identity-and-rooms.md)

## A channel the members govern together

The first governance action lets members propose a temporary channel avatar. Eligible voters can see the exact image and how long it would stay up. When voting closes, a majority in favor sends the proposal to the channel agent. The agent reviews the proposal and image against the channel owner's rules. If they comply, it uses a restricted tool to apply the exact image members approved. The site restores the previous avatar at the scheduled time if the temporary version is still current. Members can check the vote, the agent's reason, and what the site did.

The demo follows a model-release celebration through a successful proposal and shows why the agent rejected a second image that also won a majority. [Watch the demo](docs/assets/channel-governance.mp4) · [Verification record](docs/evidence/channel-governance.md)

## What works today

- **Run a circle.** Operators can host a site, create communities and rooms, and share invitations. Members can sign in with a passkey, chat and vote in groups, and follow channel announcements. Each site checks room access and records who performed administrative actions. [Community verification](docs/evidence/p1-community-backend.md) · [Community service contract](specs/002-community-service/spec.md)
- **Choose when to work with another node.** Independently operated nodes can establish trust and make signed, authorized calls directly. The receiving node checks the caller and the grant for each capability. Room membership, operator privileges, and cross-node grants are separate. The repository includes the protocol, reference node, DSH plugin, SDK, and adapters. [Two-node verification](docs/evidence/p0-verification.md) · [Architecture](docs/explanation/architecture.md)

## Get started

- **Join a circle.** Install the DSH plugin, open Commons, and use the site address or invitation from your host. [Plugin guide](docs/guides/dsh-plugin.md)
- **Host your circle.** Deploy the community node with PostgreSQL, Synapse, and media storage, then set up the first service package. [Self-hosting guide](docs/guides/community-docker.md)
- **Work on Commons.** Run a local node and try a signed call between two nodes. [Getting started](docs/getting-started.md) · [Documentation map](docs/README.md)

## Roadmap

Commons is in pre-alpha. The DSH plugin store handles plugin discovery and distribution. The documentation tracks work still in progress and what remains to be verified. [Documentation map](docs/README.md) · [Known gaps](docs/evidence/gaps.md)

License to be determined.
