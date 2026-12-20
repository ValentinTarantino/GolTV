/**
 * @jest-environment node
 */
import { createHash, randomBytes, webcrypto } from "node:crypto";
import { resolveAutomatizadorEmbed } from "@/lib/generador-vault";

const subtle = webcrypto.subtle;
const te = new TextEncoder();

const SID = "espn";
const SALT = "dGVzdHNhbHR2YWx1ZTEyMzQ1Njc4OTAxMjM0NQ==";
/** One of the two origins the publisher key-slots its embeds for. */
const ALLOWED_ORIGIN = "https://canalesenvivodeargentina.blogspot.com";
const BASE_URL = "https://ciades.providers.com.ar";
const CLEARKEY = "22f24724b9ba4b35b43e24c51269f8d7:1b21bee9294b5037a638b7681d57029f";
const EMBED_KEY = "3e189372c9291ffcdb8d233d32d8b352c2433212b9737707cc379d173571f3b4";

const TOKEN_JSON_URL =
  "https://raw.githubusercontent.com/el20chinitdt/Automatizador-de-Tokens/refs/heads/main/token.json";

const sha256Hex = (input: string | Uint8Array) =>
  createHash("sha256").update(input).digest("hex");

const xorBytes = (data: Uint8Array, key: Uint8Array) =>
  Uint8Array.from(data, (b, i) => b ^ key[i % key.length]);

/** The vault's WebGL scramble, `dir = 1` to build, `dir = -1` to undo. */
function transform(block: Uint8Array, dir: 1 | -1): Uint8Array {
  let cur = Uint8Array.from(block);
  for (let pass = 1; pass <= 8; pass++) {
    const nxt = new Uint8Array(16);
    for (let x = 0; x < 4; x++) {
      for (let ch = 0; ch < 4; ch++) {
        const k = ((pass * 37 + x * 11 + ch * 53 + 17) % 251) + 1;
        const i = x * 4 + ch;
        nxt[i] = (cur[i] + dir * k + 256) % 256;
      }
    }
    cur = nxt;
  }
  return cur;
}

/** Wraps a32-byte embed key the way `loadEmbedKeyFromBin` unwraps it. */
async function makeSlot(embedKeyHex: string, origin: string): Promise<Uint8Array> {
  const keyBytes = Uint8Array.from(Buffer.from(embedKeyHex, "hex"));
  const scrambled = new Uint8Array(32);
  scrambled.set(transform(keyBytes.subarray(0, 16), 1), 0);
  scrambled.set(transform(keyBytes.subarray(16, 32), 1), 16);

  const wrapKey = new Uint8Array(
    await subtle.digest("SHA-256", te.encode(`elchini-origin-v7:${origin}:${SALT}`))
  );
  const key = await subtle.importKey("raw", wrapKey, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = randomBytes(12);
  const ct = new Uint8Array(
    await subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: te.encode(`elchini-kslot-v7:${SID}:${SALT}`), tagLength: 128 },
      key,
      scrambled
    )
  );
  const slot = new Uint8Array(60);
  slot.set(iv, 0);
  slot.set(ct, 12);
  return slot;
}

/** Publishes the channel config the way `encryptEmbed` does. */
async function makeBlob(embedKeyHex: string, canal: Record<string, unknown>, token = "oZnG4ARUOCqyOfOI5dECib5REgjoXad4") {
  const rawKey = Uint8Array.from(Buffer.from(embedKeyHex, "hex"));
  const key = await subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = randomBytes(12);
  const ct = new Uint8Array(
    await subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: te.encode("elchini-embed-v6"), tagLength: 128 },
      key,
      te.encode(JSON.stringify({ baseUrl: BASE_URL, token, canal }))
    )
  );
  const shielded = xorBytes(ct, rawKey);
  return {
    version: 6,
    xor: true,
    sha256: sha256Hex(shielded),
    iv: iv.toString("base64"),
    data: Buffer.from(shielded).toString("base64"),
    salt: SALT,
    hash: sha256Hex(`elchini-embed-integrity-v6:${SALT}:${embedKeyHex}`),
  };
}

function stubFetch(routes: Record<string, Response | (() => Response)>) {
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const hit = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!hit) throw new Error(`unexpected fetch: ${url}`);
    const value = routes[hit];
    return typeof value === "function" ? value() : value;
  }) as unknown as typeof fetch;
}

describe("resolveAutomatizadorEmbed", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    if (originalFetch) globalThis.fetch = originalFetch;
    else delete (globalThis as { fetch?: typeof fetch }).fetch;
  });

  const canal = { name: "ESPN", path: "/ESPN/index.mpd", clearkey: CLEARKEY, origins: [ALLOWED_ORIGIN] };

  it("unwraps the origin-locked embed into a manifest and ClearKey set", async () => {
    const blob = await makeBlob(EMBED_KEY, canal);
    const slot = await makeSlot(EMBED_KEY, ALLOWED_ORIGIN);

    stubFetch({
      [TOKEN_JSON_URL]: new Response(JSON.stringify({ embeds: { [SID]: blob } }), { status: 200 }),
      [`${"https://el20chinitdt.github.io/Automatizador-de-Tokens"}/embeds/`]: new Response(slot, { status: 200 }),
    });

    const resolved = await resolveAutomatizadorEmbed(
      `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
    );

    expect(resolved).not.toBeNull();
    expect(resolved?.manifestUri).toBe(`${BASE_URL}/ESPN/index.mpd?token=oZnG4ARUOCqyOfOI5dECib5REgjoXad4`);
    expect(resolved?.clearKeys).toEqual({
      "22f24724b9ba4b35b43e24c51269f8d7": "1b21bee9294b5037a638b7681d57029f",
    });

    // The key slot lives at a path derived from the payload salt.
    const binCall = jest.mocked(globalThis.fetch).mock.calls.map((c) => String(c[0]))
      .find((u) => u.includes("/embeds/"));
    expect(binCall).toContain(sha256Hex(`elchini-bin-v7:${SID}:${SALT}`).slice(0, 24));
  });

  it("reads an inline key without touching the slot file", async () => {
    const blob = { ...(await makeBlob(EMBED_KEY, canal)), k: EMBED_KEY };

    stubFetch({
      [TOKEN_JSON_URL]: new Response(JSON.stringify({ embeds: { [SID]: blob } }), { status: 200 }),
    });

    const resolved = await resolveAutomatizadorEmbed(
      `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
    );
    expect(resolved?.manifestUri).toContain("/ESPN/index.mpd");
    expect(jest.mocked(globalThis.fetch).mock.calls.some((c) => String(c[0]).includes("/embeds/"))).toBe(false);
  });

  it("keeps a token that arrives inside a full URL", async () => {
    const blob = {
      ...(await makeBlob(EMBED_KEY, canal, "https://edge.example/play?token=abc123&x=1")),
      k: EMBED_KEY,
    };

    stubFetch({
      [TOKEN_JSON_URL]: new Response(JSON.stringify({ embeds: { [SID]: blob } }), { status: 200 }),
    });

    const resolved = await resolveAutomatizadorEmbed(
      `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
    );
    expect(resolved?.manifestUri).toBe(`${BASE_URL}/ESPN/index.mpd?token=abc123`);
  });

  it("refuses a slot published for a foreign origin", async () => {
    const blob = await makeBlob(EMBED_KEY, canal);
    const slot = await makeSlot(EMBED_KEY, "https://attacker.example");

    stubFetch({
      [TOKEN_JSON_URL]: new Response(JSON.stringify({ embeds: { [SID]: blob } }), { status: 200 }),
      ["https://el20chinitdt.github.io/Automatizador-de-Tokens/embeds/"]: new Response(slot, { status: 200 }),
    });

    expect(
      await resolveAutomatizadorEmbed(
        `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
      )
    ).toBeNull();
  });

  it("fails closed on malformed frames, unknown ids and dead upstreams", async () => {
    stubFetch({});

    expect(await resolveAutomatizadorEmbed("https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html")).toBeNull();
    expect(await resolveAutomatizadorEmbed("not-a-url")).toBeNull();
    expect(
      await resolveAutomatizadorEmbed("https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=espn")
    ).toBeNull();

    stubFetch({
      [TOKEN_JSON_URL]: new Response(JSON.stringify({ embeds: {} }), { status: 200 }),
    });
    expect(
      await resolveAutomatizadorEmbed(
        `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
      )
    ).toBeNull();

    stubFetch({ [TOKEN_JSON_URL]: new Response("boom", { status: 500 }) });
    expect(
      await resolveAutomatizadorEmbed(
        `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
      )
    ).toBeNull();
  });

  it("rejects a payload whose integrity hash does not match its key", async () => {
    const blob = { ...(await makeBlob(EMBED_KEY, canal)), k: "00".repeat(32) };

    stubFetch({
      [TOKEN_JSON_URL]: new Response(JSON.stringify({ embeds: { [SID]: blob } }), { status: 200 }),
    });

    expect(
      await resolveAutomatizadorEmbed(
        `https://el20chinitdt.github.io/Automatizador-de-Tokens/inicio.html?embed_ch=${SID}`
      )
    ).toBeNull();
  });
});
