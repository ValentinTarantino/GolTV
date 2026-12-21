import { NextRequest, NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-session";
import { inspectPlayerZeroChannels } from "@/lib/player-zero-source";

export const dynamic = "force-dynamic";

/**
 * Reproductor 0 vault health: per channel it reports the URL viewers are
 * served right now vs a fresh vault resolution, whether the token rotated,
 * and a live probe of the manifest (status + CDN deny reason, so geo-blocks
 * like `wrong_country` are not mistaken for dead streams).
 */
export async function GET(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const channels = await inspectPlayerZeroChannels();
    const summary = {
      total: channels.length,
      ok: channels.filter((c) => c.manifestStatus === 200 || c.iframe).length,
      geoBlocked: channels.filter((c) => c.denyReason === "wrong_country").length,
      manifestFailing: channels.filter(
        (c) => c.manifestStatus !== null && c.manifestStatus !== 200 && !c.iframe
      ).length,
      rotated: channels.filter((c) => c.rotated).length,
      freshFailed: channels.filter((c) => c.freshFailed).length,
    };
    return NextResponse.json({ summary, channels, generatedAt: Date.now() });
  } catch {
    return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  }
}
