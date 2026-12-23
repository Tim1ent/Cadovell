// Expose the same prepared-statement interface as D1 to the H5 routes.
export function neteaseH5Storage(env) {
  if (env.NETEASE_H5_DB) return env.NETEASE_H5_DB;
  const namespace = env.NETEASE_H5_STORAGE;
  if (!namespace) return null;
  const storage = namespace.getByName('cadovell-h5-sessions');
  return {
    prepare(sql) {
      return {
        bind: (...parameters) => ({
          sql,
          parameters,
          async first() { return (await storage.execute([{ sql, parameters }]))[0].first; },
          async run() { return (await storage.execute([{ sql, parameters }]))[0]; },
        }),
      };
    },
    batch(queries) {
      return storage.execute(queries.map(({ sql, parameters }) => ({ sql, parameters })));
    },
  };
}
