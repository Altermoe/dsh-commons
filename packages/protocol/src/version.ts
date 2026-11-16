/** Wire protocol version carried by every invocation envelope. */
export const PROTOCOL_VERSION = 'dsh.envelope/1';

/** Schema version carried by every capability manifest. */
export const MANIFEST_SCHEMA_VERSION = 'dsh.manifest/1';

/** Versions this implementation accepts. Unknown versions are rejected explicitly. */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = [PROTOCOL_VERSION];

export function isSupportedProtocolVersion(version: string): boolean {
  return SUPPORTED_PROTOCOL_VERSIONS.includes(version);
}
