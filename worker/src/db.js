// Thin async wrapper over Cloudflare D1 (SQLite). Gives us get/all/run/batch
// helpers with the same argument style the app already uses.
//
// D1 has no interactive BEGIN/COMMIT transactions in the Workers binding — only
// db.batch([...]) which runs a set of statements atomically. So handlers that
// need atomicity read first (autocommit), then batch their writes. Uniqueness
// constraints guard against the small read-then-write race that remains.
export function makeDb(D1) {
  return {
    raw: D1,

    async get(sql, ...args) {
      return await D1.prepare(sql).bind(...args).first();
    },

    async all(sql, ...args) {
      const r = await D1.prepare(sql).bind(...args).all();
      return r.results || [];
    },

    async run(sql, ...args) {
      const r = await D1.prepare(sql).bind(...args).run();
      return {
        changes: r.meta?.changes ?? 0,
        lastInsertRowid: r.meta?.last_row_id ?? null,
      };
    },

    // statements: array of { sql, args } — executed atomically in order.
    async batch(statements) {
      if (!statements.length) return;
      const prepared = statements.map(s => D1.prepare(s.sql).bind(...(s.args || [])));
      await D1.batch(prepared);
    },
  };
}
