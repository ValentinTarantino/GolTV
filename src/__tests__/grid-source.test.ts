/**
 * @jest-environment node
 */
import { findGridStreams } from "@/lib/grid-source";
import { deleteCache } from "@/lib/cache";

beforeAll(() => {
  process.env.GRID_API_BASE = "https://tribuna.lol";
});

const BOARD = {
  events: [
    {
      home: "Ajax",
      away: "FC Thun",
      sport: "Fútbol",
      options: [
        { id: "opt-live", name: "DAZN", language: "es", availableFrom: 1 },
        { id: "opt-dead", name: "Viaplay", language: "en", availableFrom: 1 },
      ],
    },
    {
      home: "Other",
      away: "Match",
      sport: "Fútbol",
      options: [{ id: "opt-other", name: "Paramount+", language: "en", availableFrom: 1 }],
    },
  ],
};

function mockFetch(livePaths: string[]) {
  return jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/programming") {
      return new Response(JSON.stringify(BOARD), { status: 200 });
    }
    const live = livePaths.some((id) => url.pathname === `/stream/${id}/index.m3u8`);
    return new Response(live ? "#EXTM3U\n#EXT-X-VERSION:6" : "not found", {
      status: live ? 200 : 404,
    });
  });
}

describe("findGridStreams", () => {
  const originalFetch = global.fetch;

  beforeEach(async () => {
    await deleteCache("grid:board");
    await deleteCache("grid:live:https://tribuna.lol/stream/opt-live/index.m3u8");
    await deleteCache("grid:live:https://tribuna.lol/stream/opt-dead/index.m3u8");
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("returns sealed HLS channels only for live playlists", async () => {
    global.fetch = mockFetch(["opt-live"]) as unknown as typeof fetch;
    const channels = await findGridStreams("Ajax", "Thun");

    expect(channels).toHaveLength(1);
    expect(channels[0].kind).toBe("hls");
    expect(channels[0].name).toBe("Señal 1");
    expect(channels[0].id).toMatch(/^grid-[0-9a-f]{16}$/);
    expect(channels[0].url).toMatch(/^\/api\/hls\?t=/);
    // Options whose playlist is not live never produce channels.
    expect(channels[0].url).not.toContain("opt-dead");
  });

  it("returns empty when no event matches", async () => {
    global.fetch = mockFetch(["opt-live"]) as unknown as typeof fetch;
    expect(await findGridStreams("Platense", "Estudiantes")).toEqual([]);
  });

  it("returns empty when the board is unreachable", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("down");
    }) as unknown as typeof fetch;
    expect(await findGridStreams("Ajax", "Thun")).toEqual([]);
  });
});
