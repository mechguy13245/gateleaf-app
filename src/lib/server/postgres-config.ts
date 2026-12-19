import type { PoolConfig } from "pg";

export function postgresConnectionOptions(
  connectionUrl: string,
  ca?: string,
): PoolConfig {
  const url = new URL(connectionUrl);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username
  )
    throw new Error("Invalid database URL");
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const loopback = ["localhost", "127.0.0.1", "::1"].includes(hostname);
  // Pass explicit fields instead of a connection string: pg's URL query parser
  // can otherwise override host or TLS settings after Pool options are merged.
  // No URL query parameter participates in the connection configuration.
  return {
    host: hostname,
    port: url.port ? Number(url.port) : 5432,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)) || "postgres",
    ssl: loopback ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
  };
}
