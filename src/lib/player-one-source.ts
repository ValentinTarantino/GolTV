import type { Channel } from "./types";

/**
 * Source of "Reproductor 0.5" (player mode "1"): 24/7 sports channels from
 * an external embed provider. These are live TV signals, not per-match
 * streams, so — like Reproductor 0 — they resolve without a fixture lookup.
 *
 * The provider guards its HLS manifests behind bot protection + signed
 * tickets bound to the viewer's IP, so the raw stream cannot be proxied
 * through our own player. The channel therefore plays through the provider's
 * embed page in an iframe; that page is designed for embedding and loads its
 * own player on the provider origin, so protection/CORS keep working natively.
 *
 * The provider exposes several embed folders per channel (stream, watch, hub,
 * cast, plus, casting, player). The alternates are emitted as child channels
 * (`parentId`) so the selector collapses them behind a "more options" toggle
 * instead of flooding the list with near-duplicate buttons.
 *
 * Configuration (env):
 *   PLAYER_ONE_BASE_URL      — provider base URL
 *   PLAYER_ONE_CHANNELS      — comma-separated channel ids to enable
 *   PLAYER_ONE_DEFAULT_IDS   — ids used when PLAYER_ONE_CHANNELS is unset
 */

function baseUrl(): string {
  return (process.env.PLAYER_ONE_BASE_URL ?? "").replace(/\/+$/, "");
}

/** Embed folders the provider publishes per channel, in preference order. */
const EMBED_FOLDERS = ["stream", "watch", "hub", "cast", "plus", "casting", "player"] as const;
type EmbedFolder = (typeof EMBED_FOLDERS)[number];

/** Short label shown for each alternate folder under its parent channel. */
const FOLDER_LABEL: Record<Exclude<EmbedFolder, "stream">, string> = {
  watch: "Watch",
  hub: "Hub",
  cast: "Cast",
  plus: "Plus",
  casting: "Casting",
  player: "Player",
};

/** Provider channel id → selector label. */
const CHANNELS: Record<string, string> = {
  "149": "ESPN AR",
  "150": "ESPN2 AR",
  "798": "ESPN3 AR",
  "388": "TNT Sports AR",
  "746": "TyC Sports AR",
  "375": "ESPN Deportes",
  "288": "ESPNews",
  "81": "ESPN Brasil",
  "82": "ESPN2 Brasil",
  "44": "ESPN USA",
  "45": "ESPN2 USA",
  "316": "ESPNU USA",
  "787": "Fox Sports AR",
  "788": "Fox Sports 2 AR",
  "789": "Fox Sports 3 AR",
  "619": "DSports 1 AR",
  "620": "DSports 2 AR",
  "621": "DSports+ AR",
  "830": "Fox Sports Premium MX",
  "61": "beIN MENA 1",
  "90": "beIN MENA 2",
  "91": "beIN 1 Arabic",
  "425": "beIN USA",
  "372": "beIN en Español",
  "404": "NBA TV USA",
  "31": "TNT Sports 1 UK",
  "32": "TNT Sports 2 UK",
  "230": "DAZN 1 UK",
  "445": "DAZN 1 Spain",
  "537": "DAZN F1 ES",
  "538": "DAZN LaLiga",
};

const DEFAULT_IDS = (process.env.PLAYER_ONE_DEFAULT_IDS ?? "149,150,798,388,746,787,788,789,619,620,621")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);

/** Channels that expose every embed folder as alternates. The rest only get
 *  the confirmed `stream` embed so the selector stays compact. */
const FULL_VARIANT_IDS = new Set(DEFAULT_IDS);

function wantedIds(): string[] {
  const raw = process.env.PLAYER_ONE_CHANNELS?.trim();
  const list = raw
    ? raw.split(",").map((entry) => entry.trim()).filter(Boolean)
    : DEFAULT_IDS;
  return [...new Set(list)];
}

/** Resolves every wanted entry to playable iframe Channels. */
export async function findPlayerOneChannels(): Promise<Channel[]> {
  const base = baseUrl();
  if (!base) return [];
  const channels: Channel[] = [];
  for (const id of wantedIds()) {
    const name = CHANNELS[id];
    if (!name) continue;
    const parentId = `p1-${id}`;
    // Direct provider embed URL — dembed.st rejects embeds that don't come
    // from the provider's own domain, so we can't bypass the landing page.
    const embedSrc = `${base}/stream/stream-${id}.php`;
    channels.push({
      id: parentId,
      name,
      url: `/api/embed?src=${encodeURIComponent(embedSrc)}`,
      kind: "iframe",
      provider: "player-one",
    });
    if (FULL_VARIANT_IDS.has(id)) {
      for (const folder of EMBED_FOLDERS) {
        if (folder === "stream") continue;
        const variantSrc = `${base}/${folder}/stream-${id}.php`;
        channels.push({
          id: `${parentId}-${folder}`,
          name: FOLDER_LABEL[folder],
          url: `/api/embed?src=${encodeURIComponent(variantSrc)}`,
          kind: "iframe",
          parentId,
          provider: "player-one",
        });
      }
    }
  }
  return channels;
}
