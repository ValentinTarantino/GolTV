/* Scratch repro kept for debugging player state — `any` is intentional here. */
/* eslint-disable @typescript-eslint/no-explicit-any */

describe("repro0 prod debug", () => {
  it("captures player state and console", () => {
    const logs: string[] = [];
    cy.visit("https://goltv.stream/watch/1478740602?player=0", {
      onBeforeLoad(win) {
        const oe = win.console.error.bind(win.console);
        const ow = win.console.warn.bind(win.console);
        win.console.error = (...a: any[]) => { logs.push("E:" + a.map(String).join(" ").slice(0, 300)); oe(...a); };
        win.console.warn = (...a: any[]) => { const s = a.map(String).join(" "); if (/shaka|canales|error|fail/i.test(s)) logs.push("W:" + s.slice(0, 300)); ow(...a); };
        win.addEventListener("error", (e) => logs.push("WINERR:" + String((e as ErrorEvent).message)));
        win.addEventListener("unhandledrejection", (e) => logs.push("REJ:" + String((e as PromiseRejectionEvent).reason).slice(0, 300)));
      },
    });
    cy.wait(12000);
    cy.get("body").then(($b) => {
      const state = {
        url: (window.top as any)?.location?.href ?? "",
        text: $b.text().slice(0, 500),
        videos: [...document.querySelectorAll("video")].map((v) => ({
          src: (v.currentSrc || "").slice(0, 100),
          rs: v.readyState,
          paused: v.paused,
          err: (v.error as any)?.code,
        })),
        iframes: [...document.querySelectorAll("iframe")].map((f) => f.src.slice(0, 100)),
      };
      console.log("STATE>>>" + JSON.stringify(state));
      console.log("LOGS>>>" + logs.slice(0, 30).join("\n"));
    });
    cy.screenshot("repro0-prod", { capture: "fullPage" });
  });
});
