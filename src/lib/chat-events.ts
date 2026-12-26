import { EventEmitter } from "node:events";
import type { ChatMessage } from "./chat";

/**
 * In-process fan-out for live chat delivery (SSE). Single-instance deploy:
 * the POST path publishes locally and every SSE subscriber lives in the
 * same process, so no external bus is needed. If the app ever scales to
 * multiple replicas this needs a shared transport (Redis pub/sub, NATS).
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
