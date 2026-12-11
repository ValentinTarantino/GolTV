import { NextRequest, NextResponse } from "next/server";
import { deleteChatMessage } from "@/lib/chat";
import { deleteChatWorkerMessage, isChatWorkerConfigured } from "@/lib/chat-worker";
import { isAdminRequest } from "@/lib/admin-session";
import { deleteSharedPlaylist } from "@/lib/playlist-cache";

/**
 * Deletes one chat message for everybody. The deletion also stores a
 * tombstone so open chats (which poll with an offset and only append) drop
 * the message on their next read instead of waiting for a page reload.
 */
export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: { messageId?: unknown; matchId?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { messageId, matchId } = payload;
  if (typeof messageId !== "string" || typeof matchId !== "string" || !messageId || !matchId) {
    return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
  }

  try {
    // Post-migration messages live in the room's Durable Object, not in the
    // local store — a delete counts if EITHER side actually removed it.
    const localDeleted = await deleteChatMessage(matchId, messageId);
    const workerDeleted = isChatWorkerConfigured()
      ? await deleteChatWorkerMessage(matchId, messageId)
      : false;
    if (!localDeleted && !workerDeleted) {
      return NextResponse.json({ error: "Message not found" }, { status: 404 });
    }
    deleteSharedPlaylist(`chat:${matchId}:0`);
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}
