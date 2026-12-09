/** Least-recently-used map bounded by the total cost of its values. The newest entry always stays. */
export class Lru<V> {
  private readonly entries = new Map<string, { value: V; cost: number }>();
  private total = 0;
  private readonly maxCost: number;
  private readonly maxEntries: number;

  constructor(maxEntries: number, maxCost = Infinity) {
    this.maxEntries = maxEntries;
    this.maxCost = maxCost;
  }

  get size(): number {
    return this.entries.size;
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, cost = 1): void {
    this.remove(key);
    this.entries.set(key, { value, cost });
    this.total += cost;
    for (const oldest of this.entries.keys()) {
      const full = this.entries.size > this.maxEntries || this.total > this.maxCost;
      if (!full || oldest === key) break;
      this.remove(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
    this.total = 0;
  }

  private remove(key: string): void {
    this.total -= this.entries.get(key)?.cost ?? 0;
    this.entries.delete(key);
  }
}
