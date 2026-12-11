import { getBannedIPList } from "@/lib/chat";

export const dynamic = "force-dynamic";

/**
 * Ban list feed for the goltv-chat worker. The worker caches it for 15s
 * per isolate and checks it before serving history reads and WebSocket
 * upgrades — same role isIPBanned plays on the legacy /api/chat routes.
 * Guarded by the shared ingest secret: this endpoint is not public.
 */
export async function GET(request: Request) {
  const secret = process.env.CHAT_INGEST_SECRET?.trim();
  if (!secret || request.headers.get("x-chat-secret") !== secret) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return Response.json(
    { banned: await getBannedIPList() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
