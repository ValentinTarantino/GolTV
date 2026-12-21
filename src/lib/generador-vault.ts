import { gunzipSync } from "node:zlib";
import { webcrypto } from "node:crypto";
import { getDb } from "./mongo";

/**
 * Client for the "Encrypt-HTML-AES---256" vault that powers
 * `Generador-de-Links-PRO/watch.html` — the player the sports blogs actually
 * embed today (the old `Automatizador-de-Tokens` vault it replaced now
 * serves dead stream tokens).
 *
 * Each channel publishes two public blobs on GitHub Pages:
 *   v/<SLUG>.bin  — V6GP payload: meta + quad-encrypted channel HTML
 *   k/<kt>.bin    — V6KY key blob: AES-GCM wrapped under a key derived from
 *                   SHA-256(ciphertext) through the 8-pass scramble below
 *
 * The content key inside the key blob is wrapped per allowed domain
 * (PBKDF2(host) → AES-GCM). The blog's own domain is in the allowlist, so the
 * server can unwrap it directly — no browser or origin spoofing needed.
 *
 * The decrypted HTML is the channel's self-contained Shaka player document;
 * this module extracts its `manifestUri` and ClearKey table instead of
 * rendering it.
 */

const VAULT_BASE = "https://el20chinitdt.github.io/Encrypt-HTML-AES---256";
const subtle = webcrypto.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

/** Domains tried as PBKDF2 passwords for the per-domain key locks. */
const LOCK_HOSTS = [
  "el20chinitdt.github.io",
  "isdntek.com",
  "canalesenvivodeargentina.blogspot.com",
  "blogspot.com",
  "github.io",
];

function b64uToU8(value: string): Uint8Array {
  return Uint8Array.from(
    atob(String(value).replace(/-/g, "+").replace(/_/g, "/")),
    (c) => c.charCodeAt(0)
  );
}

/**
 * The 8-round Feistel-ish scramble the vault uses as a GPU-hash. The client
 * verifies it against a WebGL shader implementation, but both compute the
 * same function — the CPU port is authoritative.
 */
function gpu8PassHash(input: Uint8Array): Uint8Array {
  const cur = Uint8Array.from(input);
  const nxt = new Uint8Array(32);
  const rot8 = (v: number, k: number) => ((v << k) | (v >>> (8 - k))) & 255;
  for (let r = 0; r < 8; r++) {
    for (let x = 0; x < 8; x++) {
      const nx = (x + 1 + r) & 7;
      const px = (x ^ (1 + (r & 3))) & 7;
      const ao = x * 4;
      const bo = nx * 4;
      const co = px * 4;
      let k0 = (r + x) & 7;
      if (k0 === 0) k0 = 1;
      let k1 = (r * 3 + x + 1) & 7;
      if (k1 === 0) k1 = 3;
      const v0 = (rot8((cur[ao] + cur[bo + 1] + r * 37 + x * 13) & 255, k0) ^ cur[co + 2] ^ 0xa5) & 255;
      const v1 = (rot8((cur[ao + 1] + cur[bo + 2] + v0 + 53) & 255, k1) ^ cur[co + 3] ^ 0x5a) & 255;
      const v2 = rot8((((cur[ao + 2] ^ cur[bo + 3] ^ v1) + cur[co] + r * 19) & 255), k0);
      const v3 = (((cur[ao + 3] + v2 + cur[bo] + cur[co + 1] + 0x9e) & 255) ^ rot8(v0, k1)) & 255;
      nxt[ao] = v0;
      nxt[ao + 1] = v1;
      nxt[ao + 2] = v2;
      nxt[ao + 3] = v3;
    }
    cur.set(nxt);
  }
  return cur;
}

async function fetchBuf(url: string): Promise<Uint8Array> {
  let lastError: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      lastError = new Error(`HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 300 * (i + 1)));
  }
  throw lastError instanceof Error ? lastError : new Error("vault fetch failed");
}

/**
 * Quad-layer payload decrypt: HKDF-SHA512 derives four keys (AES-GCM →
 * AES-CTR → AES-CBC → AES-GCM) that unwrap the ciphertext onion-style.
 */
async function quadDecrypt(
  masterKey: CryptoKey,
  meta: VaultMeta,
  ct: Uint8Array,
  aad: string
): Promise<Uint8Array> {
  const salt = b64uToU8(meta.s);
  const aadBytes = te.encode(aad);
  const derive = (info: string, alg: string) =>
    subtle.deriveKey(
      { name: "HKDF", hash: "SHA-512", salt, info: te.encode(info) },
      masterKey,
      { name: alg, length: 256 },
      false,
      ["decrypt"]
    );
  const [k1, k2, k3, k4] = await Promise.all([
    derive("V6-L1-GCM", "AES-GCM"),
    derive("V6-L2-CBC", "AES-CBC"),
    derive("V6-L3-CTR", "AES-CTR"),
    derive("V6-L4-GCM", "AES-GCM"),
  ]);
  const d4 = await subtle.decrypt(
    { name: "AES-GCM", iv: b64uToU8(meta.i4), additionalData: aadBytes },
    k4,
    ct
  );
  const d3 = await subtle.decrypt(
    { name: "AES-CTR", counter: b64uToU8(meta.c3), length: 64 },
    k3,
    d4
  );
  const d2 = await subtle.decrypt({ name: "AES-CBC", iv: b64uToU8(meta.i2) }, k2, d3);
  return new Uint8Array(
    await subtle.decrypt(
      { name: "AES-GCM", iv: b64uToU8(meta.i1), additionalData: aadBytes },
      k1,
      d2
    )
  );
}

interface VaultMeta {
  s: string;
  i1: string;
  i2: string;
  c3: string;
  i4: string;
  kt: string;
}

/** Unwraps the per-domain content key; returns it as an HKDF base key. */
async function unwrapContentKey(locks: VaultLock[]): Promise<CryptoKey | null> {
  for (const host of LOCK_HOSTS) {
    for (const lock of locks) {
      try {
        const ikm = await subtle.importKey("raw", te.encode(host), "PBKDF2", false, ["deriveKey"]);
        const wk = await subtle.deriveKey(
          { name: "PBKDF2", salt: b64uToU8(lock.s), iterations: 150000, hash: "SHA-512" },
          ikm,
          { name: "AES-GCM", length: 256 },
          false,
          ["decrypt"]
        );
        const itemKey = await subtle.decrypt(
          { name: "AES-GCM", iv: b64uToU8(lock.i) },
          wk,
          b64uToU8(lock.w)
        );
        return await subtle.importKey("raw", itemKey, "HKDF", false, ["deriveKey"]);
      } catch {
        // wrong host for this lock — try the next pair
      }
    }
  }
  return null;
}

interface VaultLock {
  s: string;
  i: string;
  w: string;
}

export interface GeneradorChannel {
  /** HLS manifest URL of the live channel (empty when `iframeUrl` is set). */
  manifestUri: string;
  /** KID (hex) → key (hex) ClearKey table from the player document. */
  clearKeys: Record<string, string>;
  /**
   * External embed-player URL when the vault payload is an iframe wrapper
   * instead of the inline Shaka document. These players resolve their own
   * streams inside the frame — the only way to play them, since their CDNs
   * reject datacenter fetches and cross-site browser requests alike.
   */
  iframeUrl?: string;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: GeneradorChannel }>();

/**
 * In-flight resolves shared across concurrent callers. Without this, every
 * viewer opening the site while the 10-minute cache is cold launches its own
 * copy of the full decrypt chain — 12 channels × (GitHub fetches + PBKDF2
 * 150k iterations + quad AES) per request — which is what pegged the
 * Northflank CPU when a match link went out.
 */
const inflight = new Map<string, Promise<GeneradorChannel | null>>();

// Last-good resolutions mirrored to Mongo so a deploy/restart (which wipes
// the in-memory map) does not drop channels while the vault ships a broken
// stub epoch — the exact failure that made ESPN vanish from the lineup.
const VAULT_CACHE_COLLECTION = "vault_channel_cache";

interface VaultCacheDoc {
  _id: string;
  value: GeneradorChannel;
  at: number;
}

async function loadPersistedChannel(key: string): Promise<GeneradorChannel | null> {
  try {
    const db = await getDb();
    if (!db) return null;
    const doc = await db.collection<VaultCacheDoc>(VAULT_CACHE_COLLECTION).findOne({ _id: key });
    // Stream tokens inside the manifest expire; past ~24h the entry is
    // deader than "unlisted" — let the channel drop instead of listing a
    // guaranteed-broken stream.
    if (!doc || Date.now() - doc.at > 24 * 60 * 60 * 1000) return null;
    return doc.value;
  } catch {
    return null;
  }
}

function persistChannel(key: string, value: GeneradorChannel): void {
  void getDb()
    .then((db) =>
      db
        ?.collection<VaultCacheDoc>(VAULT_CACHE_COLLECTION)
        .updateOne({ _id: key }, { $set: { value, at: Date.now() } }, { upsert: true })
    )
    .catch(() => {});
}

/**
 * Resolves a vault slug (e.g. `ESPN-PREMIUM`) to its live HLS manifest and
 * ClearKey set. Returns null when the slug does not exist or decryption
 * fails — callers treat that as "channel unavailable".
 */
export function resolveGeneradorChannel(
  slug: string,
  opts?: { fresh?: boolean }
): Promise<GeneradorChannel | null> {
  const key = slug.trim();
  if (!key) return Promise.resolve(null);
  if (!opts?.fresh) {
    const hit = cache.get(key);
    // `fresh` skips the TTL read so a dead stream token can be re-minted on
    // demand (player auto-retry) instead of waiting out the 10-minute cache.
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return Promise.resolve(hit.value);
  }
  // Concurrent misses share one resolve: the second viewer waits on the same
  // promise instead of duplicating the fetch + PBKDF2 + AES work.
  const pending = inflight.get(key);
  if (pending) return pending;
  const promise = resolveGeneradorChannelUncached(key).finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

async function resolveGeneradorChannelUncached(key: string): Promise<GeneradorChannel | null> {
  // The vault rotates payloads per epoch and some slugs ship broken stubs
  // for a while: when a fresh resolve fails, keep serving the last good
  // channel instead of dropping it from the lineup. The in-memory copy
  // covers hot reloads; the Mongo copy covers restarts/deploys.
  const hit = cache.get(key);
  let stale = hit?.value ?? null;
  let staleLoaded = hit?.value != null;
  const getStale = async (): Promise<GeneradorChannel | null> => {
    if (!staleLoaded) {
      staleLoaded = true;
      stale = stale ?? (await loadPersistedChannel(key));
      // Deliberately NOT written into the memory cache: a persisted entry
      // may hold an expired stream token, and caching it would suppress
      // vault retries for the whole TTL. Every request keeps trying fresh.
    }
    return stale;
  };
  const remember = (value: GeneradorChannel): GeneradorChannel => {
    cache.set(key, { at: Date.now(), value });
    persistChannel(key, value);
    return value;
  };

  try {
    // The payload blob is epoch-scoped: the client asks with the current
    // minute and falls back to a random nonce. Same here.
    const cb = Math.floor(Date.now() / 60000);
    const vBuf = await fetchBuf(`${VAULT_BASE}/v/${key}.bin?t=${cb}`);
    const dv = new DataView(vBuf.buffer, vBuf.byteOffset, vBuf.byteLength);
    if (dv.getUint32(0) !== 0x56364750 || vBuf[4] !== 6) return getStale();
    const ep = dv.getUint32(5);
    const ex = dv.getFloat64(9);
    const ml = dv.getUint32(17);
    const meta = JSON.parse(td.decode(vBuf.subarray(21, 21 + ml))) as VaultMeta;
    const ct = vBuf.subarray(21 + ml);

    const ctHash = new Uint8Array(await subtle.digest("SHA-256", ct));
    const gpuKey = gpu8PassHash(ctHash);

    const kBuf = await fetchBuf(`${VAULT_BASE}/k/${meta.kt}.bin?t=${ep}`);
    const kdv = new DataView(kBuf.buffer, kBuf.byteOffset, kBuf.byteLength);
    if (kdv.getUint32(0) !== 0x56364b59 || kBuf[4] !== 6 || kdv.getUint32(5) !== ep) return getStale();
    const kIv = kBuf.subarray(9, 21);
    const kCt = kBuf.subarray(21);
    const kk = await subtle.importKey("raw", gpuKey, "AES-GCM", false, ["decrypt"]);
    const kDec = await subtle.decrypt(
      { name: "AES-GCM", iv: kIv, additionalData: te.encode(`V6KY|${ep}|${key}`) },
      kk,
      kCt
    );
    const ko = JSON.parse(td.decode(kDec)) as { locks?: VaultLock[]; ek?: string };

    let masterKey: CryptoKey | null = null;
    if (ko.locks?.length) {
      masterKey = await unwrapContentKey(ko.locks);
    } else if (ko.ek) {
      masterKey = await subtle.importKey("raw", b64uToU8(ko.ek), "HKDF", false, ["deriveKey"]);
    }
    if (!masterKey) return getStale();

    const pt = await quadDecrypt(masterKey, meta, ct, `V6|${ep}|${ex}|${key}`);
    const pa = pt[0];
    const pb = pt[1];
    const gz = pt.subarray(2 + pa, pt.length - pb);
    const raw = gz[0] === 1 ? new Uint8Array(gunzipSync(gz.subarray(1))) : gz.subarray(1);
    const html = td.decode(raw);

    const parsed = parsePlayerHtml(html);
    if (parsed) {
      return remember(parsed);
    }
    // Newer payloads ship an "AdBlock" wrapper whose only content is an
    // iframe to an external embed player instead of the inline Shaka doc.
    const iframeUrl = firstIframeSrc(html);
    if (!iframeUrl) return getStale();

    // The retired Automatizador-de-Tokens frames wrap their channel config
    // in a key derived from the top-level ancestor origin, and the publisher
    // allowlisted only its own hosts — the frame answers "not authorized"
    // here. Replay that chain server-side instead of framing it.
    if (iframeUrl.includes("Automatizador-de-Tokens")) {
      const direct = await resolveAutomatizadorEmbed(iframeUrl).catch(() => null);
      if (direct) {
        return remember(direct);
      }
      // Still unresolvable, and the frame cannot play on our origin either:
      // keep the channel out of the lineup rather than list a dead entry.
      return getStale();
    }

    // Try to unwrap the embed chain into a direct HLS playlist so the
    // channel plays through our own player; keep the frame as fallback.
    const hls = await resolveEmbedHls(iframeUrl).catch(() => null);
    if (hls) {
      const direct: GeneradorChannel = { manifestUri: hls, clearKeys: {} };
      return remember(direct);
    }
    const embedded: GeneradorChannel = { manifestUri: "", clearKeys: {}, iframeUrl };
    return remember(embedded);
  } catch {
    return getStale();
  }
}

function firstIframeSrc(html: string): string | null {
  const match = /<iframe[^>]+src="(https?:\/\/[^"]+)"/.exec(html);
  return match ? match[1].replace(/&amp;/g, "&") : null;
}

const HTML_M3U8_RE = /https?:\/\/[^\s"'<>\\)]+?\.m3u8(?:\?[^\s"'<>\\)]*)?/gi;
const IFRAME_SRC_RE = /<iframe\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
const CHAT_FRAME_RE = /chat\.php/i;

async function fetchEmbedText(url: string, referer?: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
        ...(referer ? { Referer: referer } : {}),
      },
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (type && !type.includes("html")) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/**
 * Some vault payloads are iframe wrappers to external embed players
 * (e.g. ESPN PREMIUM → embed.ksdjugfssddeports.com/embed2/*.php). Those
 * pages iframe a sibling `stream.php` document that inlines the signed
 * `.m3u8` URL — follow the hops server-side and return the playlist so the
 * channel can play through our own player instead of a framed embed.
 * Returns null when the chain does not yield a playlist.
 */
export async function resolveEmbedHls(iframeUrl: string): Promise<string | null> {
  let start: URL;
  try {
    start = new URL(iframeUrl);
  } catch {
    return null;
  }
  if (start.protocol !== "https:") return null;

  const firstHtml = await fetchEmbedText(start.href, "https://canalesenvivodeargentina.blogspot.com/");
  if (!firstHtml) return null;

  // Hop 1: collect framed player pages (skip chat widgets).
  const hop1: URL[] = [];
  for (const match of firstHtml.matchAll(IFRAME_SRC_RE)) {
    const src = match[1].replace(/&amp;/g, "&");
    if (CHAT_FRAME_RE.test(src)) continue;
    try {
      const child = new URL(src, start);
      if (child.protocol === "https:") hop1.push(child);
    } catch {
      /* ignore malformed frame src */
    }
  }

  // Hop 2: the player page inlines its signed playlist (or frames one more).
  for (const page of hop1.slice(0, 3)) {
    const html = await fetchEmbedText(page.href, `${start.origin}/`);
    if (!html) continue;
    for (const match of html.matchAll(HTML_M3U8_RE)) {
      const candidate = match[0].replace(/&amp;/g, "&");
      try {
        const url = new URL(candidate);
        if (url.protocol === "https:") return url.href;
      } catch {
        /* ignore malformed playlist URL */
      }
    }
    for (const match of html.matchAll(IFRAME_SRC_RE)) {
      const src = match[1].replace(/&amp;/g, "&");
      if (CHAT_FRAME_RE.test(src)) continue;
      try {
        const child = new URL(src, page);
        if (child.protocol !== "https:") continue;
        const nested = await fetchEmbedText(child.href, page.href);
        if (!nested) continue;
        for (const m3 of nested.matchAll(HTML_M3U8_RE)) {
          const candidate = m3[0].replace(/&amp;/g, "&");
          try {
            const url = new URL(candidate);
            if (url.protocol === "https:") return url.href;
          } catch {
            /* ignore malformed playlist URL */
          }
        }
      } catch {
        /* ignore malformed frame src */
      }
    }
  }
  return null;
}

/* ============================================================
 * Retired `Automatizador-de-Tokens` embeds
 *
 * Some payloads (ESPN above all) still frame the older vault instead of
 * inlining a Shaka document. That frame cannot play on our origin: it
 * unwraps its channel config with a key derived from the *top-level*
 * ancestor, and the publisher allowlisted only its own two hosts. So the
 * chain is replayed server-side instead — `token.json` → `embeds/<id>` →
 * the origin-keyed slot in `embeds/<hash>.bin` → the DASH manifest and
 * ClearKey set, the same shape `parsePlayerHtml` returns.
 * ============================================================ */

const AUTOMATIZADOR_PAGES = "https://el20chinitdt.github.io/Automatizador-de-Tokens";
const AUTOMATIZADOR_TOKEN_JSON = `https://raw.githubusercontent.com/el20chinitdt/Automatizador-de-Tokens/refs/heads/main/token.json`;

/**
 * The two hosts the slot keys were published for (`canal.origins` inside the
 * blob). Anything else derives a key that decrypts nothing — which is exactly
 * why the framed player refuses to run here.
 */
const EMBED_SLOT_ORIGINS = [
  "https://canalesenvivodeargentina.blogspot.com",
  "https://el20chinitdt.github.io",
];

interface EmbedBlob {
  version: number;
  xor?: boolean;
  sha256?: string;
  iv: string;
  data: string;
  salt: string;
  hash: string;
  /** Inline embed key — only present on blobs published before key-slotting. */
  k?: string;
}

interface EmbedConfig {
  baseUrl?: string;
  token?: string;
  canal?: {
    path?: string;
    clearkey?: string;
    clearKey?: string;
  };
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? te.encode(input) : input;
  return toHex(new Uint8Array(await subtle.digest("SHA-256", bytes)));
}

function xorBytes(data: Uint8Array, key: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ key[i % key.length];
  return out;
}

/**
 * Port of the vault's WebGL "GPU hash": an 8-pass additive scramble over a
 * 4x1 RGBA texture, one channel per byte. Unscrambling runs the passes with
 * `u_dir = -1`; the shader's `floor(gl_FragCoord.x)` is the pixel index.
 */
function unscrambleSlot(block: Uint8Array): Uint8Array {
  const out = new Uint8Array(32);
  for (let half = 0; half < 2; half++) {
    let cur = block.subarray(half * 16, half * 16 + 16);
    for (let pass = 1; pass <= 8; pass++) {
      const nxt = new Uint8Array(16);
      for (let x = 0; x < 4; x++) {
        for (let ch = 0; ch < 4; ch++) {
          const k = ((pass * 37 + x * 11 + ch * 53 + 17) % 251) + 1;
          const i = x * 4 + ch;
          nxt[i] = (cur[i] - k + 256) % 256;
        }
      }
      cur = nxt;
    }
    out.set(cur, half * 16);
  }
  return out;
}

/** Downloads `embeds/<hash>.bin` and unwraps the slot for a known origin. */
async function unwrapEmbedSlot(sid: string, salt: string): Promise<string | null> {
  const binHash = (await sha256Hex(`elchini-bin-v7:${sid}:${salt}`)).slice(0, 24);
  let bytes: Uint8Array;
  try {
    const res = await fetch(`${AUTOMATIZADOR_PAGES}/embeds/${binHash}.bin?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
  // Each slot is iv(12) || ciphertext(32) || tag(16).
  if (bytes.length < 60 || bytes.length % 60 !== 0) return null;

  const aad = te.encode(`elchini-kslot-v7:${sid}:${salt}`);
  for (const origin of EMBED_SLOT_ORIGINS) {
    const raw = new Uint8Array(
      await subtle.digest("SHA-256", te.encode(`elchini-origin-v7:${origin}:${salt}`))
    );
    const key = await subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
    for (let off = 0; off + 60 <= bytes.length; off += 60) {
      try {
        const pt = new Uint8Array(
          await subtle.decrypt(
            { name: "AES-GCM", iv: bytes.subarray(off, off + 12), additionalData: aad, tagLength: 128 },
            key,
            bytes.subarray(off + 12, off + 60)
          )
        );
        if (pt.length === 32) return toHex(unscrambleSlot(pt));
      } catch {
        // wrong origin for this slot — try the next one
      }
    }
  }
  return null;
}

/** Confirms the key really is the one the publisher hashed into `blob.hash`. */
async function embedKeyIntact(blob: EmbedBlob, keyHex: string): Promise<boolean> {
  for (const version of ["6", "5", "4"]) {
    const expected = await sha256Hex(`elchini-embed-integrity-v${version}:${blob.salt}:${keyHex}`);
    if (expected === blob.hash) return true;
  }
  return false;
}

/** AES-GCM (optionally XOR-pre-shielded) unwrap of the embed payload. */
async function decryptEmbedBlob(blob: EmbedBlob, keyHex: string): Promise<EmbedConfig | null> {
  if (blob.version < 4 || blob.version > 6 || !blob.iv || !blob.data) return null;
  const rawKey = new Uint8Array(Buffer.from(keyHex, "hex"));
  if (rawKey.length !== 32) return null;

  let enc = b64uToU8(blob.data);
  if (blob.sha256 && (await sha256Hex(enc)) !== blob.sha256) return null;
  if (blob.xor || blob.version >= 5) enc = xorBytes(enc, rawKey);

  const aad = te.encode(
    blob.version === 6 ? "elchini-embed-v6" : blob.version === 5 ? "elchini-embed-v5" : "elchini-embed-v4"
  );
  try {
    const key = await subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
    const pt = await subtle.decrypt(
      { name: "AES-GCM", iv: b64uToU8(blob.iv), additionalData: aad, tagLength: 128 },
      key,
      enc
    );
    return JSON.parse(td.decode(pt)) as EmbedConfig;
  } catch {
    return null;
  }
}

/** Mirrors the frame's `extractToken`: a bare token or one inside a URL. */
function extractToken(value: string): string {
  let token = value.trim();
  if (token.includes("token=")) token = token.split("token=")[1]?.split("&")[0] ?? "";
  try {
    token = decodeURIComponent(token);
  } catch {
    // malformed escapes — use it verbatim
  }
  return token.trim();
}

/** Parses the frame's `kid:key` ClearKey pair (or `a:b,c:d` list). */
function parseClearKeyList(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split(/[,;]/)) {
    const m = /^\s*([0-9a-fA-F]{32})\s*:\s*([0-9a-fA-F]{32})\s*$/.exec(pair);
    if (m) out[m[1].toLowerCase()] = m[2].toLowerCase();
  }
  return out;
}

/**
 * Resolves an `Automatizador-de-Tokens` frame URL to its live manifest and
 * ClearKey set. Returns null when the embed is missing, its key slot does not
 * unwrap, or the payload carries no stream path.
 */
export async function resolveAutomatizadorEmbed(iframeUrl: string): Promise<GeneradorChannel | null> {
  let start: URL;
  try {
    start = new URL(iframeUrl);
  } catch {
    return null;
  }
  if (start.protocol !== "https:") return null;
  const sid = start.searchParams.get("embed_ch")?.trim().toLowerCase();
  if (!sid) return null;

  let embeds: Record<string, EmbedBlob> | undefined;
  try {
    const res = await fetch(`${AUTOMATIZADOR_TOKEN_JSON}?t=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    embeds = ((await res.json()) as { embeds?: Record<string, EmbedBlob> }).embeds;
  } catch {
    return null;
  }

  const blob = embeds?.[sid];
  if (!blob?.iv || !blob.data || !blob.salt || !blob.hash) return null;

  const embedKey = blob.k ?? (await unwrapEmbedSlot(sid, blob.salt));
  if (!embedKey || !(await embedKeyIntact(blob, embedKey))) return null;

  const cfg = await decryptEmbedBlob(blob, embedKey);
  const path = cfg?.canal?.path?.trim();
  const base = cfg?.baseUrl?.replace(/\/+$/, "");
  if (!cfg || !path || !/^https:\/\//.test(base ?? "")) return null;

  const manifestUri = new URL(path, `${base}/`);
  const token = extractToken(cfg.token ?? "");
  if (token) manifestUri.searchParams.set("token", token);

  const clearKeys = parseClearKeyList(cfg.canal?.clearkey ?? cfg.canal?.clearKey ?? "");
  return { manifestUri: manifestUri.href, clearKeys };
}

/** Pulls `manifestUri` and the `clearKeys` table out of the player HTML. */
function parsePlayerHtml(html: string): GeneradorChannel | null {
  const manifestMatch = /manifestUri\s*=\s*["'`]([^"'`]+)["'`]/.exec(html);
  if (!manifestMatch) return null;
  const manifestUri = manifestMatch[1];

  const blockMatch = /clearKeys\s*=\s*\{([\s\S]*?)\}/.exec(html);
  const clearKeys: Record<string, string> = {};
  if (blockMatch) {
    const pairRe = /["'`]([0-9a-fA-F]{32})["'`]\s*:\s*["'`]([0-9a-fA-F]{32})["'`]/g;
    let pair: RegExpExecArray | null;
    while ((pair = pairRe.exec(blockMatch[1])) !== null) {
      clearKeys[pair[1].toLowerCase()] = pair[2].toLowerCase();
    }
  }
  return { manifestUri, clearKeys };
}
