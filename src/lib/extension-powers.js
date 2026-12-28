// Extra browser powers for extensions that change how pages behave.
//
// ChemicalJS implements most of the chrome.* APIs, but a few capabilities that
// extensions use to change a page's output are still stubbed out there:
//
// - chrome.tabCapture (volume boosters, tab audio recorders)
// - navigator.mediaDevices.getUserMedia with chromeMediaSource "tab" inside
//   extension pages (the second half of tabCapture)
//
// This module installs working versions on the live extension engine:
// tab capture returns a real MediaStream built from the tab's media elements,
// offscreen documents consume it through getUserMedia, and tabs report
// `audible` so extensions can list and target tabs that play sound.

import {
  capturedTabIds,
  createTabStream,
  isTabAudible,
  releaseAllTabAudio,
  releaseContextStreams,
  resolveTabStream,
  resumeTabAudio,
} from "./tab-audio.js";

const installedEngines = new WeakSet();
const preparedContexts = new WeakSet();
const liveAudioContexts = new Set();

function findTabId(engine, options) {
  const opts = options && typeof options === "object" ? options : {};
  if (typeof opts.targetTabId === "number") return opts.targetTabId;
  // Only consumerTabId is given: Chrome captures the active tab.
  const active = engine.host?.getActiveTabId?.() ?? engine.activeTabId ?? null;
  return typeof active === "number" ? active : null;
}

function chromeStyle(ctx, impl) {
  return function (...args) {
    let callback = null;
    if (args.length && typeof args[args.length - 1] === "function") callback = args.pop();
    while (args.length && args[args.length - 1] === undefined) args.pop();
    let promise;
    try {
      promise = Promise.resolve(impl(...args));
    } catch (error) {
      promise = Promise.reject(error);
    }
    if (callback) {
      promise.then(
        (value) => {
          try {
            callback(value);
          } catch (error) {
            console.error(error);
          }
        },
        (error) => {
          try {
            ctx.lastError = { message: String(error?.message ?? error) };
          } catch {
            // Context is gone.
          }
          try {
            callback(undefined);
          } catch {
            // Extension callback threw.
          }
        },
      );
      return undefined;
    }
    return promise;
  };
}

function requireTabCapture(ctx) {
  if (!ctx.ext?.grantedPermissions?.has?.("tabCapture")) {
    throw new Error("The 'tabCapture' permission is required.");
  }
}

function buildTabCapture(engine, ctx) {
  const previous = ctx.chrome?.tabCapture || {};
  const api = {
    getMediaStreamId: chromeStyle(ctx, (options) => {
      requireTabCapture(ctx);
      return createTabStream(engine, ctx, findTabId(engine, options));
    }),
    capture: chromeStyle(ctx, (options) => {
      requireTabCapture(ctx);
      const opts = options && typeof options === "object" ? options : {};
      if (opts.video && opts.audio === false) {
        throw new Error("Video tab capture is not supported.");
      }
      const streamId = createTabStream(engine, ctx, findTabId(engine, opts));
      const stream = resolveTabStream(streamId, ctx.ext.id, ctx.window);
      if (!stream) throw new Error("Unable to capture tab audio.");
      return stream;
    }),
    getCapturedTabs: chromeStyle(ctx, () => {
      const records = capturedTabIds(ctx.ext.id).map((tabId) => ({
        tabId,
        status: "active",
        fullscreen: false,
      }));
      return records;
    }),
    onStatusChanged: previous.onStatusChanged,
  };
  api.__safariTabCapture = true;
  return api;
}

function tabCaptureRequest(constraints) {
  if (!constraints || typeof constraints !== "object") return null;
  const audio = constraints.audio;
  const video = constraints.video;
  const audioMandatory = audio && typeof audio === "object" ? audio.mandatory : null;
  const videoMandatory = video && typeof video === "object" ? video.mandatory : null;
  const source = audioMandatory?.chromeMediaSource ?? videoMandatory?.chromeMediaSource;
  if (source !== "tab") return null;
  const candidate =
    audioMandatory?.chromeMediaSourceId ?? videoMandatory?.chromeMediaSourceId ?? null;
  return { streamId: typeof candidate === "string" ? candidate : null };
}

function patchGetUserMedia(engine, ctx) {
  let mediaDevices = null;
  try {
    mediaDevices = ctx.window?.navigator?.mediaDevices;
  } catch {
    return;
  }
  if (!mediaDevices || mediaDevices.getUserMedia?.__safariTabCapture) return;
  const native =
    typeof mediaDevices.getUserMedia === "function"
      ? mediaDevices.getUserMedia.bind(mediaDevices)
      : null;
  const wrapped = function (constraints) {
    const request = tabCaptureRequest(constraints);
    if (!request) {
      if (native) return native(constraints);
      return Promise.reject(
        new DOMException("getUserMedia is not available.", "NotSupportedError"),
      );
    }
    if (!ctx.ext?.grantedPermissions?.has?.("tabCapture")) {
      return Promise.reject(
        new DOMException("The 'tabCapture' permission is required.", "NotAllowedError"),
      );
    }
    let stream = null;
    try {
      if (request.streamId) {
        stream = resolveTabStream(request.streamId, ctx.ext.id, ctx.window);
      } else {
        const streamId = createTabStream(engine, ctx, findTabId(engine));
        stream = resolveTabStream(streamId, ctx.ext.id, ctx.window);
      }
    } catch {
      stream = null;
    }
    if (!stream) {
      return Promise.reject(
        new DOMException("Invalid tab capture stream id.", "NotAllowedError"),
      );
    }
    return Promise.resolve(stream);
  };
  wrapped.__safariTabCapture = true;
  try {
    Object.defineProperty(mediaDevices, "getUserMedia", {
      value: wrapped,
      configurable: true,
      writable: true,
      enumerable: true,
    });
  } catch {
    try {
      mediaDevices.getUserMedia = wrapped;
    } catch {
      // Leave the native method in place.
    }
  }
}

function patchAudioContext(ctx) {
  let Native = null;
  try {
    Native = ctx.window?.AudioContext;
  } catch {
    return;
  }
  if (!Native || Native.__safariTabResume) return;
  const Wrapped = function (...args) {
    const context = new Native(...args);
    try {
      if (context.state === "suspended") {
        liveAudioContexts.add(context);
        context.addEventListener?.("statechange", () => {
          if (context.state !== "suspended") liveAudioContexts.delete(context);
        });
        void context.resume().catch(() => {});
      }
    } catch {
      // Ignore; the next user gesture retries the resume.
    }
    return context;
  };
  Wrapped.prototype = Native.prototype;
  try {
    Object.setPrototypeOf(Wrapped, Native);
  } catch {
    // Not critical.
  }
  Wrapped.__safariTabResume = true;
  try {
    Object.defineProperty(ctx.window, "AudioContext", {
      value: Wrapped,
      configurable: true,
      writable: true,
    });
  } catch {
    try {
      ctx.window.AudioContext = Wrapped;
    } catch {
      // Leave the native constructor in place.
    }
  }
}

function resumeAudio() {
  for (const context of [...liveAudioContexts]) {
    try {
      if (context.state === "closed") {
        liveAudioContexts.delete(context);
      } else if (context.state === "suspended") {
        void context.resume().catch(() => {});
      }
    } catch {
      liveAudioContexts.delete(context);
    }
  }
  resumeTabAudio();
}

function augmentContext(engine, ctx) {
  if (!ctx || ctx.kind === "content") return;
  const chrome = ctx.chrome;
  if (!chrome || !ctx.ext) return;

  if (
    ctx.ext.grantedPermissions?.has?.("tabCapture") &&
    chrome.tabCapture &&
    chrome.tabCapture.__safariTabCapture !== true
  ) {
    chrome.tabCapture = buildTabCapture(engine, ctx);
  }

  if (!preparedContexts.has(ctx)) {
    preparedContexts.add(ctx);
    patchGetUserMedia(engine, ctx);
    patchAudioContext(ctx);
    try {
      ctx.window.addEventListener("pointerdown", resumeAudio, true);
      ctx.window.addEventListener("pointerup", resumeAudio, true);
      ctx.window.addEventListener("keydown", resumeAudio, true);
    } catch {
      // Context window is gone.
    }
    if (Array.isArray(ctx.cleanup)) {
      ctx.cleanup.push(() => releaseContextStreams(ctx));
    }
    if (ctx.kind === "offscreen") {
      try {
        ctx.window.addEventListener(
          "pagehide",
          () => releaseContextStreams(ctx),
          { once: true },
        );
      } catch {
        // Ignore.
      }
    }
  }
}

function augmentAll(engine) {
  try {
    for (const ctx of [...(engine.registry?.contexts ?? [])]) {
      augmentContext(engine, ctx);
    }
  } catch (error) {
    console.warn("[safari] could not enable extension tab capture", error);
  }
}

export function installExtensionPowers(engine) {
  if (!engine || installedEngines.has(engine)) return () => {};
  installedEngines.add(engine);

  // 1. Tabs report `audible` (and keep all other host tab fields).
  const originalTabInfo =
    typeof engine.tabInfo === "function" ? engine.tabInfo.bind(engine) : null;
  if (originalTabInfo) {
    engine.tabInfo = (tabId) => {
      const info = originalTabInfo(tabId);
      if (!info) return info;
      try {
        info.audible = isTabAudible(engine, tabId);
      } catch {
        info.audible = false;
      }
      return info;
    };
  }

  // 2. Patch every extension page context now and every later one as it is
  // created (chrome is assigned right after createContext returns).
  const registry = engine.registry;
  if (registry && typeof registry.createContext === "function") {
    const originalCreate = registry.createContext.bind(registry);
    registry.createContext = (init) => {
      const ctx = originalCreate(init);
      let chrome = null;
      Object.defineProperty(ctx, "chrome", {
        configurable: true,
        enumerable: true,
        get() {
          return chrome;
        },
        set(value) {
          chrome = value;
          try {
            augmentContext(engine, ctx);
          } catch (error) {
            console.warn("[safari] could not enable extension tab capture", error);
          }
        },
      });
      return ctx;
    };
  }
  if (typeof engine.refreshApis === "function") {
    const originalRefresh = engine.refreshApis.bind(engine);
    engine.refreshApis = (ext) => {
      originalRefresh(ext);
      try {
        for (const ctx of registry?.contextsOf?.(ext.id) ?? []) {
          augmentContext(engine, ctx);
        }
      } catch {
        // Ignore.
      }
    };
  }
  augmentAll(engine);

  // 3. A click anywhere in the browser unlocks audio in extension pages that
  // created their AudioContext before any gesture reached them.
  window.addEventListener("pointerdown", resumeAudio, true);
  window.addEventListener("pointerup", resumeAudio, true);
  window.addEventListener("keydown", resumeAudio, true);

  return () => {
    window.removeEventListener("pointerdown", resumeAudio, true);
    window.removeEventListener("pointerup", resumeAudio, true);
    window.removeEventListener("keydown", resumeAudio, true);
    releaseAllTabAudio();
  };
}
