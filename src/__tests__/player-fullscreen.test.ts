import {
  activeFullscreenElement,
  enterPlayerFullscreen,
  leaveFullscreen,
  togglePlayerFullscreen,
} from "@/components/player/fullscreen";

/** jsdom no implementa la Fullscreen API: cada prueba define sólo lo que
 *  esa ruta necesita, como hace watch-theater.test.tsx. */
const mockFullscreenElement = (element: Element | null) => {
  Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => element });
};

const mockExitFullscreen = () => {
  const exit = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exit });
  return exit;
};

const mockWebkitFullscreen = (element: Element | null) => {
  Object.defineProperty(document, "webkitFullscreenElement", { configurable: true, get: () => element });
  const exit = jest.fn();
  Object.defineProperty(document, "webkitExitFullscreen", { configurable: true, value: exit });
  return exit;
};

const makeContainer = () => {
  const element = document.createElement("div");
  document.body.appendChild(element);
  return element;
};

const mockElementFullscreen = (element: HTMLElement, impl: () => void | Promise<void>) => {
  Object.defineProperty(element, "requestFullscreen", { configurable: true, value: jest.fn(impl) });
  return jest.mocked(element.requestFullscreen);
};

const makeVideo = () => {
  const video = document.createElement("video");
  video.setAttribute("playsinline", "");
  document.body.appendChild(video);
  return video;
};

const mockNativeFullscreen = (video: HTMLVideoElement, impl?: () => void) => {
  Object.defineProperty(video, "webkitEnterFullscreen", { configurable: true, value: jest.fn(impl) });
  return jest.mocked(video as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen;
};

const flush = () => Promise.resolve().then(() => Promise.resolve());

afterEach(() => {
  jest.restoreAllMocks();
  document.body.innerHTML = "";
  // Los mockeos de instance se caen solos con el DOM; los de document no.
  for (const key of ["fullscreenElement", "webkitFullscreenElement", "exitFullscreen", "webkitExitFullscreen"]) {
    const descriptor = Object.getOwnPropertyDescriptor(document, key);
    if (descriptor?.configurable) delete (document as unknown as Record<string, unknown>)[key];
  }
});

describe("activeFullscreenElement / leaveFullscreen", () => {
  it("prefiere el estándar y cae al prefijo de WebKit", () => {
    const element = makeContainer();
    mockFullscreenElement(element);
    expect(activeFullscreenElement()).toBe(element);

    mockFullscreenElement(null);
    mockWebkitFullscreen(element);
    expect(activeFullscreenElement()).toBe(element);

    mockWebkitFullscreen(null);
    expect(activeFullscreenElement()).toBeNull();
  });

  it("sale por el API estándar cuando hay elemento fullscreen", async () => {
    const exit = mockExitFullscreen();
    mockFullscreenElement(makeContainer());

    leaveFullscreen();
    await flush();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("sale por el prefijo de WebKit cuando sólo existe ese", () => {
    mockFullscreenElement(null);
    const webkitExit = mockWebkitFullscreen(makeContainer());

    leaveFullscreen();
    expect(webkitExit).toHaveBeenCalledTimes(1);
  });

  it("no hace nada (ni truena) sin fullscreen activo", () => {
    mockFullscreenElement(null);
    mockWebkitFullscreen(null);
    expect(() => leaveFullscreen()).not.toThrow();
  });
});

describe("enterPlayerFullscreen", () => {
  it("usa el API estándar del elemento cuando existe", async () => {
    const container = makeContainer();
    const enter = mockElementFullscreen(container, () => Promise.resolve());
    const video = makeVideo();
    const native = mockNativeFullscreen(video);

    enterPlayerFullscreen(container, video);
    await flush();

    expect(enter).toHaveBeenCalledTimes(1);
    expect(native).not.toHaveBeenCalled();
  });

  it("si el estándar rechaza (WebView/app in-app), cae al vídeo nativo", async () => {
    const container = makeContainer();
    mockElementFullscreen(container, () => Promise.reject(new Error("NotAllowedError")));
    const video = makeVideo();
    const native = mockNativeFullscreen(video);

    enterPlayerFullscreen(container, video);
    await flush();

    expect(native).toHaveBeenCalledTimes(1);
    expect(video.hasAttribute("playsinline")).toBe(true);
  });

  it("usa el requestFullscreen prefijado si el estándar no existe", async () => {
    const container = makeContainer();
    const webkit = jest.fn();
    Object.defineProperty(container, "webkitRequestFullscreen", { configurable: true, value: webkit });
    const video = makeVideo();
    const native = mockNativeFullscreen(video);

    enterPlayerFullscreen(container, video);
    await flush();

    expect(webkit).toHaveBeenCalledTimes(1);
    expect(native).not.toHaveBeenCalled();
  });

  it("si el prefijado también rechaza, sigue hasta el vídeo nativo", async () => {
    const container = makeContainer();
    Object.defineProperty(container, "webkitRequestFullscreen", {
      configurable: true,
      value: jest.fn(() => Promise.reject(new Error("denied"))),
    });
    const video = makeVideo();
    const native = mockNativeFullscreen(video);

    enterPlayerFullscreen(container, video);
    await flush();

    expect(native).toHaveBeenCalledTimes(1);
  });

  it("iPhone Safari: sin API de elemento entra por webkitEnterFullscreen", () => {
    const container = makeContainer();
    const video = makeVideo();
    const native = mockNativeFullscreen(video);

    enterPlayerFullscreen(container, video);

    expect(native).toHaveBeenCalledTimes(1);
    expect(video.hasAttribute("playsinline")).toBe(true);
  });

  it("si webkitEnterFullscreen lanza (sin metadatos), baja al hack de playsinline en iOS", () => {
    const originalUA = Object.getOwnPropertyDescriptor(window.navigator, "userAgent");
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
    });
    jest.useFakeTimers();
    try {
      const container = makeContainer();
      const video = makeVideo();
      mockNativeFullscreen(video, () => {
        throw new Error("InvalidStateError");
      });
      const play = jest.fn().mockResolvedValue(undefined);
      Object.defineProperty(video, "play", { configurable: true, value: play });

      enterPlayerFullscreen(container, video);

      expect(video.hasAttribute("playsinline")).toBe(false);
      expect(play).toHaveBeenCalledTimes(1);

      // El fullscreen nativo termina → playsinline vuelve.
      video.dispatchEvent(new Event("webkitendfullscreen"));
      expect(video.hasAttribute("playsinline")).toBe(true);
    } finally {
      jest.useRealTimers();
      if (originalUA) Object.defineProperty(window.navigator, "userAgent", originalUA);
      else delete (window.navigator as unknown as Record<string, unknown>).userAgent;
    }
  });

  it("sin iOS y sin API alguna no toca el vídeo", () => {
    const container = makeContainer();
    const video = makeVideo();
    const play = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(video, "play", { configurable: true, value: play });

    enterPlayerFullscreen(container, video);

    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(play).not.toHaveBeenCalled();
  });
});

describe("togglePlayerFullscreen", () => {
  it("si algo ya está en fullscreen, sale en vez de entrar", async () => {
    const exit = mockExitFullscreen();
    const container = makeContainer();
    const enter = mockElementFullscreen(container, () => Promise.resolve());
    mockFullscreenElement(makeContainer());

    togglePlayerFullscreen(container, makeVideo());
    await flush();

    expect(exit).toHaveBeenCalledTimes(1);
    expect(enter).not.toHaveBeenCalled();
  });

  it("con sólo el prefijo de WebKit activo también sale", () => {
    const exit = mockWebkitFullscreen(makeContainer());
    mockFullscreenElement(null);
    const container = makeContainer();
    const enter = mockElementFullscreen(container, () => Promise.resolve());

    togglePlayerFullscreen(container, makeVideo());

    expect(exit).toHaveBeenCalledTimes(1);
    expect(enter).not.toHaveBeenCalled();
  });

  it("sin fullscreen activo entra por la cadena normal", () => {
    mockFullscreenElement(null);
    mockWebkitFullscreen(null);
    const container = makeContainer();
    const enter = mockElementFullscreen(container, () => Promise.resolve());

    togglePlayerFullscreen(container, makeVideo());

    expect(enter).toHaveBeenCalledTimes(1);
  });
});
