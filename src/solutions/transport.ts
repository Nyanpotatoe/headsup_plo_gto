/* How requests reach the engine: a Web Worker, or the current thread where there is none. */
import type { WorkerRequest, WorkerResponse } from './protocol';

export interface Transport {
  post(request: WorkerRequest): void;
  close(): void;
}

export type TransportFactory = (
  onResponse: (response: WorkerResponse) => void,
  onCrash: (reason: string) => void,
) => Transport;

export const workerTransport: TransportFactory = (onResponse, onCrash) => {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<WorkerResponse>) => onResponse(event.data);
  worker.onerror = (event) => onCrash(event.message || 'failed to load');
  worker.onmessageerror = () => onCrash('unreadable message');
  return {
    post: (request) => worker.postMessage(request),
    close: () => worker.terminate(),
  };
};

/** For tests (jsdom has no `Worker`). Loaded on demand to keep the engine out of the app bundle. */
export const inProcessTransport: TransportFactory = (onResponse, onCrash) => {
  let open = true;
  const responder = import('./protocol').then((m) => m.createResponder());
  return {
    post(request) {
      void responder.then(
        (respond) => {
          if (open) onResponse(respond(request).response);
        },
        (error: unknown) => onCrash(String(error)),
      );
    },
    close() {
      open = false;
    },
  };
};

export const defaultTransport: TransportFactory = (onResponse, onCrash) =>
  (typeof Worker === 'undefined' ? inProcessTransport : workerTransport)(onResponse, onCrash);
