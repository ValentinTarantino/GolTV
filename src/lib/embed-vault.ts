import { createDecipheriv, createHash } from "node:crypto";

/**
 * Resolver for the encrypted channel vault used by "Reproductor 0".
 *
 * The vault publishes one encrypted embed per channel inside a public repo:
 * `token.json` lists the embeds, each embed's AES key is unlocked by a
 * per-origin key slot in `embeds/<hash>.bin`, and the blob itself is
 * AES-256-GCM + XOR. Everything runs server-side with Node crypto — the
 * WebGL "scramble" the browser player applies to ClearKeys is a fixed
 * additive transform, ported below.
 *
 * All identifying values come from the environment so the source stays
 * anonymous:
 *   PLAYER_ZERO_VAULT_REPO    owner/name of the vault repo
 *   PLAYER_ZERO_VAULT_ORIGINS comma-separated origins the key slots are
 *                             sealed to (the vault binds keys to callers)
 *   PLAYER_ZERO_VAULT_TAG     domain-separation tag of the vault format
 */

export interface EmbedChannel {
  name: string;
  path: string;
  clearkey?: string;
  token?: string;
  id?: string;
}

export interface ResolvedEmbed {
  baseUrl: string;
  token: string;
  canal: EmbedChannel;
}

interface EmbedBlob {
  version: number;
  xor?: boolean;
  sha256?: string;
  iv: string;
  data: string;
  salt: string;
  hash: string;
  k?: string;
}

interface VaultConfig {
  version: number;
  embeds?: Record<string, EmbedBlob>;
}

interface VaultProfile {
  owner: string;
  name: string;
  pagesBase: string;
  origins: string[];
  tag: string;
}

const CACHE_TTL_MS = 5 * 60_000;
let configCache: { at: number; cfg: VaultConfig | null } | null = null;
const resolvedCache = new Map<string, { at: number; value: ResolvedEmbed | null }>();

function vaultProfile(): VaultProfile | null {
  const repo = process.env.PLAYER_ZERO_VAULT_REPO?.trim();
  const tag = process.env.PLAYER_ZERO_VAULT_TAG?.trim();
  const origins = (process.env.PLAYER_ZERO_VAULT_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (!repo || !tag || origins.length === 0) return null;

  const [owner, name] = repo.split("/");
  if (!owner || !name) return null;
  const host = `${owner.toLowerCase()}.github.io`;
  const pagesBase =
    name.toLowerCase() === host ? `https://${host}` : `https://${host}/${name.toLowerCase()}`;
  return { owner, name, pagesBase, origins, tag };
}

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

function repoSources(profile: VaultProfile, rel: string): string[] {
  return [
    `${profile.pagesBase}/${rel}`,
    `https://raw.githubusercontent.com/${profile.owner}/${profile.name}/refs/heads/main/${rel}`,
    `https://raw.githubusercontent.com/${profile.owner}/${profile.name}/master/${rel}`,
  ];
}

/** The vault's `token.json`, cached briefly — it only changes on publish. */
async function loadVaultConfig(profile: VaultProfile): Promise<VaultConfig | null> {
  if (configCache && Date.now() - configCache.at < CACHE_TTL_MS) return configCache.cfg;
  let cfg: VaultConfig | null = null;
  for (const url of repoSources(profile, "token.json")) {
    const data = (await fetchJson(url)) as VaultConfig | null;
    if (data && data.version >= 4 && data.version <= 6 && data.embeds) {
      cfg = data;
      break;
    }
  }
  configCache = { at: Date.now(), cfg };
  return cfg;
}

function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

const fromB64 = (b64: string): Buffer => Buffer.from(b64, "base64");
const unhex = (hex: string): Buffer => Buffer.from(hex, "hex");

function xorStream(data: Buffer, key: Buffer): Buffer {
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ key[i % key.length];
  return out;
}

/**
 * Port of the vault's WebGL ClearKey transform. The shader applies 8 additive
 * passes over a 4x1 RGBA texture (16 bytes); per byte at pixel x, channel ch
 * the pass-i delta is `mod(i*37 + x*11 + ch*53 + 17, 251) + 1`. Unscrambling
 * subtracts the same deltas, and since addition mod 256 commutes the whole
 * transform collapses to a single sum.
 */
function unscramble16(input: Uint8Array): Uint8Array {
  const out = new Uint8Array(16);
  for (let x = 0; x < 4; x++) {
    for (let ch = 0; ch < 4; ch++) {
      const idx = x * 4 + ch;
      let sum = 0;
      for (let pass = 1; pass <= 8; pass++) {
        sum += Math.floor((pass * 37 + x * 11 + ch * 53 + 17) % 251) + 1;
      }
      out[idx] = (input[idx] - sum) & 255;
    }
  }
  return out;
}

function unscrambleHex32(scrambled: Uint8Array): string {
  const all = Buffer.concat([
    Buffer.from(unscramble16(scrambled.subarray(0, 16))),
    Buffer.from(unscramble16(scrambled.subarray(16, 32))),
  ]);
  return all.toString("hex");
}

/** Fetches `embeds/<hash>.bin` and unlocks one 60-byte key slot. */
async function unlockEmbedKey(
  profile: VaultProfile,
  sid: string,
  saltB64: string
): Promise<string | null> {
  const { tag } = profile;
  const binHash = sha256Hex(`${tag}-bin-v7:${sid}:${saltB64}`).slice(0, 24);
  const rel = `embeds/${binHash}.bin`;

  let bytes: Uint8Array | null = null;
  for (const url of repoSources(profile, rel)) {
    const buf = await fetchBytes(url);
    if (buf && buf.length >= 60 && buf.length % 60 === 0) {
      bytes = buf;
      break;
    }
  }
  if (!bytes) return null;

  const aad = Buffer.from(`${tag}-kslot-v7:${sid}:${saltB64}`);
  for (const origin of profile.origins) {
    const keyBytes = createHash("sha256")
      .update(`${tag}-origin-v7:${origin}:${saltB64}`)
      .digest();
    for (let off = 0; off < bytes.length; off += 60) {
      try {
        const iv = bytes.subarray(off, off + 12);
        const ct = bytes.subarray(off + 12, off + 60);
        const decipher = createDecipheriv("aes-256-gcm", keyBytes, iv);
        decipher.setAAD(aad);
        decipher.setAuthTag(ct.subarray(32));
        const plain = Buffer.concat([decipher.update(ct.subarray(0, 32)), decipher.final()]);
        if (plain.length !== 32) continue;
        return unscrambleHex32(new Uint8Array(plain));
      } catch {
        // wrong origin/slot: try the next block
      }
    }
  }
  return null;
}

/** AES-256-GCM + XOR blob decrypt. */
function decryptEmbedBlob(
  profile: VaultProfile,
  blob: EmbedBlob,
  keyHex: string
): ResolvedEmbed {
  const { tag } = profile;
  const rawKey = unhex(keyHex);
  let enc = fromB64(blob.data);
  if (blob.xor || blob.version >= 5) enc = xorStream(enc, rawKey);

  const aadLabel = `${tag}-embed-v${blob.version}`;
  const decipher = createDecipheriv("aes-256-gcm", rawKey, fromB64(blob.iv));
  decipher.setAAD(Buffer.from(aadLabel));
  decipher.setAuthTag(enc.subarray(enc.length - 16));
  const plain = Buffer.concat([decipher.update(enc.subarray(0, enc.length - 16)), decipher.final()]);
  return JSON.parse(plain.toString("utf8")) as ResolvedEmbed;
}

/**
 * Resolves one embed slug (`espn`, `tyc-sports`, …) to its stream descriptor.
 * Returns null when the slug does not exist or the key chain fails.
 */
export async function resolveEmbedChannel(sid: string): Promise<ResolvedEmbed | null> {
  const profile = vaultProfile();
  if (!profile) return null;

  const hit = resolvedCache.get(sid);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const value = await resolveEmbedChannelUncached(profile, sid.toLowerCase());
  resolvedCache.set(sid, { at: Date.now(), value });
  return value;
}

async function resolveEmbedChannelUncached(
  profile: VaultProfile,
  sid: string
): Promise<ResolvedEmbed | null> {
  const { tag } = profile;
  const cfg = await loadVaultConfig(profile);
  const blob = cfg?.embeds?.[sid];
  if (!blob) return null;

  let keyHex = blob.k ?? "";
  if (!keyHex) keyHex = (await unlockEmbedKey(profile, sid, blob.salt)) ?? "";
  if (!keyHex) return null;

  // Integrity check: the published hash binds key + salt.
  const expected = sha256Hex(`${tag}-embed-integrity-v6:${blob.salt}:${keyHex}`);
  if (expected !== blob.hash) {
    const v5 = sha256Hex(`${tag}-embed-integrity-v5:${blob.salt}:${keyHex}`);
    const v4 = sha256Hex(`${tag}-embed-integrity-v4:${blob.salt}:${keyHex}`);
    if (v5 !== blob.hash && v4 !== blob.hash) return null;
  }

  try {
    return decryptEmbedBlob(profile, blob, keyHex);
  } catch {
    return null;
  }
}

/** Slugs published in the vault, for diagnostics and channel pickers. */
export async function listEmbedSlugs(): Promise<string[]> {
  const profile = vaultProfile();
  if (!profile) return [];
  const cfg = await loadVaultConfig(profile);
  return cfg?.embeds ? Object.keys(cfg.embeds) : [];
}
