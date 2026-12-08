/* Main-thread loops over a whole range, broken up so they never block a frame. */

const SLICE_MS = 8;

/** A timer would be throttled to once a second in background tabs; a message isn't. */
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

export async function eachInSlices(count: number, visit: (i: number) => void): Promise<void> {
  let started = performance.now();
  for (let i = 0; i < count; i++) {
    visit(i);
    if ((i & 255) === 255 && performance.now() - started > SLICE_MS) {
      await nextTask();
      started = performance.now();
    }
  }
}

export async function buildInSlices<T>(count: number, build: (i: number) => T): Promise<T[]> {
  const out: T[] = [];
  await eachInSlices(count, (i) => out.push(build(i)));
  return out;
}

export async function filterInSlices<T>(
  items: readonly T[],
  keep: (item: T) => boolean,
): Promise<T[]> {
  const out: T[] = [];
  await eachInSlices(items.length, (i) => {
    const item = items[i] as T;
    if (keep(item)) out.push(item);
  });
  return out;
}
