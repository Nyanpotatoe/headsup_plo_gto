// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkerRequest, WorkerResponse } from './protocol';
import { createResponder } from './protocol';
import { defaultTransport, workerTransport } from './transport';
import type { TransportFactory } from './transport';
import { SupersededError, createWorkerClient, isSupersededError } from './workerClient';

/** A transport whose replies the test sends by hand. */
function manual() {
  const sent: WorkerRequest[] = [];
  let respond: (r: WorkerResponse) => void = () => {};
  let crash: (reason: string) => void = () => {};
  const close = vi.fn();
  const factory = vi.fn<TransportFactory>((onResponse, onCrash) => {
    respond = onResponse;
    crash = onCrash;
    return { post: (r) => void sent.push(r), close };
  });
  const reply = (i: number) => respond({ id: sent[i]?.id ?? -1, ok: true, result: null });
  return { sent, factory, close, reply, crash: (r: string) => crash(r) };
}

const payload = { spotId: 'hu-100', path: [], modelId: 'uniform', player: 'SB' } as const;

describe('createWorkerClient', () => {
  it('starts the worker lazily and runs one request at a time', async () => {
    const t = manual();
    const client = createWorkerClient(t.factory);
    expect(t.factory).not.toHaveBeenCalled();
    const first = client.request('getRange', payload);
    const second = client.request('getRange', payload);
    expect(t.sent).toHaveLength(1);
    t.reply(0);
    await first;
    expect(t.sent).toHaveLength(2);
    t.reply(1);
    await second;
    expect(t.factory).toHaveBeenCalledTimes(1);
  });

  it('never sends a queued request that has been superseded', async () => {
    const t = manual();
    const client = createWorkerClient(t.factory);
    const busy = client.request('getRange', payload);
    const stale = client.request('getRange', payload, 'a');
    const other = client.request('getRange', payload, 'b');
    const fresh = client.request('getRange', { ...payload, player: 'BB' }, 'a');
    await expect(stale).rejects.toBeInstanceOf(SupersededError);
    t.reply(0);
    t.reply(1);
    t.reply(2);
    await Promise.all([busy, other, fresh]);
    expect(t.sent.map((r) => r.id)).toEqual([1, 3, 4]);
  });

  it('rejects a superseded running request at once and ignores its late reply', async () => {
    const t = manual();
    const client = createWorkerClient(t.factory);
    const stale = client.request('getRange', payload, 'a');
    const fresh = client.request('getRange', payload, 'a');
    await expect(stale).rejects.toSatisfy(isSupersededError);
    t.reply(0);
    t.reply(0);
    t.reply(1);
    await expect(fresh).resolves.toBeNull();
    const dropped = client.request('getRange', payload, 'a');
    client.cancel('a');
    await expect(dropped).rejects.toThrow('superseded');
  });

  it('replaces a crashed worker and retries the running request on it', async () => {
    const t = manual();
    const client = createWorkerClient(t.factory);
    const running = client.request('getRange', payload);
    const next = client.request('getRange', payload);
    t.crash('boom');
    expect(t.close).toHaveBeenCalled();
    expect(t.factory).toHaveBeenCalledTimes(2);
    expect(t.sent.map((r) => r.id)).toEqual([1, 1]);
    t.reply(1);
    await expect(running).resolves.toBeNull();
    t.reply(2);
    await next;
  });

  it('reports a request that crashes a second worker, and carries on', async () => {
    const t = manual();
    const client = createWorkerClient(t.factory);
    const doomed = client.request('getRange', payload);
    const next = client.request('getRange', payload);
    t.crash('boom');
    t.crash('boom');
    await expect(doomed).rejects.toThrow('strategy worker crashed: boom');
    expect(t.factory).toHaveBeenCalledTimes(3);
    t.reply(2);
    await next;
    // A crash with nothing running only drops the worker.
    t.crash('idle');
    expect(t.factory).toHaveBeenCalledTimes(3);
  });

  it('reports a worker that cannot be created, after one more try', async () => {
    const factory = vi.fn<TransportFactory>(() => {
      throw new Error('blocked');
    });
    const client = createWorkerClient(factory);
    await expect(client.request('getRange', payload)).rejects.toThrow('blocked');
    expect(factory).toHaveBeenCalledTimes(2);
  });
  it('rejects everything outstanding on dispose', async () => {
    const t = manual();
    const client = createWorkerClient(t.factory);
    const running = client.request('getRange', payload);
    const queued = client.request('getRange', payload);
    client.dispose();
    await expect(running).rejects.toThrow('disposed');
    await expect(queued).rejects.toThrow('disposed');
  });

  it('passes on engine errors, here through the in-process fallback', async () => {
    const client = createWorkerClient(defaultTransport);
    await expect(client.request('getRange', { ...payload, spotId: 'nope' })).rejects.toThrow(
      'unknown spot',
    );
    const result = await client.request('getHandStrategy', {
      ...payload,
      hand: ['As', 'Ah', 'Kd', 'Kc'],
    });
    expect(result?.weight).toBe(1);
    client.dispose();
  });
});

describe('createResponder', () => {
  it('lists the buffers to transfer', () => {
    const respond = createResponder();
    const strategy = respond({ id: 1, type: 'getStrategy', payload });
    expect(strategy.response.ok).toBe(true);
    expect(strategy.transfer).toHaveLength(6);
    expect(respond({ id: 2, type: 'getRange', payload }).transfer).toHaveLength(2);
    // Transferring detaches buffers, so a second reply must come with fresh ones.
    expect(respond({ id: 3, type: 'getStrategy', payload }).transfer[0]).not.toBe(
      strategy.transfer[0],
    );
  });
});

describe('workers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('talks to a Web Worker when there is one', () => {
    const workers: FakeWorker[] = [];
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror: ((e: { message: string }) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      postMessage = vi.fn();
      terminate = vi.fn();
      constructor() {
        workers.push(this);
      }
    }
    vi.stubGlobal('Worker', FakeWorker);
    const onResponse = vi.fn();
    const onCrash = vi.fn();
    const transport = defaultTransport(onResponse, onCrash);
    const worker = workers[0] as FakeWorker;
    transport.post({ id: 1, type: 'getRange', payload });
    worker.onmessage?.({ data: 'reply' });
    worker.onerror?.({ message: '' });
    worker.onmessageerror?.();
    transport.close();
    expect(worker.postMessage).toHaveBeenCalled();
    expect(onResponse).toHaveBeenCalledWith('reply');
    expect(onCrash.mock.calls).toEqual([['failed to load'], ['unreadable message']]);
    expect(worker.terminate).toHaveBeenCalled();
    expect(workerTransport).toBeTypeOf('function');
  });

  it('wires the worker entry point to the engine', async () => {
    const scope = { onmessage: null as ((e: unknown) => void) | null, postMessage: vi.fn() };
    vi.stubGlobal('self', scope);
    await import('./worker');
    scope.onmessage?.({ data: { id: 7, type: 'getRange', payload } });
    expect(scope.postMessage.mock.calls[0]?.[0]).toMatchObject({ id: 7, ok: true });
    expect(scope.postMessage.mock.calls[0]?.[1].transfer).toHaveLength(2);
  });
});
