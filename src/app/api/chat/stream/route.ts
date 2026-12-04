import { isIPBanned } from "@/lib/chat";
import { ensureChatRealtime, subscribeChat } from "@/lib/chat-events";
import { validateQuery, chatMatchIdSchema } from "@/lib/validators";
import { BANNED_HEADER } from "@/lib/viewer-id";
import { z } from "zod";

export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 20_000;

const streamQuerySchema = z.object({ matchId: chatMatchIdSchema });

function getClientIP(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIP = request.headers.get("x-real-ip");
  if (realIP) return realIP;
  const cfIP = request.headers.get("cf-connecting-ip");
  if (cfIP) return cfIP;
  return "unknown";
}

/**
 * Server-Sent Events feed for live chat. One long-lived GET per viewer
 * replaces the 3s poll for new messages: the POST path publishes into
 * `chat-events` (in-process emitter + optional Mongo change stream), and
 * this route forwards them as `message` events. Heartbeat comments keep
 * proxies from idling the connection out; clients still keep their slow
 * poll as a reconciliation fallback.
 */
export async function GET(request: Request) {
  const clientIP = getClientIP(request);
  if (await isIPBanned(clientIP)) {
    return new Response("Access denied", {
      status: 403,
      headers: { [BANNED_HEADER]: "1" },
    });
  }
  const validation = await validateQuery(request, streamQuerySchema);
  if ("error" in validation) return validation.error;
  const { matchId } = validation.data;

  ensureChatRealtime();

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };
      send("ready", { matchId });

      const unsubscribe = subscribeChat(matchId, (message) => send("message", message));
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          // Connection already closed; cleanup runs via abort.
        }
      }, HEARTBEAT_MS);

      request.signal.addEventListener("abort", () => {
        unsubscribe();
        clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
    },
  });

  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
