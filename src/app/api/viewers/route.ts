import { z } from "zod";
import { heartbeatViewer, getViewerCount, removeViewer, touchViewer } from "@/lib/viewers";
import { fetchWorkerRoomViewers } from "@/lib/chat-worker";
import {
  validateQuery,
  validateBody,
  viewerHeartbeatSchema,
} from "@/lib/validators";
import { extractViewerMeta } from "@/lib/viewer-meta";

export const dynamic = "force-dynamic";

const viewersGetSchema = z.object({
  matchId: z.string().regex(/^\d+$/, "Invalid match ID"),
});

export async function GET(request: Request) {
  const validation = await validateQuery(request, viewersGetSchema);
  if ("error" in validation) return validation.error;

  // The Durable Object count covers chat-WebSocket viewers exactly (immune
  // to pod restarts/autoscaling); the memory count still covers viewers
  // without a socket (iframe players, blocked WebSockets). max() avoids
  // double counting the overlap.
  const [memory, room] = await Promise.all([
    getViewerCount(validation.data.matchId),
    fetchWorkerRoomViewers(validation.data.matchId),
  ]);
  return Response.json({ count: Math.max(memory, room ?? 0) });
}

export async function POST(request: Request) {
  const validation = await validateBody(request, viewerHeartbeatSchema);
  if ("error" in validation) return validation.error;

  const { matchId, viewerId, action } = validation.data;
  // "beat": lightweight keep-alive — throttled touchViewer write, no count.
  if (action === "beat") {
    void touchViewer(matchId, viewerId, undefined, extractViewerMeta(request)).catch(() => {});
    return Response.json({ ok: true });
  }
  const count =
    action === "leave"
      ? await removeViewer(matchId, viewerId)
      : await heartbeatViewer(matchId, viewerId, extractViewerMeta(request));
  return Response.json({ count });
}
