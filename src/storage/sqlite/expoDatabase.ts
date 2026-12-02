/** Native SQLite module loader; Metro resolves the web-specific guard on web. */
export async function openExpoDatabase(name: string) {
  const sqlite = await import('expo-sqlite');
  return sqlite.openDatabaseAsync(name);
}
