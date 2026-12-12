import { z } from "zod";
import { heartbeatViewer, getViewerCount, removeViewer, touchViewer, SITE_PRESENCE_ID } from "@/lib/viewers";
import { fetchWorkerSiteViewers } from "@/lib/chat-worker";
import { extractViewerMeta } from "@/lib/viewer-meta";

export const dynamic = "force-dynamic";

/**
 * Site-wide presence: every visitor heartbeats here regardless of which
 * page they are on, so the admin panel can count how many people are on
 * the site at once (watching a match or not).
 */
const PRESENCE_ID = SITE_PRESENCE_ID;

const postSchema = z.object({
  viewerId: z.string().min(1).max(128),
  action: z.enum(["join", "leave", "beat"]).optional(),
});

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }

  const validation = postSchema.safeParse(body);
  if (!validation.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const { viewerId, action } = validation.data;
  // "beat" is the dedicated keep-alive ping: it refreshes lastSeen through
  // the throttled touchViewer (no countDocuments) so presence does not
  // depend on chat/playlist polls reaching the origin.
  if (action === "beat") {
    void touchViewer(PRESENCE_ID, viewerId, undefined, extractViewerMeta(request)).catch(() => {});
    return Response.json({ ok: true });
  }
  const count =
    action === "leave"
      ? await removeViewer(PRESENCE_ID, viewerId)
      : await heartbeatViewer(PRESENCE_ID, viewerId, extractViewerMeta(request));

  return Response.json({ count });
}

/** Current number of people on the site (active in the last ~45s). */
export async function GET(): Promise<Response> {
  try {
    const count = await Promise.race([
      Promise.all([getViewerCount(PRESENCE_ID), fetchWorkerSiteViewers()]).then(
        ([memory, site]) => Math.max(memory, site ?? 0)
      ),
      new Promise<number>((resolve) => setTimeout(() => resolve(0), 5000)),
    ]);
    return Response.json(
      { count },
      {
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=30",
        },
      }
    );
  } catch {
    return Response.json(
      { count: 0 },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=30, s-maxage=30",
        },
      }
    );
  }
}
