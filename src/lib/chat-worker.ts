import type { ChatMessage } from "./chat";

/**
 * Client for the goltv-chat Cloudflare Worker (Durable Object rooms).
 *
 * Reads (history + WebSocket) go straight from the browser to the worker —
 * see NEXT_PUBLIC_CHAT_URL in ChatBox. Writes still enter through
 * /api/chat POST so admin sessions, IP bans and rate limits stay enforced
 * by Next.js; the route then forwards here with a shared secret.
 *
 * When CHAT_INGEST_URL/CHAT_INGEST_SECRET are unset (local dev, tests) the
 * chat falls back to the in-process store in lib/chat.ts.
 */

function ingestUrl(): string | null {
  const url = process.env.CHAT_INGEST_URL?.trim().replace(/\/+$/, "");
  const secret = process.env.CHAT_INGEST_SECRET?.trim();
  return url && secret ? url : null;
}

export function isChatWorkerConfigured(): boolean {
  return ingestUrl() !== null;
}

export interface ChatWorkerIngestResult {
  ok: boolean;
  error?: string;
  status?: number;
  message?: ChatMessage;
}

/** Forwards a validated chat post to the room's Durable Object. */
export async function ingestChatMessage(
  matchId: string,
  payload: {
    nick: string;
    text: string;
    nickColor?: string;
    textColor?: string;
    isAdmin?: boolean;
    ip?: string;
    replyTo?: { id: string };
  }
): Promise<ChatWorkerIngestResult> {
  const base = ingestUrl();
  if (!base) return { ok: false, error: "Chat worker not configured" };
  try {
    const res = await fetch(`${base}/rooms/${encodeURIComponent(matchId)}/ingest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-chat-secret": process.env.CHAT_INGEST_SECRET!.trim(),
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; error?: string; message?: ChatMessage }
      | null;
    if (!res.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? `Chat worker ${res.status}`, status: res.status };
    }
    return { ok: true, message: data.message };
  } catch {
    return { ok: false, error: "Chat worker unreachable", status: 503 };
  }
}

/**
 * Tells the room's Durable Object to drop a message (admin delete).
 * Returns whether the room actually held it — messages posted after the
 * migration live only in the DO, so the local store alone reports
 * "not found" for them.
 */
export async function deleteChatWorkerMessage(
  matchId: string,
  messageId: string
): Promise<boolean> {
  const base = ingestUrl();
  if (!base) return false;
  try {
    const res = await fetch(`${base}/rooms/${encodeURIComponent(matchId)}/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-chat-secret": process.env.CHAT_INGEST_SECRET!.trim(),
      },
      body: JSON.stringify({ messageId }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { deleted?: boolean } | null;
    return data?.deleted === true;
  } catch {
    return false;
  }
}
