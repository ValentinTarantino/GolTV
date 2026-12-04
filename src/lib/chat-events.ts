import { EventEmitter } from "node:events";
import { getDb, CHAT_COLLECTION } from "./mongo";
import type { ChatMessage } from "./chat";

/**
 * In-process fan-out for live chat delivery (SSE). Each app instance emits
 * locally on its own POSTs; when MongoDB is configured a single change-stream
 * watcher re-publishes inserts from every other instance, so multi-replica
 * deployments still deliver in real time. Without Mongo (in-memory fallback)
 * delivery is single-instance — the polling client covers the rest.
 */

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

export function subscribeChat(matchId: string, listener: (message: ChatMessage) => void): () => void {
  const event = `chat:${matchId}`;
  emitter.on(event, listener);
  return () => emitter.off(event, listener);
}

export function publishChatMessage(matchId: string, message: ChatMessage): void {
  emitter.emit(`chat:${matchId}`, message);
}

let watchStarted = false;

/**
 * One change stream per process, started lazily on first subscribe. Inserts
 * into the chat collection are republished to local SSE subscribers; the
 * sender's own POST already emitted locally, and clients dedupe by id.
 */
async function ensureChangeStream(): Promise<void> {
  if (watchStarted) return;
  watchStarted = true;
  try {
    const db = await getDb();
    if (!db) return;
    const stream = db.collection(CHAT_COLLECTION).watch(
      [{ $match: { operationType: "insert" } }],
      { fullDocument: "updateLookup" }
    );
    stream.on("change", (change) => {
      if (change.operationType !== "insert") return;
      const doc = (change as unknown as { fullDocument?: ChatMessage }).fullDocument;
      if (doc?.matchId && doc?.id) publishChatMessage(doc.matchId, doc);
    });
    stream.on("error", (error) => {
      console.warn("[chat-events] change stream error:", error);
      watchStarted = false;
    });
    stream.on("close", () => {
      watchStarted = false;
    });
  } catch (error) {
    watchStarted = false;
    console.warn("[chat-events] change stream unavailable:", error);
  }
}

/** Called once per SSE connection; idempotent. */
export function ensureChatRealtime(): void {
  void ensureChangeStream();
}
