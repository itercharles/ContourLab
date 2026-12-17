import { describe, expect, it } from 'vitest';
import { combineDoses } from './doseCombine';
import { DoseCombineClient, type CombineWorkerLike } from './doseCombineClient';
import type { DoseCombineRequest } from './doseCombineWorker';
import { makeTestGrid } from './testDoseGrid';

class FakeWorker implements CombineWorkerLike {
  onmessage: CombineWorkerLike['onmessage'] = null;
  onerror: CombineWorkerLike['onerror'] = null;
  requests: DoseCombineRequest[] = [];
  terminated = false;
  postMessage(message: DoseCombineRequest) { this.requests.push(message); }
  answer(index: number) {
    const { token, first, second, operation } = this.requests[index];
    this.onmessage?.({ data: { token, result: combineDoses(first, second, operation) } } as never);
  }
  terminate() { this.terminated = true; }
}

const first = makeTestGrid({ sopInstanceUID: 'a', dose: () => 2 });
const second = makeTestGrid({ sopInstanceUID: 'b', dose: () => 3 });

describe('DoseCombineClient', () => {
  it('@links:SRS-068 @testing:T4 resolves the current request and drops the answer of one that was replaced', async () => {
    const worker = new FakeWorker();
    const client = new DoseCombineClient(worker);
    const stale = client.combine(first, second, 'sum');
    const current = client.combine(first, second, 'difference');
    expect(await stale).toBeNull();
    worker.answer(0); // late answer of the replaced request: ignored
    worker.answer(1);
    const result = await current;
    expect(result?.ok && result.grid.derived?.operation).toBe('difference');
  });

  it('@links:SRS-068 @testing:T4 a cancelled request settles with null and its late answer is ignored', async () => {
    const worker = new FakeWorker();
    const client = new DoseCombineClient(worker);
    const pending = client.combine(first, second, 'sum');
    client.cancel();
    expect(await pending).toBeNull();
    worker.answer(0);
  });

  it('@links:SRS-068 @testing:T4 a worker error gives the reason as a failed combination', async () => {
    const worker = new FakeWorker();
    const client = new DoseCombineClient(worker);
    const pending = client.combine(first, second, 'sum');
    worker.onerror?.({ message: 'out of memory' } as ErrorEvent);
    const result = await pending;
    expect(result).toMatchObject({ ok: false });
    expect(result && !result.ok && result.reason).toContain('out of memory');
  });

  it('disposing stops the worker', () => {
    const worker = new FakeWorker();
    new DoseCombineClient(worker).dispose();
    expect(worker.terminated).toBe(true);
  });
});
