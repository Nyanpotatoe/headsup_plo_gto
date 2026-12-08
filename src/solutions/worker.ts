/* Web Worker entry point. Everything it does lives in `protocol.ts`, where it can be tested. */
import { createResponder } from './protocol';
import type { WorkerRequest } from './protocol';

const respond = createResponder();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { response, transfer } = respond(event.data);
  self.postMessage(response, { transfer: transfer as ArrayBuffer[] });
};
