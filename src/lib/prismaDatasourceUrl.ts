/**
 * Resolve the datasource URL used by the Prisma CLI (for example `prisma migrate deploy`).
 *
 * Local SQLite (`file:`) URLs are returned as-is so unpooled Postgres env vars never override them.
 * For Postgres, prefer an explicit unpooled/direct URL so session-level advisory locks work reliably
 * outside transaction poolers such as Neon PgBouncer (`-pooler`).
 */
export function resolvePrismaDatasourceUrl(envVars: Record<string, string | undefined>): string | undefined {
  const rawDatabaseUrl = envVars.DATABASE_URL?.trim();
  if (rawDatabaseUrl?.startsWith("file:")) {
    return rawDatabaseUrl;
  }

  const directUrl = [
    envVars.DATABASE_URL_UNPOOLED,
    envVars.POSTGRES_URL_NON_POOLING,
    envVars.DIRECT_URL,
  ].map((value) => value?.trim()).find(Boolean);
  if (directUrl) {
    return directUrl;
  }

  if (!rawDatabaseUrl) {
    return undefined;
  }

  try {
    const parsed = new URL(rawDatabaseUrl);
    if (parsed.hostname.endsWith(".neon.tech") && parsed.hostname.includes("-pooler.")) {
      parsed.hostname = parsed.hostname.replace("-pooler.", ".");
      return parsed.toString();
    }
  } catch {
    return rawDatabaseUrl;
  }

  return rawDatabaseUrl;
}
