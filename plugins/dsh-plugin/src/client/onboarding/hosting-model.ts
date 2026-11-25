export const INITIAL_PACKAGE_TITLE = '我的社区服务';
export const READY_EXAMPLE = '{"status":"ready","database":"ok","matrix":"ok","media":"ok"}';
export const READY_COMPONENTS = ['database', 'matrix', 'media'] as const;

/** Validate before inserting the account ID into a terminal command. */
export function accountId(value: string | undefined): string | undefined {
  const id = value?.trim().toLowerCase();
  return id && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)
    ? id
    : undefined;
}

export function bootstrapCommand(id: string | undefined): string | undefined {
  const owner = accountId(id);
  if (owner === undefined) return undefined;
  return `node deploy/community.mjs exec -T node node dist/cli/community.js bootstrap first-package "${INITIAL_PACKAGE_TITLE}" ${owner}`;
}

export function readReadyResult(value: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed))
      return parsed as Record<string, unknown>;
  } catch {
    // The user can retry with the JSON response from the readiness page.
  }
  return undefined;
}
