import { gunzipSync } from "node:zlib";
import { webcrypto } from "node:crypto";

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
 * Resolves a vault slug (e.g. `ESPN-PREMIUM`) to its live HLS manifest and
 * ClearKey set. Returns null when the slug does not exist or decryption
 * fails — callers treat that as "channel unavailable".
 */
export async function resolveGeneradorChannel(slug: string): Promise<GeneradorChannel | null> {
  const key = slug.trim();
  if (!key) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  try {
    // The payload blob is epoch-scoped: the client asks with the current
    // minute and falls back to a random nonce. Same here.
    const cb = Math.floor(Date.now() / 60000);
    const vBuf = await fetchBuf(`${VAULT_BASE}/v/${key}.bin?t=${cb}`);
    const dv = new DataView(vBuf.buffer, vBuf.byteOffset, vBuf.byteLength);
    if (dv.getUint32(0) !== 0x56364750 || vBuf[4] !== 6) return null;
    const ep = dv.getUint32(5);
    const ex = dv.getFloat64(9);
    const ml = dv.getUint32(17);
    const meta = JSON.parse(td.decode(vBuf.subarray(21, 21 + ml))) as VaultMeta;
    const ct = vBuf.subarray(21 + ml);

    const ctHash = new Uint8Array(await subtle.digest("SHA-256", ct));
    const gpuKey = gpu8PassHash(ctHash);

    const kBuf = await fetchBuf(`${VAULT_BASE}/k/${meta.kt}.bin?t=${ep}`);
    const kdv = new DataView(kBuf.buffer, kBuf.byteOffset, kBuf.byteLength);
    if (kdv.getUint32(0) !== 0x56364b59 || kBuf[4] !== 6 || kdv.getUint32(5) !== ep) return null;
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
    if (!masterKey) return null;

    const pt = await quadDecrypt(masterKey, meta, ct, `V6|${ep}|${ex}|${key}`);
    const pa = pt[0];
    const pb = pt[1];
    const gz = pt.subarray(2 + pa, pt.length - pb);
    const raw = gz[0] === 1 ? new Uint8Array(gunzipSync(gz.subarray(1))) : gz.subarray(1);
    const html = td.decode(raw);

    const parsed = parsePlayerHtml(html);
    if (parsed) {
      cache.set(key, { at: Date.now(), value: parsed });
      return parsed;
    }
    // Newer payloads ship an "AdBlock" wrapper whose only content is an
    // iframe to an external embed player instead of the inline Shaka doc.
    // Hand the frame URL to the caller — the embed chain only works inside
    // a real browser (residential IP, same-site fetches), so it must play
    // framed, not resolved server-side.
    const iframeUrl = firstIframeSrc(html);
    // Channels still pointing at the retired Automatizador-de-Tokens vault
    // embed dead stream tokens — keep them out of the lineup.
    if (iframeUrl && !iframeUrl.includes("Automatizador-de-Tokens")) {
      // Try to unwrap the embed chain into a direct HLS playlist so the
      // channel plays through our own player; keep the frame as fallback.
      const hls = await resolveEmbedHls(iframeUrl).catch(() => null);
      if (hls) {
        const direct: GeneradorChannel = { manifestUri: hls, clearKeys: {} };
        cache.set(key, { at: Date.now(), value: direct });
        return direct;
      }
      const embedded: GeneradorChannel = { manifestUri: "", clearKeys: {}, iframeUrl };
      cache.set(key, { at: Date.now(), value: embedded });
      return embedded;
    }
    return null;
  } catch {
    return null;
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
