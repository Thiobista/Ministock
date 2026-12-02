/**
 * Safety rules for the integration test database. Destructive operations are
 * only ever performed when the database name ends with "_test", checked both
 * on the configured URL and on the database actually connected to.
 */

export function requireTestDatabaseUrl(): string {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    throw new Error(
      "DATABASE_URL_TEST is not set. Integration tests need a dedicated PostgreSQL database whose name ends " +
        "with _test (see README → Running tests).",
    );
  }
  assertTestDatabaseName(databaseNameFromUrl(url));
  return url;
}

export function databaseNameFromUrl(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ""));
}

export function assertTestDatabaseName(name: string): void {
  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(`Refusing to run integration tests against database "${name}": its name must end with _test.`);
  }
}
