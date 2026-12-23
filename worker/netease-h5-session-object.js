import { DurableObject } from 'cloudflare:workers';
import schema from '../scripts/netease-h5-schema.sql';

export class NeteaseH5Sessions extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(schema);
  }

  execute(queries) {
    // RPC is available exclusively through the Pages namespace binding.
    return this.ctx.storage.transactionSync(() => queries.map(({ sql, parameters }) => {
      const cursor = this.ctx.storage.sql.exec(sql, ...parameters);
      const [first] = cursor.toArray();
      return { first: first ?? null, meta: { changes: cursor.rowsWritten } };
    }));
  }
}

export default {
  fetch() { return new Response('Not found', { status: 404 }); },
};
