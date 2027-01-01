/** @jest-environment node */
import { createCipheriv } from "node:crypto";
import { decodePrimaryFeed, parsePrimaryChannels, findPrimaryStreams } from "@/lib/primary-player-source";
import { resolveEmbedChannels } from "@/lib/embed-resolver";

jest.mock("@/lib/embed-resolver", () => ({
  ...jest.requireActual("@/lib/embed-resolver"),
  resolveEmbedChannels: jest.fn(),
}));

const plain = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const alphabet = [...plain].reverse().join("");
const key = Buffer.alloc(32, 7).toString("base64");

it("decodes authenticated public feed payloads and rejects invalid configuration or ciphertext", () => {
  const data = { matches: [] };
  const iv = Buffer.alloc(12, 2);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  const bytes = Buffer.concat([iv, cipher.update(JSON.stringify(data)), cipher.final(), cipher.getAuthTag()]);
  const encode = (value: Buffer) => "k1" + [...value.toString("base64url")].map(c => alphabet[plain.indexOf(c)]).reverse().join("");
  expect(decodePrimaryFeed(encode(bytes), key, alphabet, plain)).toEqual(data);
  expect(decodePrimaryFeed(JSON.stringify(data), "", "", "")).toEqual(data);
  expect(() => decodePrimaryFeed(encode(bytes), "bad", alphabet, plain)).toThrow();
  bytes[bytes.length - 1] ^= 1;
  expect(() => decodePrimaryFeed(encode(bytes), key, alphabet, plain)).toThrow();
});

it("preserves each feed embed URL, origin alternative, and repeated option", () => {
  const match = { sport: "futbol", league: "Champions League", home: { name: "Villarreal" }, away: { name: "PSG" }, streams: [
    { name: "ESPN 5", origin: "generated", embed_url: "https://wrapper.example/wrapper", real_url: "https://example.com/1.php" },
    { name: "ESPN 5", origin: "native", embed_url: "https://example.com/1.php" },
    { name: "ESPN 5 | OP2", embed_url: "https://example.com/2.php" },
    { name: "Disney+", embed_url: "https://example.com/live.m3u8?token=test" },
    { name: "Repeated URL", embed_url: "https://example.com/2.php" },
    { name: "Generated option without real fallback", origin: "generated", embed_url: "https://wrapper.example/blocked" },
    { real_url: "https://example.com/metadata-only" },
    { embed_url: "javascript:alert(1)" }, { embed_url: "https://user:pass@example.com/" },
  ] };
  const result = parsePrimaryChannels({ matches: [null, { ...match, sport: "basketball" }, match] }, "Villarreal", "PSG");
  expect(result.map(c => c.name)).toEqual([
    "ESPN 5", "ESPN 5", "ESPN 5 | OP2", "Disney+", "Repeated URL", "Generated option without real fallback",
  ]);
  expect(result.map(c => c.kind)).toEqual(["iframe", "iframe", "iframe", "hls", "iframe", "iframe"]);
  expect(result[0].url).toBe("https://wrapper.example/wrapper");
  expect(result[1].url).toBe("https://example.com/1.php");
  expect(new Set(result.map(c => c.id)).size).toBe(result.length);
  expect(result.every(c => c.iframeReferrerPolicy === undefined)).toBe(true);
  expect(parsePrimaryChannels({ matches: [match] }, "Boca", "River")).toEqual([]);
  expect(parsePrimaryChannels(null, "A", "B")).toEqual([]);
});

it("fails closed when unconfigured", async () => {
  const previous = process.env.PRIMARY_PLAYER_AGENDA_URL;
  delete process.env.PRIMARY_PLAYER_AGENDA_URL;
  try { expect(await findPrimaryStreams("Villarreal", "PSG")).toEqual([]); }
  finally {
    if (previous !== undefined) process.env.PRIMARY_PLAYER_AGENDA_URL = previous;
  }
});

it("returns iframe fallbacks when embed resolution exceeds its response budget", async () => {
  const previousUrl = process.env.PRIMARY_PLAYER_AGENDA_URL;
  const feedUrl = `https://feed.example/${Date.now()}`;
  process.env.PRIMARY_PLAYER_AGENDA_URL = feedUrl;
  const originalFetch = global.fetch;
  const warning = jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.useFakeTimers();

  let resolutionAborted = false;
  let markResolutionStarted!: () => void;
  const resolutionStarted = new Promise<void>((resolve) => {
    markResolutionStarted = resolve;
  });
  jest.mocked(resolveEmbedChannels).mockImplementationOnce((channels, signal) => {
    markResolutionStarted();
    return new Promise((resolve) => {
      signal?.addEventListener("abort", () => {
        resolutionAborted = true;
        resolve(channels);
      }, { once: true });
    });
  });
  global.fetch = jest.fn().mockResolvedValue(
    new Response(JSON.stringify({
      matches: [{
        sport: "futbol",
        league: "Premier League",
        home: { name: "Leeds United" },
        away: { name: "Everton" },
        streams: [{ name: "Señal", embed_url: "https://wrapper.example/live" }],
      }],
    }), { status: 200 })
  );

  try {
    const result = findPrimaryStreams("Leeds United", "Everton");
    await resolutionStarted;
    await jest.advanceTimersByTimeAsync(5_000);

    const fallback = await result;
    expect(fallback).toHaveLength(1);
    expect(fallback[0]).toMatchObject({
      name: "Señal",
      url: "https://wrapper.example/live",
      kind: "iframe",
    });
    expect(resolutionAborted).toBe(true);
    expect(warning).toHaveBeenCalledWith(
      "[primary-player] Channel resolution timed out; returning embed fallbacks"
    );
  } finally {
    jest.useRealTimers();
    global.fetch = originalFetch;
    warning.mockRestore();
    if (previousUrl === undefined) delete process.env.PRIMARY_PLAYER_AGENDA_URL;
    else process.env.PRIMARY_PLAYER_AGENDA_URL = previousUrl;
  }
});
