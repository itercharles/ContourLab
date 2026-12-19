import net from 'node:net';
import os from 'node:os';
import { test, expect } from '@playwright/test';

/**
 * CRS-010: Clinicians shall be able to reach the system and verify it is operational.
 * CRS-015: Clinicians shall be assured that patient images and structure sets can be reached only from
 *          the workstation they use.
 *
 * The ports are the ones the test stack is started on: the application's own (from BASE_URL), the API's
 * (CONTOURLAB_API_PORT, 4000) and the repository's (CONTOURLAB_ORTHANC_PORT, 8042), as vite.config.ts reads them.
 */

const applicationPort = Number(new URL(process.env.BASE_URL ?? 'http://localhost:3000').port || 3000);
const apiPort = Number(process.env.CONTOURLAB_API_PORT ?? 4000);
const repositoryPort = Number(process.env.CONTOURLAB_ORTHANC_PORT ?? 8042);

/** The first IPv4 address of the machine that is not loopback: where another computer on the network would connect. */
function networkAddress(): string | undefined {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal) return address.address;
    }
  }
  return undefined;
}

/** True when something accepts a connection at host:port within the time allowed. */
function answers(host: string, port: number, timeoutMs = 3_000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (result: boolean) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

test.describe('Reaching the system and verifying it is operational @links:CRS-010', () => {
  test('@links:CRS-010 @testing:T1 the application opens and the health endpoint answers without authentication with a service name and status', async ({
    page,
    request,
  }) => {
    await page.goto('/');
    await expect(page.getByText('Load Patient')).toBeVisible();

    const response = await request.get('/api/health');
    expect(response.status()).toBe(200);
    const health = (await response.json()) as { service?: unknown; status?: unknown };
    expect(typeof health.service).toBe('string');
    expect(health.service).not.toBe('');
    expect(health.status).toBe('ok');
  });
});

test.describe('Patient data is reachable only from the workstation @links:CRS-015', () => {
  test('@links:CRS-015 @testing:T1 the application, the API and the repository answer on the loopback address and on no other address of the machine', async () => {
    const address = networkAddress();
    test.skip(address === undefined, 'this machine has no network address other than loopback, so there is nothing to connect to');

    for (const [name, port] of [
      ['application', applicationPort],
      ['API', apiPort],
      ['repository', repositoryPort],
    ] as const) {
      // The service is up: without this a refusal could mean it is not running at all.
      expect(await answers('127.0.0.1', port), `the ${name} does not answer on 127.0.0.1:${port}`).toBe(true);
      expect(await answers(address as string, port), `the ${name} answers on ${address}:${port}`).toBe(false);
    }
  });
});
