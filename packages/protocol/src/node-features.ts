/** First stable Commons node release that provides each recognized panel feature. */
export const NODE_SERVER_FEATURES = {
  'node.root-admin': '0.1.0',
  'node.settings': '0.1.0',
  'community.operator-grants': '0.1.0',
  'community.root-operator': '0.1.0',
} as const;

export type NodeServerFeature = keyof typeof NODE_SERVER_FEATURES;

const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function isNodeServerVersion(value: string): boolean {
  return value.length <= 64 && versionPattern.test(value);
}

/** Compare an advertised version to a feature's minimum stable release. */
export function serverVersionAtLeast(current: string, required: string): boolean {
  const version = current.length <= 64 ? versionPattern.exec(current) : null;
  const minimum = required.length <= 64 ? versionPattern.exec(required) : null;
  if (!version || !minimum || minimum[4] !== undefined) return false;

  for (const [index, component] of version.slice(1, 4).entries()) {
    const difference = BigInt(component) - BigInt(minimum[index + 1]!);
    if (difference !== 0n) return difference > 0n;
  }
  return version[4] === undefined;
}
