/**
 * SitePresence — single Durable Object holding the site-wide live viewer
 * count. ChatRoom objects bump it on every WebSocket accept/close, so the
 * number survives pod restarts, autoscaling and deploys — unlike the
 * in-memory heartbeat map on the Next.js pod.
 *
 * The counter lives in SQLite storage (not object memory) because DOs
 * hibernate/evict freely; memory state would silently reset to zero.
 */

interface SqlCursor {
  toArray(): Record<string, unknown>[];
}

interface SqlStorage {
  exec(query: string, ...params: (string | number | null)[]): SqlCursor;
}

interface DurableObjectStateLike {
  storage: { sql: SqlStorage };
}

const SITE_KEY = "site_viewers";

export class SitePresence {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectStateLike) {
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS counters (
      name TEXT PRIMARY KEY,
      n INTEGER NOT NULL
    )`);
  }

  async fetch(request: Request): Promise<Response> {
    const action = new URL(request.url).pathname.replace(/^\/+|\/+$/g, "");

    if (action === "inc" || action === "dec") {
      const delta = action === "inc" ? 1 : -1;
      // Single-threaded DO: read-modify-write is atomic enough, and the
      // MAX(0,…) clamp absorbs rare inc/dec drift from failed notifies.
      const next = Math.max(0, this.count() + delta);
      this.sql.exec(
        `INSERT INTO counters (name, n) VALUES (?, ?)
         ON CONFLICT(name) DO UPDATE SET n = excluded.n`,
        SITE_KEY, next
      );
      return Response.json({ count: next });
    }

    if (action === "count" || request.method === "GET") {
      return Response.json({ count: this.count() });
    }

    return new Response("Not found", { status: 404 });
  }

  private count(): number {
    const row = this.sql
      .exec("SELECT n FROM counters WHERE name = ?", SITE_KEY)
      .toArray()[0];
    return Number(row?.n ?? 0);
  }
}
