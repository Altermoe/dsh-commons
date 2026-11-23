import { describe, expect, it } from 'vitest';
import {
  COMMUNITY_VERSION,
  communityCommandSchema,
  isCommunityOrigin,
  verifyCommunityCard,
} from './community.ts';
import { generateNodeKeyPair, signCanonical } from './signing.ts';

describe('community wire contract', () => {
  it('accepts HTTPS origins and loopback HTTP, rejects addresses with credentials, paths or aliases', () => {
    expect(isCommunityOrigin('https://example.com')).toBe(true);
    expect(isCommunityOrigin('http://localhost:18090')).toBe(true);
    expect(isCommunityOrigin('http://127.0.0.1')).toBe(true);
    for (const origin of [
      'not a URL',
      'http://example.com',
      'https://example.com/a',
      'https://x@example.com',
      'https://Example.com',
    ]) {
      expect(isCommunityOrigin(origin)).toBe(false);
    }
  });

  it('checks signed raw fields, freshness, canonical origin and node-key identity', async () => {
    const key = await generateNodeKeyPair();
    const other = await generateNodeKeyPair();
    const origin = 'https://example.com';
    const card = {
      version: COMMUNITY_VERSION,
      nodeId: key.nodeId,
      communityId: crypto.randomUUID(),
      origin,
      slug: 'my-space',
      title: 'My space',
      description: 'About',
      listed: false,
      joinPolicy: 'invite',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    const signature = await signCanonical(card, key.privateKeyJwk);
    const expected = { origin, nodeId: key.nodeId, publicKey: key.publicKeyJwk };
    expect(await verifyCommunityCard({ card, signature }, expected)).toEqual(card);
    expect(
      await verifyCommunityCard({ card: { ...card, title: 'Forged' }, signature }, expected),
    ).toBeNull();
    expect(
      await verifyCommunityCard({ card: { ...card, extra: 1 }, signature }, expected),
    ).toBeNull();
    expect(
      await verifyCommunityCard(
        { card, signature },
        { ...expected, origin: 'https://alias.example.com' },
      ),
    ).toBeNull();
    expect(
      await verifyCommunityCard(
        { card, signature },
        { ...expected, publicKey: other.publicKeyJwk },
      ),
    ).toBeNull();
    expect(
      await verifyCommunityCard(
        { card, signature },
        { ...expected, now: Date.parse(card.expiresAt) },
      ),
    ).toBeNull();
  });

  it('bounds media references and rejects actor injection or mutations without a required revision', () => {
    const chatId = crypto.randomUUID();
    const mediaId = crypto.randomUUID();
    const cmd = { action: 'im.messages.send', chatId, text: 'hello' };
    expect(communityCommandSchema.parse(cmd)).toEqual({ ...cmd, mediaIds: [] });
    expect(communityCommandSchema.safeParse({ ...cmd, mediaIds: [mediaId, mediaId] }).success).toBe(
      false,
    );
    expect(communityCommandSchema.safeParse({ ...cmd, actorId: crypto.randomUUID() }).success).toBe(
      false,
    );
    expect(
      communityCommandSchema.safeParse({ action: 'im.channel.archive', chatId, archived: true })
        .success,
    ).toBe(false);
  });
});
