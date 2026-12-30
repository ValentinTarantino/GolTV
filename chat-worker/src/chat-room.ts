/**
 * ChatRoom — one Durable Object per chat room (matchId or section slug).
 *
 * SQLite-backed history + tombstones, WebSocket fan-out through the
 * hibernation API: sockets stay connected while the object sleeps, so an
 * idle room costs ~nothing and a hot room scales to thousands of viewers
 * without touching the Next.js pod.
 *
 * Plain class on purpose: the Workers runtime calls fetch/webSocket* by
 * name, so no workers-types dependency is needed for esbuild deploys.
 */

const MAX_STORED_MESSAGES = 500;
const MAX_TOMBSTONES = 200;
const MAX_NICK_LEN = 20;
const MAX_TEXT_LEN = 500;
const MAX_ID_LEN = 100;

// --- Minimal structural types (DOM lib has no Durable Object / WS pair) ---

interface SqlCursor {
  toArray(): Record<string, unknown>[];
}

interface SqlStorage {
  exec(query: string, ...params: (string | number | null)[]): SqlCursor;
}

interface DurableObjectStateLike {
  storage: { sql: SqlStorage };
  acceptWebSocket(ws: WebSocket): void;
  getWebSockets(): WebSocket[];
}

interface DurableObjectNamespaceLike {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> };
}

interface ChatRoomEnv {
  SITE_PRESENCE?: DurableObjectNamespaceLike;
}

interface ChatMessageRow {
  id: string;
  nick: string;
  text: string;
  ts: number;
  nickColor: string | null;
  textColor: string | null;
  isAdmin: number | null;
  ip: string | null;
  replyTo: string | null;
}

interface ChatMessage {
  id: string;
  matchId: string;
  nick: string;
  text: string;
  ts: number;
  ip?: string;
  nickColor?: string;
  textColor?: string;
  isAdmin?: boolean;
  replyTo?: { id: string; nick: string; text: string };
}

const NICK_RE = /^[a-zA-Z0-9 _-]{1,20}$/;
const PALETTE_RE = /^#[0-9a-fA-F]{6}$/;

// Chat is text-only: reject URLs (with or without protocol) and bare
// domains. IPv4 literals like "1.1.1.1" are allowed — they are not
// clickable links without a protocol and are common in sports chat.
// Keep in sync with LINK_RE in src/lib/chat.ts — the DO re-validates
// because ingest traffic crosses a trust boundary.
const LINK_RE = /(?:https?:\/\/|www\.|\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{1,5})?(?:[/?#]\S*)?)/i;

// Keep in sync with CHAT_COLOR_OPTIONS in src/lib/chat-colors.ts — the DO
// re-validates because the ingest endpoint is secret-guarded but the data
// still crosses a trust boundary.
const PALETTE_COLORS = new Set([
  "#ffffff", "#ccff00", "#ffff00", "#e5ff66", "#ffd700", "#ffbf00",
  "#ff8800", "#ffb86b", "#ff7f50", "#ff9b93", "#ff5555", "#ff5c8a",
  "#ff00ff", "#ff66cc", "#ffb3e6", "#c4b5fd", "#a78bfa", "#c084fc",
  "#6699ff", "#38bdf8", "#00ffff", "#2dd4bf", "#86efac", "#00ff00",
]);

function sanitizeText(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
}

function validColor(value: unknown): string | undefined {
  if (typeof value !== "string" || !PALETTE_RE.test(value)) return undefined;
  const lower = value.toLowerCase();
  return PALETTE_COLORS.has(lower) ? lower : undefined;
}

function rowToMessage(row: ChatMessageRow, matchId: string): ChatMessage {
  let replyTo: ChatMessage["replyTo"];
  if (row.replyTo) {
    try {
      const parsed = JSON.parse(row.replyTo) as ChatMessage["replyTo"];
      if (parsed?.id && parsed.nick && parsed.text) replyTo = parsed;
    } catch { /* malformed quote JSON — drop it */ }
  }
  return {
    id: row.id,
    matchId,
    nick: row.nick,
    text: row.text,
    ts: row.ts,
    ...(row.ip ? { ip: row.ip } : {}),
    ...(row.nickColor && PALETTE_RE.test(row.nickColor) ? { nickColor: row.nickColor } : {}),
    ...(row.textColor && PALETTE_RE.test(row.textColor) ? { textColor: row.textColor } : {}),
    ...(row.isAdmin ? { isAdmin: true } : {}),
    ...(replyTo ? { replyTo } : {}),
  };
}

export class ChatRoom {
  private readonly ctx: DurableObjectStateLike;
  private readonly env: ChatRoomEnv;
  private readonly sql: SqlStorage;

  // The runtime calls new ChatRoom(ctx, env) — the room name is NOT an
  // argument, so the worker embeds matchId in the internal request path
  // ("/<matchId>/<action>") and fetch() parses it per request.
  constructor(ctx: DurableObjectStateLike, env?: ChatRoomEnv) {
    this.ctx = ctx;
    this.env = env ?? {};
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      nick TEXT NOT NULL,
      text TEXT NOT NULL,
      ts INTEGER NOT NULL,
      nickColor TEXT,
      textColor TEXT,
      isAdmin INTEGER,
      ip TEXT,
      replyTo TEXT
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tombstones (
      id TEXT PRIMARY KEY,
      ts INTEGER NOT NULL
    )`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(ts)");
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    // Internal path shape: /<matchId>/<action>
    const segments = url.pathname.split("/").filter(Boolean);
    const matchId = segments[0] ?? "";
    const path = `/${segments[1] ?? ""}`;

    // --- WebSocket fan-out (hibernation API) ---
    if (path === "/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 400 });
      }
      const WSPair = (globalThis as unknown as {
        WebSocketPair: new () => { 0: WebSocket; 1: WebSocket };
      }).WebSocketPair;
      const pair = new WSPair();
      // ?v=<viewerId> lets /viewers count unique people, not tabs. Sockets
      // without it (old clients, probes) count as one anonymous viewer each.
      const viewerId = url.searchParams.get("v") ?? "";
      this.ctx.acceptWebSocket(pair[1]);
      if (/^[A-Za-z0-9_-]{8,64}$/.test(viewerId)) {
        try {
          (pair[1] as unknown as { serializeAttachment(d: unknown): void })
            .serializeAttachment({ v: viewerId });
        } catch { /* hibernation API unavailable — socket still works */ }
      }
      await this.siteDelta(1);
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
    }

    // --- Live viewer count (unique viewerIds across open sockets) ---
    if (path === "/viewers" && request.method === "GET") {
      const seen = new Set<string>();
      let anonymous = 0;
      for (const ws of this.ctx.getWebSockets()) {
        let viewerId: string | null = null;
        try {
          const att = (ws as unknown as {
            deserializeAttachment?(): unknown;
          }).deserializeAttachment?.();
          const v = (att as { v?: unknown } | null)?.v;
          if (typeof v === "string" && v) viewerId = v;
        } catch { /* no attachment — count as anonymous */ }
        if (viewerId) seen.add(viewerId);
        else anonymous++;
      }
      return Response.json({ count: seen.size + anonymous });
    }

    // --- History read ---
    if (path === "/messages" && request.method === "GET") {
      const offset = parseInt(url.searchParams.get("offset") ?? "0", 10);
      const safeOffset = Number.isFinite(offset) && offset > 0 ? offset : 0;
      const rows = safeOffset > 0
        ? this.sql.exec(
            "SELECT id, nick, text, ts, nickColor, textColor, isAdmin, ip, replyTo FROM messages WHERE ts >= ? ORDER BY ts ASC LIMIT 500",
            safeOffset
          ).toArray()
        : this.sql.exec(
            "SELECT id, nick, text, ts, nickColor, textColor, isAdmin, ip, replyTo FROM messages ORDER BY ts DESC LIMIT 200"
          ).toArray().reverse();
      const messages = rows.map((r) => rowToMessage(r as unknown as ChatMessageRow, matchId));
      const deleted = this.sql
        .exec("SELECT id FROM tombstones ORDER BY ts DESC LIMIT ?", MAX_TOMBSTONES)
        .toArray()
        .map((r) => String(r.id));
      return Response.json({ messages, persistent: true, deleted });
    }

    // --- Ingest (called by the Next.js POST after validation) ---
    if (path === "/ingest" && request.method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return Response.json({ error: "Invalid JSON" }, { status: 400 });
      }

      const nick = typeof body.nick === "string" ? body.nick.trim() : "";
      const text = typeof body.text === "string" ? sanitizeText(body.text) : "";
      if (!NICK_RE.test(nick)) return Response.json({ error: "Invalid nick" }, { status: 400 });
      if (!text || text.length > MAX_TEXT_LEN) {
        return Response.json({ error: "Invalid message" }, { status: 400 });
      }
      if (LINK_RE.test(text)) {
        return Response.json({ error: "No links allowed" }, { status: 400 });
      }

      // The quote is resolved from stored rows — the client only sends an id.
      let replyTo: ChatMessage["replyTo"];
      const replyId = typeof body.replyTo === "object" && body.replyTo !== null
        ? (body.replyTo as Record<string, unknown>).id
        : undefined;
      if (typeof replyId === "string" && replyId.length <= MAX_ID_LEN) {
        const quoted = this.sql
          .exec("SELECT nick, text FROM messages WHERE id = ?", replyId)
          .toArray()[0];
        if (quoted) {
          replyTo = {
            id: replyId,
            nick: String(quoted.nick).slice(0, MAX_NICK_LEN),
            text: String(quoted.text).slice(0, 140),
          };
        }
      }

      const msg: ChatMessage = {
        id: `${matchId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        matchId: matchId,
        nick,
        text,
        ts: Date.now(),
        ...(typeof body.ip === "string" && body.ip.length <= 64 ? { ip: body.ip } : {}),
        ...(validColor(body.nickColor) ? { nickColor: validColor(body.nickColor) } : {}),
        ...(validColor(body.textColor) ? { textColor: validColor(body.textColor) } : {}),
        ...(body.isAdmin === true ? { isAdmin: true } : {}),
        ...(replyTo ? { replyTo } : {}),
      };

      this.sql.exec(
        "INSERT INTO messages (id, nick, text, ts, nickColor, textColor, isAdmin, ip, replyTo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        msg.id, msg.nick, msg.text, msg.ts,
        msg.nickColor ?? null, msg.textColor ?? null,
        msg.isAdmin ? 1 : 0, msg.ip ?? null,
        msg.replyTo ? JSON.stringify(msg.replyTo) : null
      );
      this.sql.exec(
        `DELETE FROM messages WHERE id NOT IN (
           SELECT id FROM messages ORDER BY ts DESC, rowid DESC LIMIT ${MAX_STORED_MESSAGES}
         )`
      );

      this.broadcast({ type: "message", message: msg });
      return Response.json({ ok: true, message: msg });
    }

    // --- Admin delete (called by the Next.js admin route) ---
    if (path === "/delete" && request.method === "POST") {
      let body: { messageId?: unknown };
      try {
        body = (await request.json()) as { messageId?: unknown };
      } catch {
        return Response.json({ error: "Invalid JSON" }, { status: 400 });
      }
      const messageId = typeof body.messageId === "string" ? body.messageId : "";
      if (!messageId || messageId.length > MAX_ID_LEN) {
        return Response.json({ error: "Invalid message id" }, { status: 400 });
      }
      this.sql.exec("DELETE FROM messages WHERE id = ?", messageId);
      const changes = this.sql.exec("SELECT changes() AS n").toArray()[0];
      const deleted = Number(changes?.n ?? 0) > 0;
      if (deleted) {
        this.sql.exec(
          "INSERT OR REPLACE INTO tombstones (id, ts) VALUES (?, ?)",
          messageId, Date.now()
        );
        this.sql.exec(
          `DELETE FROM tombstones WHERE id NOT IN (
             SELECT id FROM tombstones ORDER BY ts DESC LIMIT ${MAX_TOMBSTONES}
           )`
        );
        this.broadcast({ type: "deleted", id: messageId });
      }
      return Response.json({ deleted });
    }

    return new Response("Not found", { status: 404 });
  }

  // --- WebSocket hibernation handlers ---
  // Clients never send chat data — messages go through the POST route so
  // admin sessions, bans and rate limits are enforced by Next.js. The
  // runtime passes (ws, ...args) but nothing here needs them.

  webSocketMessage(): void {}

  async webSocketClose(): Promise<void> {
    await this.siteDelta(-1);
  }

  webSocketError(): void {}

  /** Bumps the shared site-wide counter; failures never break the room. */
  private async siteDelta(delta: 1 | -1): Promise<void> {
    const ns = this.env.SITE_PRESENCE;
    if (!ns) return;
    try {
      const stub = ns.get(ns.idFromName("site"));
      const res = await stub.fetch(new Request(`https://site-presence.internal/${delta > 0 ? "inc" : "dec"}`));
      if (!res.ok) console.warn(`[chat-room] siteDelta ${delta} -> ${res.status}`);
    } catch (error) {
      console.warn("[chat-room] siteDelta failed:", error);
    }
  }

  private broadcast(frame: unknown): void {
    const data = JSON.stringify(frame);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        // Socket already closed — the runtime reaps it.
      }
    }
  }
}
