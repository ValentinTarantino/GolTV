import { resolveGeneradorChannel } from "./generador-vault";
import { isAllowedStreamUrl, toHlsProxyUrl } from "./hls-proxy";
import type { Channel } from "./types";

/**
 * Source of "Reproductor 0": the sports channels published by the
 * `Generador-de-Links-PRO` vault (`generador-vault.ts`) — the same encrypted
 * player documents the sports blogs embed today. Each channel resolves to a
 * live HLS manifest with a ClearKey set, played through goltv's own Shaka
 * player — nothing here is an iframe.
 *
 * The visible lineup comes from `PLAYER_ZERO_CHANNELS` (comma-separated
 * entries matched case-insensitively against the map below); unset it falls
 * back to the sports set the vault currently publishes.
 */

/** App-side slug → vault channel id (the `v/<ID>.bin` filename). */
const SLUG_MAP: Record<string, string> = {
  "espn-premium": "ESPN-PREMIUM",
  "tnt-sports": "TNT-SPORTS",
  "tyc-sports": "TYC-SPORTS",
  espn: "ESPN",
  "espn-2": "ESPN-2",
  "espn-3": "ESPN-3",
  "espn-4": "ESPN-4",
  dsport: "DSPORTS",
  "dsport-2": "DSPORTS-2",
  "fox-sports": "FOX-Sports",
  "fox-sports-2": "FOX-Sports-2",
  "fox-sports-3": "FOX-Sports-3",
};

const DEFAULT_SLUGS = [
  "espn-premium",
  "tnt-sports",
  "tyc-sports",
  "espn",
  "espn-2",
  "espn-3",
  "espn-4",
  "dsport",
  "dsport-2",
  "fox-sports",
  "fox-sports-2",
  "fox-sports-3",
];

/** Extra vault channels the env override may name directly. */
const KNOWN_VAULT_SLUGS = [
  "ESPN-PREMIUM", "ESPN", "ESPN-2", "ESPN-3", "ESPN-4", "ESPN-5", "ESPN-6", "ESPN-7",
  "TNT-SPORTS", "TNT", "TYC-SPORTS", "TyC-Sports-2", "TyC-Sports-Internacional",
  "DSPORTS", "DSPORTS-2", "FOX-Sports", "FOX-Sports-2", "FOX-Sports-3",
  "A24", "Cronica-TV", "Space", "Star-Channel", "PX-Sports",
  "Flow-Sports", "Flow-Sports-2", "Flow-Sports-3", "SHOWSPORT-HD",
  "Claro-Sports", "Eurosport-1", "America-Sports", "Adrenalina-Sports-Network",
];

const VAULT_SLUG_LOOKUP = new Map(KNOWN_VAULT_SLUGS.map((slug) => [slug.toLowerCase(), slug]));

function wantedEntries(): string[] {
  const raw = process.env.PLAYER_ZERO_CHANNELS?.trim();
  const list = raw
    ? raw.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_SLUGS;
  return [...new Set(list)];
}

/** Maps a user-facing entry to a vault slug, or null when unknown. */
function vaultSlugFor(entry: string): string | null {
  const mapped = SLUG_MAP[entry];
  if (mapped) return mapped;
  return VAULT_SLUG_LOOKUP.get(entry) ?? null;
}

/** Vault slugs whose selector label differs from the auto-generated name. */
const NAME_OVERRIDES: Record<string, string> = {
  "TNT-SPORTS": "TNT SPORTS PREMIUM",
};

/** `ESPN-PREMIUM` → `ESPN Premium` for the channel selector. */
function displayName(slug: string): string {
  const override = NAME_OVERRIDES[slug];
  if (override) return override;
  return slug
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bTv\b/g, "TV")
    .replace(/\bHd\b/g, "HD");
}

/**
 * Shaka's `drm.clearKeys` wants `{[kid]: key}`; the vault ships hex pairs, so
 * they are converted to base64url — a hex KID reaches the CDM as invalid
 * base64url and key requests fail with error 6006.
 */
function clearKeysBase64Url(pairs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [kidHex, keyHex] of Object.entries(pairs)) {
    const kid = Buffer.from(kidHex, "hex");
    const key = Buffer.from(keyHex, "hex");
    if (kid.length === 16 && key.length === 16) {
      out[kid.toString("base64url")] = key.toString("base64url");
    }
  }
  return out;
}

/** Resolves every wanted entry to a playable Channel. */
export async function findPlayerZeroChannels(): Promise<Channel[]> {
  const wanted = wantedEntries();

  const resolved = await Promise.all(
    wanted.map(async (entry): Promise<Channel | null> => {
      const slug = vaultSlugFor(entry);
      if (!slug) return null;
      const channel = await resolveGeneradorChannel(slug).catch(() => null);
      if (!channel) return null;

      // Vault payloads that are iframe wrappers play framed: their embed
      // chain only resolves inside a real browser.
      if (channel.iframeUrl) {
        return {
          id: slug.toLowerCase(),
          name: displayName(slug),
          url: channel.iframeUrl,
          kind: "iframe",
          clearKey: null,
          clearKeys: null,
        };
      }
      if (!channel.manifestUri) return null;

      const clearKeys = clearKeysBase64Url(channel.clearKeys);
      const firstKid = Object.keys(clearKeys)[0];

      // Manifests on relay-allowlisted hosts must play through the site
      // relay; CORS-open ones (megacable) stay direct. The relay only
      // understands HLS, so a DASH manifest always stays direct — the
      // Automatizador embeds serve those with `access-control-allow-origin: *`.
      let streamUrl = channel.manifestUri;
      try {
        const parsed = new URL(streamUrl);
        if (isAllowedStreamUrl(parsed) && parsed.pathname.toLowerCase().endsWith(".m3u8")) {
          streamUrl = toHlsProxyUrl(streamUrl);
        }
      } catch {
        // unparseable URL — leave as-is, the player will surface the error
      }

      return {
        id: slug.toLowerCase(),
        name: displayName(slug),
        url: streamUrl,
        // `dash` is the kind that routes to the Shaka player; Shaka sniffs
        // the manifest itself, so HLS plays through the same component.
        kind: "dash",
        clearKey: firstKid ? { kid: firstKid, key: clearKeys[firstKid] } : null,
        clearKeys: Object.keys(clearKeys).length ? clearKeys : null,
      };
    })
  );

  return resolved.filter((channel): channel is Channel => channel !== null);
}
