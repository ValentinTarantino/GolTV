/**
 * @jest-environment node
 */
import { GET, POST } from "@/app/api/chat/route";

function makeGetRequest(url: string) {
  return new Request(url);
}

function makePostRequest(body: unknown) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/chat", () => {
  describe("GET", () => {
    it("returns 400 when matchId is missing", async () => {
      const req = makeGetRequest("http://localhost/api/chat");
      const res = await GET(req);
      expect(res.status).toBe(400);
    });

    it("returns empty messages for new match", async () => {
      const req = makeGetRequest("http://localhost/api/chat?matchId=12345");
      const res = await GET(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(Array.isArray(data.messages)).toBe(true);
      expect(typeof data.persistent).toBe("boolean");
    });

    it("returns messages after POST", async () => {
      const postReq = makePostRequest({ matchId: "11111", nick: "TestUser", text: "Hello!" });
      const postRes = await POST(postReq);
      const postData = await postRes.json();

      const getReq = makeGetRequest("http://localhost/api/chat?matchId=11111");
      const res = await GET(getReq);
      const data = await res.json();

      expect(data.messages.length).toBe(1);
      expect(data.messages[0].text).toBe("Hello!");
      expect(data.messages[0].nick).toBe("TestUser");
      expect(typeof postData.persistent).toBe("boolean");
    });

    it("returns chosen name and text colors to readers without a nickname", async () => {
      const res = await POST(makePostRequest({
        matchId: "44444", nick: "ColorFan", text: "Gol de mi equipo",
        nickColor: "#00ffff", textColor: "#ff8800",
      }));
      expect(res.status).toBe(200);
      const response = await GET(makeGetRequest("http://localhost/api/chat?matchId=44444"));
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=0, s-maxage=3");
      const { messages } = await response.json();
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({ nick: "ColorFan", nickColor: "#00ffff", textColor: "#ff8800" });
    });

    it("respects offset parameter", async () => {
      const postReq = makePostRequest({ matchId: "22222", nick: "User1", text: "Msg 1" });
      await POST(postReq);

      const futureOffset = Date.now() + 1000000;
      const getReq = makeGetRequest(`http://localhost/api/chat?matchId=22222&offset=${futureOffset}`);
      const res = await GET(getReq);
      const data = await res.json();

      expect(data.messages).toHaveLength(0);
    });
  });

  describe("POST", () => {
    it.each(["red", "#abc", "#gggggg", "url(https://example.com)", "#ffffff;display:none", "#000000", "#808080", "#888888", "#abcdef"])(
      "rejects unavailable color %s in either field", async color => {
        for (const field of ["nickColor", "textColor"]) {
          const response = await POST(makePostRequest({ matchId: "55555", nick: "ColorCheck", text: "Hi", [field]: color }));
          expect(response.status).toBe(400);
        }
      });
    it("returns 400 when fields are missing", async () => {
      const req = makePostRequest({});
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("returns 400 when matchId is missing", async () => {
      const req = makePostRequest({ nick: "User", text: "Hi" });
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("returns 400 for invalid nick", async () => {
      const req = makePostRequest({ matchId: "123", nick: "", text: "Hi" });
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("returns 400 for invalid message", async () => {
      const req = makePostRequest({ matchId: "123", nick: "User", text: "" });
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("sanitizes HTML tags in messages", async () => {
      const req = makePostRequest({ matchId: "33333", nick: "Hacker", text: "<script>alert('xss')</script>Goool!" });
      const res = await POST(req);
      expect(res.status).toBe(200);

      const getReq = makeGetRequest("http://localhost/api/chat?matchId=33333");
      const getRes = await GET(getReq);
      const data = await getRes.json();

      expect(data.messages[0].text).not.toContain("<script>");
      expect(data.messages[0].text).toContain("Goool!");
    });

    it("returns 400 for invalid matchId format", async () => {
      const req = makePostRequest({ matchId: "bad id!", nick: "User", text: "Hi" });
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("accepts a section slug as matchId", async () => {
      const req = makePostRequest({ matchId: "motor", nick: "MotorFan", text: "Hola motor" });
      const res = await POST(req);
      expect(res.status).toBe(200);

      const getReq = makeGetRequest("http://localhost/api/chat?matchId=motor");
      const getRes = await GET(getReq);
      const data = await getRes.json();
      expect(data.messages.some((m: { text: string }) => m.text === "Hola motor")).toBe(true);
    });

    it("returns 400 for invalid JSON body", async () => {
      const req = new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not json",
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("rejects an oversized replyTo payload", async () => {
      const req = makePostRequest({
        matchId: "66666", nick: "User", text: "Hi",
        replyTo: { id: "x", nick: "n", text: "y".repeat(501) },
      });
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("quotes the stored message, not the client-supplied replyTo", async () => {
      await POST(makePostRequest({ matchId: "77777", nick: "Original", text: "Mensaje real" }));
      const list = await (await GET(makeGetRequest("http://localhost/api/chat?matchId=77777"))).json();
      const originalId = list.messages[0].id;

      await POST(makePostRequest({
        matchId: "77777", nick: "Replier", text: "Respuesta",
        replyTo: { id: originalId, nick: "Impostor", text: "cita falsa" },
      }));

      const after = await (await GET(makeGetRequest("http://localhost/api/chat?matchId=77777"))).json();
      const reply = after.messages.find((m: { nick: string }) => m.nick === "Replier");
      expect(reply.replyTo.nick).toBe("Original");
      expect(reply.replyTo.text).toBe("Mensaje real");
    });

    it("drops replyTo when the quoted id does not exist", async () => {
      await POST(makePostRequest({
        matchId: "88888", nick: "User", text: "Hola",
        replyTo: { id: "no-existe", nick: "Fantasma", text: "nada" },
      }));
      const list = await (await GET(makeGetRequest("http://localhost/api/chat?matchId=88888"))).json();
      expect(list.messages[0].replyTo).toBeUndefined();
    });

    it("does not trust a forged admin session cookie", async () => {
      const req = new Request("http://localhost/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: "goltv_admin_session=authenticated",
        },
        body: JSON.stringify({ matchId: "99999", nick: "ForgedAdmin", text: "Hi" }),
      });
      const res = await POST(req);
      expect(res.status).toBe(200);
      const list = await (await GET(makeGetRequest("http://localhost/api/chat?matchId=99999"))).json();
      expect(list.messages[0].isAdmin).toBeFalsy();
    });
  });
});
