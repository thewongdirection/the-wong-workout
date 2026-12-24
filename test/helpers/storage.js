// A fake of a SQLite-backed Durable Object's `ctx.storage`: the synchronous
// key-value API only. Values are copied, as the real one does; `puts` lists every write.

export function fakeStorage() {
  const values = new Map();
  const puts = [];
  return {
    puts,
    kv: {
      get: (key) => structuredClone(values.get(key)),
      put(key, value) {
        puts.push([key, structuredClone(value)]);
        values.set(key, structuredClone(value));
      },
    },
  };
}
