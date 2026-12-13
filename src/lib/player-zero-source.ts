import { resolveEmbedChannel } from "./embed-vault";
import type { Channel } from "./types";

/**
 * Source of "Reproductor 0": the sports channels published by the encrypted
 * channel vault (`embed-vault.ts`). Every channel resolves to an MPEG-DASH
 * manifest with a ClearKey, played through goltv's own Shaka player —
 * nothing here is an iframe.
 *
 * The visible lineup comes from `PLAYER_ZERO_CHANNELS` (comma-separated embed
 * slugs or channel-name fragments, case-insensitive); unset it falls back to
 * the sports set the vault currently publishes.
 */

const DEFAULT_SLUGS = [
  "espn",
  "espn-2",
  "espn-3",
  "espn-4",
  "espn-premium",
  "tnt-sports",
  "dsport",
  "dsport-2",
  "fox-sports",
  "fox-sports-2",
  "fox-sports-3",
  "tyc-sports",
];

function wantedEntries(): string[] {
  const raw = process.env.PLAYER_ZERO_CHANNELS?.trim();
  const list = raw
    ? raw.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_SLUGS;
  return [...new Set(list)];
}

function extractToken(value: string | undefined): string {
  if (!value) return "";
  let token = value.trim();
  const idx = token.indexOf("token=");
  if (idx >= 0) token = token.slice(idx + 6).split("&")[0];
  try {
    token = decodeURIComponent(token);
  } catch {
    // keep the raw value
  }
  return token.trim();
}

/**
 * `kid:key` hex pair of the channel's ClearKey, when it publishes one.
 * Shaka's `drm.clearKeys` wants base64url values, so the hex is converted
 * here — a hex KID reaches the CDM as invalid base64url and key requests
 * fail with error 6006.
 */
function parseClearKey(raw: string | undefined): { kid: string; key: string } | null {
  if (!raw) return null;
  const [kidHex, keyHex] = raw.split(":");
  if (!kidHex || !keyHex) return null;
  const kid = Buffer.from(kidHex.replace(/-/g, ""), "hex");
  const key = Buffer.from(keyHex, "hex");
  if (kid.length !== 16 || key.length !== 16) return null;
  return { kid: kid.toString("base64url"), key: key.toString("base64url") };
}

/** Resolves every wanted embed slug to a playable DASH Channel. */
export async function findPlayerZeroChannels(): Promise<Channel[]> {
  const wanted = wantedEntries();

  const resolved = await Promise.all(
    wanted.map(async (entry): Promise<Channel | null> => {
      // Entries may be slugs (`espn-premium`) or name fragments (`espn premium`).
      const slug = entry.includes(" ") ? entry.replace(/\s+/g, "-") : entry;
      const embed = await resolveEmbedChannel(slug).catch(() => null);
      if (!embed?.canal?.path) return null;

      const canal = embed.canal;
      const token = extractToken(canal.token) || extractToken(embed.token);
      const path = canal.path.startsWith("/") ? canal.path : `/${canal.path}`;
      // The CDN answers `Access-Control-Allow-Origin: *` and blocks
      // datacenter IPs, so the browser fetches the manifest and segments
      // directly — relaying through the app server would 403 upstream.
      const finalUrl =
        `${embed.baseUrl.replace(/\/+$/, "")}${path}` +
        `?token=${encodeURIComponent(token)}&dvr_window_length=60`;

      return {
        id: canal.id ?? slug,
        name: canal.name || slug,
        url: finalUrl,
        kind: "dash",
        clearKey: parseClearKey(canal.clearkey),
      };
    })
  );

  return resolved.filter((channel): channel is Channel => channel !== null);
}
