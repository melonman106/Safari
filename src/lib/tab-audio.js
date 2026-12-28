// Tab audio capture support for extensions (chrome.tabCapture).
//
// Proxied tabs run as same-origin iframes inside the shell, so their <audio>
// and <video> elements can be routed through a Web Audio graph. A routed tab
// gets one MediaStream that stays live across navigations in that tab.
// Extensions that request a tab capture (volume boosters, for example) get a
// clone of that stream and play it through their own audio pipeline.
//
// While a consumer holds the stream, the tab's media elements only feed the
// extension (like Chrome tab capture, where the tab is muted at the source).
// When no live consumer remains, the elements go back to normal playback.

import { playedPageMedia } from "./page-media.js";

const routers = new Map(); // tabId -> TabAudioRouter
const tokens = new Map(); // streamId -> { extId, tabId, ctx, router }
const audibleCache = new Map(); // tabId -> { at, value }
const pendingContexts = new Set(); // router AudioContexts waiting for a gesture
let tokenSeq = 0;

const MAX_ROUTED_ELEMENTS = 256;

function tabWindowOf(engine, tabId) {
  try {
    return engine?.tabWindow?.(tabId) ?? null;
  } catch {
    return null;
  }
}

function collectWindows(win, out = [], seen = new Set(), depth = 0) {
  if (!win || depth > 4) return out;
  let doc = null;
  try {
    doc = win.document;
  } catch {
    return out;
  }
  if (!doc || seen.has(doc)) return out;
  seen.add(doc);
  out.push(win);
  let frames = [];
  try {
    frames = doc.querySelectorAll("iframe, frame");
  } catch {
    return out;
  }
  for (const frame of frames) {
    try {
      if (frame.contentWindow && frame.contentDocument) {
        collectWindows(frame.contentWindow, out, seen, depth + 1);
      }
    } catch {
      // Cross-origin child frame.
    }
  }
  return out;
}

function mediaInWindow(win) {
  let doc = null;
  try {
    doc = win.document;
  } catch {
    return [];
  }
  if (!doc) return [];
  const out = new Set();
  try {
    for (const el of doc.querySelectorAll("audio, video")) out.add(el);
  } catch {
    // Document has no usable DOM.
  }
  // Players that call play() while detached from the DOM or inside a shadow root.
  for (const el of playedPageMedia(win)) {
    try {
      if (el.ownerDocument === doc) out.add(el);
    } catch {
      // Element is gone.
    }
  }
  return [...out];
}

function documentIsAlive(doc) {
  try {
    return Boolean(doc && doc.defaultView && !doc.defaultView.closed && doc.defaultView.document === doc);
  } catch {
    return false;
  }
}

function elementDocumentIsAlive(el) {
  try {
    return Boolean(el && documentIsAlive(el.ownerDocument));
  } catch {
    return false;
  }
}

function elementIsAudible(el) {
  try {
    if (!el || el.paused || el.ended || el.readyState < 2) return false;
    if (el.muted || el.volume === 0) return false;
    if (el.tagName === "AUDIO") return true;
    if (el.audioTracks && el.audioTracks.length > 0) return true;
    if (typeof el.webkitAudioDecodedByteCount === "number") {
      return el.webkitAudioDecodedByteCount > 0;
    }
    if (typeof el.mozHasAudio === "boolean") return el.mozHasAudio;
    return false;
  } catch {
    return false;
  }
}

// True when the tab has media that is currently making sound. Chrome exposes
// this as the tab's `audible` flag, which extensions (like Volume Master) use
// to list tabs that can be boosted.
export function isTabAudible(engine, tabId) {
  const now = Date.now();
  const cached = audibleCache.get(tabId);
  if (cached && now - cached.at < 350) return cached.value;
  let value = false;
  try {
    const tracked = engine?.tabs?.get?.(tabId);
    if (!tracked?.muted) {
      const win = tabWindowOf(engine, tabId);
      for (const frameWin of collectWindows(win)) {
        if (mediaInWindow(frameWin).some(elementIsAudible)) {
          value = true;
          break;
        }
      }
    }
  } catch {
    value = false;
  }
  audibleCache.set(tabId, { at: now, value });
  return value;
}

class TabAudioRouter {
  constructor(engine, tabId) {
    this.engine = engine;
    this.tabId = tabId;
    this.ctx = null;
    this.destination = null;
    this.stream = null;
    this.nodes = new Map(); // media element -> MediaElementAudioSourceNode
    this.skipped = new WeakSet(); // elements that cannot be bound to Web Audio
    this.tokens = new Set(); // stream ids owned by a caller
    this.claimed = new Set(); // stream ids actually handed to a consumer
    this.handles = new Map(); // stream id -> cloned tracks given to its consumer
    this.observers = new Map(); // Document -> MutationObserver
    this.timer = null;
    this.pollMs = 0;
    this.scanTimer = null;
    this.alive = true;
  }

  get capturing() {
    return this.claimed.size > 0;
  }

  ensureAudio() {
    if (this.ctx && this.ctx.state !== "closed") return;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) throw new Error("AudioContext is not available.");
    this.ctx = new Ctor({ latencyHint: "playback" });
    this.nodes = new Map(); // old nodes died with the old context
    this.newDestination();
    this.resume();
    if (this.ctx.state === "suspended") {
      pendingContexts.add(this.ctx);
      try {
        this.ctx.addEventListener("statechange", () => {
          if (this.ctx?.state !== "suspended") pendingContexts.delete(this.ctx);
        });
      } catch {
        // Ignore.
      }
    }
  }

  newDestination() {
    try {
      for (const track of this.stream?.getTracks?.() ?? []) track.stop();
    } catch {
      // Old stream is already gone.
    }
    this.destination = this.ctx.createMediaStreamDestination();
    this.stream = this.destination.stream;
  }

  // Makes sure the destination stream still has a live audio track (a
  // consumer can stop its track, and a cloned track keeps the original live).
  liveDestination() {
    const live = this.stream?.getAudioTracks?.().some((track) => track.readyState === "live");
    if (live) return false;
    this.newDestination();
    return true;
  }

  resume() {
    try {
      if (this.ctx && this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Autoplay policy can keep the context suspended until the next gesture.
    }
  }

  poll(ms) {
    if (this.pollMs === ms && this.timer) return;
    clearInterval(this.timer);
    this.pollMs = ms;
    this.timer = setInterval(() => this.scan(), ms);
  }

  acquire(tokenId, claimed = false) {
    this.tokens.add(tokenId);
    if (claimed) this.claimed.add(tokenId);
    this.ensureAudio();
    this.liveDestination();
    this.resume();
    this.poll(900);
    this.routeAll();
    this.scan();
  }

  release(tokenId) {
    this.tokens.delete(tokenId);
    this.claimed.delete(tokenId);
    this.stopHandles(tokenId);
    if (!this.alive) return;
    if (this.capturing) return;
    // Nothing listens to the capture stream anymore: send the media back to
    // direct playback and slow down scanning (only to notice tab close).
    this.routeAll();
    this.dropObservers();
    this.poll(5000);
  }

  stopHandles(tokenId) {
    const tracks = this.handles.get(tokenId);
    if (!tracks) return;
    this.handles.delete(tokenId);
    for (const track of tracks) {
      try {
        track.stop();
      } catch {
        // Already stopped.
      }
    }
  }

  // Consumers that stop their track (local stop() fires no "ended" event) are
  // dropped here, so the tab never stays muted with nobody listening.
  pruneStoppedConsumers() {
    if (!this.claimed.size) return;
    let changed = false;
    for (const tokenId of [...this.claimed]) {
      const tracks = this.handles.get(tokenId);
      if (!tracks || !tracks.length) continue;
      if (tracks.every((track) => track.readyState === "ended")) {
        this.claimed.delete(tokenId);
        this.handles.delete(tokenId);
        changed = true;
      }
    }
    if (changed && !this.capturing) {
      this.routeAll();
      this.dropObservers();
      this.poll(5000);
    }
  }

  dropObservers() {
    for (const observer of this.observers.values()) {
      try {
        observer.disconnect();
      } catch {}
    }
    this.observers.clear();
  }

  routeNode(node) {
    try {
      node.disconnect();
    } catch {
      // Not connected yet.
    }
    try {
      node.connect(this.capturing ? this.destination : this.ctx.destination);
    } catch {
      // Destination went away with the context.
    }
  }

  routeAll() {
    if (!this.ctx || this.ctx.state === "closed") return;
    for (const node of this.nodes.values()) this.routeNode(node);
  }

  attach(el) {
    if (!this.alive || !el || this.nodes.has(el) || this.skipped.has(el)) return;
    // Detached elements are allowed: pages play `new Audio(url)` without
    // adding it to the DOM. Only the owning document has to be alive.
    if (!elementDocumentIsAlive(el)) return;
    if (this.nodes.size >= MAX_ROUTED_ELEMENTS) return;
    if (!this.ctx || this.ctx.state === "closed") return;
    try {
      const node = this.ctx.createMediaElementSource(el);
      this.nodes.set(el, node);
      this.routeNode(node);
    } catch {
      // Already bound to another audio graph, or not a usable media element.
      this.skipped.add(el);
    }
  }

  observe(doc) {
    if (!this.capturing || this.observers.has(doc) || !doc?.documentElement) return;
    try {
      const observer = new MutationObserver(() => this.queueScan());
      observer.observe(doc.documentElement, { childList: true, subtree: true });
      this.observers.set(doc, observer);
    } catch {
      // Document is gone.
    }
  }

  queueScan() {
    if (this.scanTimer || !this.alive) return;
    this.scanTimer = setTimeout(() => {
      this.scanTimer = null;
      this.scan();
    }, 120);
  }

  scan() {
    if (!this.alive) return;
    const tab = this.engine?.tabs?.get?.(this.tabId);
    if (!tab) {
      destroyRouter(this.tabId);
      return;
    }
    this.pruneStoppedConsumers();
    const element = tab.element;
    if (!element || !element.isConnected) return; // Not mounted yet.
    let win = null;
    try {
      win = element.contentWindow;
    } catch {
      return;
    }
    if (!win) return;
    if (this.ctx && this.capturing && this.liveDestination()) this.routeAll();
    for (const frameWin of collectWindows(win)) {
      let doc = null;
      try {
        doc = frameWin.document;
      } catch {
        continue;
      }
      if (!doc || !this.capturing) continue;
      this.observe(doc);
      for (const el of mediaInWindow(frameWin)) this.attach(el);
    }
    // Drop observers and sources for documents that went away (navigation,
    // closed tab). Detached elements in a live document stay routed so they
    // keep working if the page puts them back in the DOM.
    for (const doc of [...this.observers.keys()]) {
      if (!documentIsAlive(doc)) {
        try {
          this.observers.get(doc)?.disconnect();
        } catch {}
        this.observers.delete(doc);
      }
    }
    for (const [el, node] of [...this.nodes]) {
      if (!elementDocumentIsAlive(el)) {
        try {
          node.disconnect();
        } catch {}
        this.nodes.delete(el);
      }
    }
  }

  cloneStream(win, tokenId) {
    this.liveDestination();
    const tracks = [];
    const originals = this.stream?.getAudioTracks?.() ?? [];
    for (const track of originals) {
      if (track.readyState !== "live") continue;
      try {
        const cloned = track.clone();
        tracks.push(cloned);
        let set = this.handles.get(tokenId);
        if (!set) {
          set = new Set();
          this.handles.set(tokenId, set);
        }
        set.add(cloned);
      } catch {
        tracks.push(track);
      }
    }
    if (!tracks.length) return null;
    try {
      return new win.MediaStream(tracks);
    } catch {
      try {
        return new MediaStream(tracks);
      } catch {
        return null;
      }
    }
  }

  destroy() {
    if (!this.alive) return;
    this.alive = false;
    clearInterval(this.timer);
    clearTimeout(this.scanTimer);
    this.dropObservers();
    for (const tokenId of [...this.handles.keys()]) this.stopHandles(tokenId);
    this.handles.clear();
    for (const node of this.nodes.values()) {
      try {
        node.disconnect();
      } catch {}
    }
    this.nodes.clear();
    try {
      for (const track of this.stream?.getTracks?.() ?? []) track.stop();
    } catch {}
    try {
      if (this.ctx) {
        pendingContexts.delete(this.ctx);
        if (this.ctx.state !== "closed") void this.ctx.close();
      }
    } catch {}
    this.ctx = null;
    this.stream = null;
  }
}

function getRouter(engine, tabId) {
  let router = routers.get(tabId);
  if (!router || !router.alive) {
    router = new TabAudioRouter(engine, tabId);
    routers.set(tabId, router);
  }
  return router;
}

function destroyRouter(tabId) {
  const router = routers.get(tabId);
  if (!router) return;
  routers.delete(tabId);
  for (const [id, rec] of [...tokens]) {
    if (rec.tabId === tabId) tokens.delete(id);
  }
  router.destroy();
}

export function createTabStream(engine, ctx, tabId) {
  if (tabId === null || tabId === undefined) throw new Error("No tab to capture.");
  if (!engine?.tabs?.has?.(tabId)) throw new Error(`No tab with id: ${tabId}.`);
  const router = getRouter(engine, tabId);
  router.ensureAudio();
  const streamId = `safari-tab-${++tokenSeq}-${Math.random().toString(36).slice(2, 10)}`;
  tokens.set(streamId, { extId: ctx.ext.id, tabId, ctx, router });
  router.acquire(streamId, false);
  return streamId;
}

export function resolveTabStream(streamId, extId, win) {
  const rec = tokens.get(streamId);
  if (!rec || rec.extId !== extId) return null;
  const router = routers.get(rec.tabId);
  if (!router || !router.alive) return null;
  router.acquire(streamId, true);
  const stream = router.cloneStream(win || window, streamId);
  if (!stream || !stream.getAudioTracks().some((track) => track.readyState === "live")) {
    return null;
  }
  return stream;
}

export function capturedTabIds(extId) {
  const ids = new Set();
  for (const rec of tokens.values()) {
    if (rec.extId === extId) ids.add(rec.tabId);
  }
  return [...ids];
}

function releaseToken(tokenId) {
  const rec = tokens.get(tokenId);
  if (!rec) return;
  tokens.delete(tokenId);
  const router = routers.get(rec.tabId);
  if (router) router.release(tokenId);
}

export function releaseContextStreams(ctx) {
  if (!ctx) return;
  const extId = ctx.ext?.id;
  for (const [id, rec] of [...tokens]) {
    if (rec.ctx === ctx || (extId && rec.extId === extId && ctx.kind === "offscreen")) {
      releaseToken(id);
    }
  }
}

export function resumeTabAudio() {
  for (const context of [...pendingContexts]) {
    try {
      if (context.state === "closed" || context.state === "running") {
        pendingContexts.delete(context);
      } else if (context.state === "suspended") {
        void context.resume().catch(() => {});
      }
    } catch {
      pendingContexts.delete(context);
    }
  }
  for (const router of routers.values()) router.resume();
}

export function releaseAllTabAudio() {
  for (const tabId of [...routers.keys()]) destroyRouter(tabId);
  tokens.clear();
  audibleCache.clear();
}
