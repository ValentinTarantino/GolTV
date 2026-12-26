import { z } from "zod";
import { getChatMessages, addChatMessage, isIPBanned, getDeletedChatMessageIds } from "@/lib/chat";
import { isMongoConfigured } from "@/lib/mongo";
import { validateQuery, validateBody, createErrorResponse, chatPostSchema, chatMatchIdSchema } from "@/lib/validators";
import { isValidAdminSession } from "@/lib/admin-session";
import { touchRequestPresence, viewerIdFromRequest } from "@/lib/presence";
import { touchViewer, SITE_PRESENCE_ID } from "@/lib/viewers";
import { extractViewerMeta } from "@/lib/viewer-meta";
import { BANNED_HEADER } from "@/lib/viewer-id";
import { deleteSharedPlaylist, getSharedPlaylist, setSharedPlaylist } from "@/lib/playlist-cache";
import { consumeChatSendQuota } from "@/lib/chat";
import { ingestChatMessage, isChatWorkerConfigured } from "@/lib/chat-worker";

function getClientIP(request: Request): string {
  // Try common headers for client IP
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const realIP = request.headers.get("x-real-ip");
  if (realIP) return realIP;
  const cfIP = request.headers.get("cf-connecting-ip");
  if (cfIP) return cfIP;
  return "unknown";
}

export const dynamic = "force-dynamic";

// Latest-messages payloads are identical for every viewer of a match, so a
// short edge cache is safe: browsers revalidate, Cloudflare answers repeats.
const CHAT_EDGE_HEADERS = {
  "Cache-Control": "public, max-age=0, s-maxage=3",
};

const chatGetSchema = z.object({
  matchId: chatMatchIdSchema,
  offset: z.string().regex(/^\d+$/).optional(),
});

export async function GET(request: Request) {
  const clientIP = getClientIP(request);
  const [banned, validation] = await Promise.all([
    isIPBanned(clientIP),
    validateQuery(request, chatGetSchema),
  ]);
  if (banned) {
    return Response.json(
      { error: "Access denied" },
      { status: 403, headers: { [BANNED_HEADER]: "1" } }
    );
  }
  if ("error" in validation) return validation.error;

  const { matchId, offset } = validation.data;
  touchRequestPresence(request, matchId);
  const offsetNum = offset ? parseInt(offset, 10) : 0;
  try {
    const safeOffset = isNaN(offsetNum) ? 0 : offsetNum;
    // Every viewer of the same match polls the same latest messages on a
    // shared cadence — share one read per 2s window across all of them.
    // History fetches (offset > 0) stay uncached: they are rare and per-user.
    const cacheKey = `chat:${matchId}:${safeOffset}`;
    if (safeOffset === 0) {
      const cached = getSharedPlaylist(cacheKey);
      if (cached !== null) {
        return Response.json(JSON.parse(cached), { headers: CHAT_EDGE_HEADERS });
      }
    }
    const messages = await getChatMessages(matchId, safeOffset);
    // Only a client that already holds history needs the tombstones.
    const deleted = safeOffset > 0 ? await getDeletedChatMessageIds(matchId) : [];
    const payload = { messages, persistent: isMongoConfigured(), deleted };
    if (safeOffset === 0) setSharedPlaylist(cacheKey, JSON.stringify(payload));
    return Response.json(payload, { headers: CHAT_EDGE_HEADERS });
  } catch {
    return createErrorResponse("Chat unavailable", 503);
  }
}

export async function POST(request: Request) {
  const clientIP = getClientIP(request);
  const [banned, validation] = await Promise.all([
    isIPBanned(clientIP),
    validateBody(request, chatPostSchema),
  ]);
  if (banned) {
    return Response.json(
      { error: "Access denied" },
      { status: 403, headers: { [BANNED_HEADER]: "1" } }
    );
  }
  if ("error" in validation) return validation.error;

  const { matchId, nick, text, nickColor, textColor, replyTo } = validation.data;

  // Check if the requester is admin via the signed session cookie. The old
  // literal `authenticated` check let anybody forge the admin badge.
  const cookieHeader = request.headers.get("cookie") ?? "";
  const sessionValue = cookieHeader
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("goltv_admin_session="))
    ?.split("=")
    .slice(1)
    .join("=");
  const isAdmin = isValidAdminSession(sessionValue);

  // Worker path: reads live on the Durable Object rooms, so posts are
  // forwarded there after the same ban/admin/rate-limit checks. The local
  // addChatMessage path below stays as the fallback for dev/test envs.
  if (isChatWorkerConfigured()) {
    if (!await consumeChatSendQuota(nick.trim())) {
      return createErrorResponse("Rate limited", 429);
    }
    const forwarded = await ingestChatMessage(matchId, {
      nick: nick.trim(),
      text,
      nickColor,
      textColor,
      isAdmin,
      ip: clientIP,
      replyTo: replyTo ? { id: replyTo.id } : undefined,
    });
    if (!forwarded.ok) {
      const status = forwarded.status === 429 ? 429 : forwarded.status === 503 ? 503 : 400;
      return createErrorResponse(forwarded.error ?? "Invalid message", status);
    }

    const viewerId = viewerIdFromRequest(request);
    if (viewerId) {
      const meta = extractViewerMeta(request);
      void touchViewer(matchId, viewerId, nick.trim(), meta);
      void touchViewer(SITE_PRESENCE_ID, viewerId, nick.trim(), meta);
    }

    deleteSharedPlaylist(`chat:${matchId}:0`);
    return Response.json({ ok: true, persistent: true, message: forwarded.message });
  }

  const result = await addChatMessage(matchId, nick, text, { nickColor, textColor, replyTo, isAdmin, ip: clientIP });

  if (!result.ok) {
    const status = result.error === "Rate limited" ? 429 : 400;
    return createErrorResponse(result.error!, status);
  }

  // Speaking reveals who the viewer is: attach the nick to their presence
  // doc so the admin panel can list names instead of bare viewer ids.
  const viewerId = viewerIdFromRequest(request);
  if (viewerId) {
    const meta = extractViewerMeta(request);
    void touchViewer(matchId, viewerId, nick, meta);
    void touchViewer(SITE_PRESENCE_ID, viewerId, nick, meta);
  }

  // Drop the cached latest-messages payload so the new post shows up on the
  // next poll instead of waiting out the TTL.
  deleteSharedPlaylist(`chat:${matchId}:0`);

  return Response.json({ ok: true, persistent: result.persistent, message: result.message });
}
