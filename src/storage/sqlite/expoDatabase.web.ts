/** Persistent SQLite is not configured for Expo Web. */
export async function openExpoDatabase(_name: string): Promise<never> {
  throw new Error('Persistent SQLite is unavailable on Expo Web.');
}
