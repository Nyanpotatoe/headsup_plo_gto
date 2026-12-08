/*
 * Sends one request at a time and queues the rest here, so that a superseded request that hasn't
 * started yet costs nothing.
 */
import type { Protocol, RequestType, WorkerRequest, WorkerResponse } from './protocol';
import { defaultTransport } from './transport';
import type { Transport, TransportFactory } from './transport';

export class SupersededError extends Error {
  constructor() {
    super('superseded by a newer request');
    this.name = 'SupersededError';
  }
}

export const isSupersededError = (error: unknown): boolean => error instanceof SupersededError;

export interface WorkerClient {
  /** A request with a `channel` supersedes the outstanding one on that channel. */
  request<T extends RequestType>(
    type: T,
    payload: Protocol[T]['payload'],
    channel?: string,
  ): Promise<Protocol[T]['result']>;
  cancel(channel: string): void;
  /** Rejects everything outstanding and stops the worker. A later request starts a new one. */
  dispose(): void;
}

interface Job {
  request: WorkerRequest;
  channel: string | undefined;
  /** Whether a crash has already been answered with a new worker for this job. */
  retried: boolean;
  resolve: (result: never) => void;
  reject: (error: Error) => void;
}

export function createWorkerClient(factory: TransportFactory = defaultTransport): WorkerClient {
  let transport: Transport | null = null;
  let active: Job | null = null;
  let queue: Job[] = [];
  let nextId = 0;

  const finish = (settle: (job: Job) => void) => {
    const job = active;
    active = null;
    if (job) settle(job);
    pump();
  };

  const stop = () => {
    transport?.close();
    transport = null;
  };

  const onResponse = (response: WorkerResponse) => {
    if (active?.request.id !== response.id) return;
    finish((job) => {
      if (response.ok) job.resolve(response.result as never);
      else job.reject(new Error(response.error));
    });
  };

  /** One new worker per request: a crash that repeats is reported instead. */
  const onCrash = (reason: string) => {
    stop();
    if (active && !active.retried) {
      active.retried = true;
      queue.unshift(active);
      active = null;
      pump();
    } else finish((job) => job.reject(new Error(`strategy worker crashed: ${reason}`)));
  };

  function pump(): void {
    if (active) return;
    active = queue.shift() ?? null;
    if (!active) return;
    try {
      transport ??= factory(onResponse, onCrash);
      transport.post(active.request);
    } catch (error) {
      onCrash(error instanceof Error ? error.message : String(error));
    }
  }

  const cancel = (channel: string) => {
    const dropped = queue.filter((job) => job.channel === channel);
    queue = queue.filter((job) => job.channel !== channel);
    // The running job can't be interrupted: reject its caller now and ignore the late result.
    if (active?.channel === channel) dropped.push(active);
    for (const job of dropped) job.reject(new SupersededError());
  };

  return {
    request(type, payload, channel) {
      if (channel !== undefined) cancel(channel);
      return new Promise((resolve, reject) => {
        const request = { id: ++nextId, type, payload } as WorkerRequest;
        queue.push({ request, channel, retried: false, resolve, reject });
        pump();
      });
    },
    cancel,
    dispose() {
      const outstanding = active ? [active, ...queue] : queue;
      active = null;
      queue = [];
      stop();
      for (const job of outstanding) job.reject(new Error('strategy worker disposed'));
    },
  };
}
