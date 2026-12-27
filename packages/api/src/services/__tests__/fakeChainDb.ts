/**
 * A stand-in for the Drizzle client that records every builder call and
 * resolves each awaited query with the next queued result, in order. Lets a
 * service test assert on what was written (values, set) without a database.
 */
export type Call = { tag: string; method: string; args: unknown[] };

export function createFakeChainDb() {
  const results: unknown[] = [];
  const calls: Call[] = [];
  let currentTag = '';

  const chain: Record<string, unknown> = {};
  const handler: ProxyHandler<Record<string, unknown>> = {
    get(_target, prop) {
      if (prop === 'then') {
        const value = results.length > 0 ? results.shift() : [];
        return (resolve: (v: unknown) => void) => resolve(value);
      }
      if (prop === 'transaction') {
        // Queries inside a transaction run on the same fake, tagged 'tx'.
        return (fn: (tx: unknown) => unknown) => {
          currentTag = 'tx';
          return fn(proxy);
        };
      }
      if (prop === 'tag') {
        return (label: string) => {
          currentTag = label;
          return proxy;
        };
      }
      return (...args: unknown[]) => {
        calls.push({ tag: currentTag, method: String(prop), args });
        return proxy;
      };
    },
  };
  const proxy: Record<string, unknown> = new Proxy(chain, handler);

  return {
    db: proxy,
    calls,
    queue: (...values: unknown[]) => results.push(...values),
    /** Arguments of the first call to `method` under `tag`. */
    argsOf: (tag: string, method: string) =>
      calls.find((c) => c.tag === tag && c.method === method)?.args,
    tags: () => [...new Set(calls.map((c) => c.tag))],
  };
}
