import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startLocalAuthorityServer } from './local-authority-server';

async function main(): Promise<void> {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) throw new Error('LOCALAPPDATA is required for the local authority database.');

  const portText = process.env.BEUN_LOCAL_AUTHORITY_PORT ?? '8782';
  if (!/^\d{1,5}$/.test(portText)) throw new Error('BEUN_LOCAL_AUTHORITY_PORT must be a TCP port number.');
  const port = Number(portText);
  if (port < 1024 || port > 65535 || port === 8081) throw new Error('BEUN_LOCAL_AUTHORITY_PORT must be a dedicated non-8081 port from 1024 to 65535.');
  const webOrigin = process.env.BEUN_LOCAL_AUTHORITY_WEB_ORIGIN ?? 'http://localhost:8081';
  const databaseDirectory = join(localAppData, 'BEUN Academy', 'dev');
  const databasePath = join(databaseDirectory, 'beun_academy_local.db');

  await mkdir(databaseDirectory, { recursive: true });
  const server = await startLocalAuthorityServer({ databasePath, port, allowedOrigins: [webOrigin] });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await server.closeAsync();
    throw new Error('The local authority server failed to bind a TCP port.');
  }

  console.log(JSON.stringify({ host: '127.0.0.1', port: address.port, databasePath }));
  const close = () => { void server.closeAsync().finally(() => process.exit(0)); };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Local authority startup failed.';
  console.error(message);
  process.exitCode = 1;
});
