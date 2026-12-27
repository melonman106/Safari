import { isDiscordHost } from "./discord-hosts.js";

const FETCH_RELAY = "/__safari/fetch";
let customWispConfigured = false;

export function setCustomWisp(enabled) {
  customWispConfigured = Boolean(enabled);
}
const WS_RELAY = "/__safari/ws";
const RELAY_VERSION = "fetch-v1";
const BLOCKED_EVENT = "safari-proxy-blocked";
const WISP_FAILED_EVENT = "safari-wisp-failed";
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function encodeBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function bodyToArrayBuffer(body) {
  if (body == null) return null;
  if (body instanceof ArrayBuffer) return body;
  if (ArrayBuffer.isView(body)) {
    return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) return await body.arrayBuffer();
  if (typeof body === "string") return new TextEncoder().encode(body).buffer;
  if (typeof body.arrayBuffer === "function") return await body.arrayBuffer();
  return await new Response(body).arrayBuffer();
}

function reportBlockedSite(target, cause) {
  let host = "";
  try {
    host = new URL(target).hostname.toLowerCase();
  } catch {
    return;
  }
  if (!host || typeof window === "undefined") return;
  // Proxied pages run in frames, so tell the top window (the Safari shell)
  // about the block instead of only the frame that saw it.
  let view = window;
  try {
    if (window.top && window.top !== window && window.top.document) view = window.top;
  } catch {
    view = window;
  }
  const EventType = view.CustomEvent || globalThis.CustomEvent;
  if (typeof EventType !== "function") return;
  view.dispatchEvent(new EventType(BLOCKED_EVENT, { detail: { url: target, host, cause } }));
}

function reportWispFailure(target, cause) {
  let host = "";
  try {
    host = new URL(target).hostname.toLowerCase();
  } catch {
    return;
  }
  if (!host || typeof window === "undefined") return;
  let view = window;
  try {
    if (window.top && window.top !== window && window.top.document) view = window.top;
  } catch {
    view = window;
  }
  const EventType = view.CustomEvent || globalThis.CustomEvent;
  if (typeof EventType !== "function") return;
  view.dispatchEvent(new EventType(WISP_FAILED_EVENT, { detail: { url: target, host, cause } }));
}

async function hasRelay() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${FETCH_RELAY}?probe=1`, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "text/plain" },
      signal: controller.signal,
    });
    return res.ok && res.headers.get("x-safari-relay") === RELAY_VERSION;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function headerValue(headers, name, preserveCase = false) {
  const wanted = name.toLowerCase();
  for (const pair of headers || []) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    if (String(pair[0]).toLowerCase() === wanted) {
      const value = String(pair[1]).trim();
      return preserveCase ? value : value.toLowerCase();
    }
  }
  return "";
}

// Only a blocked page load should show the full-page block message. A site can
// block one of its own scripts or API calls from a Worker while the page still
// loads behind it.
function isPageNavigation(headers) {
  const mode = headerValue(headers, "sec-fetch-mode");
  const destination = headerValue(headers, "sec-fetch-dest");
  if (mode === "navigate") return !destination || destination === "document";
  if (mode) return false;
  if (destination) return destination === "document";
  return headerValue(headers, "accept").includes("text/html");
}

function filteredHeaders(headers) {
  const list = [];
  for (const pair of headers || []) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const name = String(pair[0]);
    const key = name.toLowerCase();
    if (
      !key ||
      HOP_BY_HOP.has(key) ||
      key === "host" ||
      key === "content-length" ||
      key === "accept-encoding"
    ) {
      continue;
    }
    list.push([name, String(pair[1])]);
  }
  return list;
}

/**
 * Proxy transport for the Safari proxy.
 *
 * On Cloudflare the site and Worker share an origin. HTTP(S) requests then use
 * the Worker's fetch() relay, which can reach sites that raw TCP sockets on
 * Workers cannot. WebSockets use a small bridge in the same Worker. Local dev
 * and Node servers fall back to the stock Epoxy/Wisp transport.
 */
export default class SafariProxyTransport {
  ready = false;

  constructor(options = {}) {
    this.options = options;
    this.wispUrl = typeof options?.wisp === "string" ? options.wisp : "";
    // A saved or build-time Wisp URL sends Discord traffic through Wisp even
    // when it shares this site's origin (for example, the Worker /wisp/ path).
    this.discordViaWisp = customWispConfigured;
    this.fallback = null;
    this.fallbackInit = null;
    this.fallbackReady = false;
    this.relay = false;
    // ChemicalJS fetches favicons and other data through transport.client.fetch.
    this.client = {
      fetch: (input, init) => this.clientFetch(input, init),
    };
  }

  async ensureFallback() {
    if (this.fallbackReady) return true;
    if (!this.fallbackInit) {
      this.fallbackInit = (async () => {
        const { default: RealEpoxyTransport } = await import("@safari-proxy/epoxy-real");
        const fallback = new RealEpoxyTransport({ ...this.options, wisp: this.wispUrl });
        await fallback.init();
        this.fallback = fallback;
        this.fallbackReady = true;
        return true;
      })().catch((error) => {
        console.warn("Wisp transport is not available.", error);
        return false;
      });
    }
    return this.fallbackInit;
  }

  async init() {
    this.relay = await hasRelay();
    // A Wisp server on another origin can carry Discord traffic when Workers
    // VPC is off. Without a relay, Wisp is the only transport for everything.
    if (!this.relay || this.discordViaWisp) {
      this.fallbackReady = await this.ensureFallback();
    }
    this.ready = this.relay || this.fallbackReady;
    if (!this.ready) throw new Error("No proxy transport is available.");
  }

  useWisp(remote) {
    if (!this.relay) return true;
    return this.discordViaWisp && isDiscordHost(remote?.hostname || "");
  }

  async request(remote, method, body, headers, signal) {
    if (this.useWisp(remote)) {
      const failPage = () => {
        if (isPageNavigation(headers)) reportWispFailure(remote.href, "wisp");
      };
      if (!this.fallbackReady && !(await this.ensureFallback())) {
        failPage();
        throw new Error("Wisp server is not available.");
      }
      if (!this.fallback) {
        failPage();
        throw new Error("Wisp server is not available.");
      }
      try {
        return await this.fallback.request(remote, method, body, headers, signal);
      } catch (error) {
        failPage();
        throw error;
      }
    }

    const target = String(remote?.href ?? remote);
    const upperMethod = String(method || "GET").toUpperCase();
    const relayedHeaders = filteredHeaders(headers);
    const hasBody = upperMethod !== "GET" && upperMethod !== "HEAD";
    let payload = null;
    if (hasBody) {
      try {
        payload = await bodyToArrayBuffer(body);
      } catch {
        payload = null;
      }
    }
    const metaHeader = encodeBase64Url(
      JSON.stringify({ url: target, method: upperMethod, headers: relayedHeaders }),
    );

    const res = await fetch(FETCH_RELAY, {
      method: "POST",
      cache: "no-store",
      headers: {
        "x-safari-proxy": RELAY_VERSION,
        "x-safari-request": metaHeader,
        ...(payload ? { "content-type": "application/octet-stream" } : {}),
      },
      body: payload,
      signal,
    });

    const relayError = res.headers.get("x-safari-error");
    if (
      relayError ||
      !res.ok ||
      res.headers.get("x-safari-relay") !== RELAY_VERSION
    ) {
      throw new Error(relayError || `The proxy relay returned ${res.status}.`);
    }

    let meta;
    try {
      meta = JSON.parse(decodeBase64Url(res.headers.get("x-safari-response") || ""));
    } catch {
      throw new Error("The proxy relay sent an invalid response.");
    }

    if (meta.blocked === "worker" && isPageNavigation(relayedHeaders)) {
      reportBlockedSite(target, meta.blocked);
    }

    return {
      body: res.body,
      headers: Array.isArray(meta.headers) ? meta.headers : [],
      status: Number(meta.status) || 200,
      statusText: typeof meta.statusText === "string" ? meta.statusText : "",
    };
  }

  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    let target;
    try {
      target = new URL(url?.href ?? url);
    } catch {
      onerror("Invalid WebSocket URL.");
      return [() => {}, () => {}];
    }
    if (this.useWisp(target)) {
      if (!this.fallbackReady || !this.fallback) {
        onerror("Wisp server is not available.");
        return [() => {}, () => {}];
      }
      return this.fallback.connect(
        target,
        protocols,
        requestHeaders,
        onopen,
        onmessage,
        onclose,
        onerror,
      );
    }
    if (!this.relay) {
      onerror("No proxy transport is available.");
      return [() => {}, () => {}];
    }
    return this.connectViaRelay(target, protocols, requestHeaders, onopen, onmessage, onclose, onerror);
  }

  async clientFetch(input, init = {}) {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
    let target;
    try {
      target = new URL(String(rawUrl), typeof location !== "undefined" ? location.href : undefined);
    } catch {
      throw new TypeError("Invalid URL");
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      throw new TypeError("Unsupported URL");
    }
    if (typeof location !== "undefined" && target.origin === location.origin) {
      return fetch(target.href, init);
    }

    let method = String(init.method || "GET").toUpperCase();
    let body = init.body ?? null;
    if (
      body != null &&
      typeof body !== "string" &&
      !(body instanceof ArrayBuffer) &&
      !ArrayBuffer.isView(body) &&
      typeof Blob !== "undefined" &&
      body instanceof Blob
    ) {
      body = await body.arrayBuffer();
    }
    const rawHeaders = [];
    try {
      new Headers(init.headers || undefined).forEach((value, key) => rawHeaders.push([key, value]));
    } catch {
      // Keep the request without the unreadable headers.
    }

    const redirect = init.redirect || "follow";
    const maxRedirects = redirect === "manual" ? 0 : 20;
    let res;
    for (let i = 0; ; i += 1) {
      res = await this.request(target, method, body, rawHeaders, init.signal);
      const status = Number(res?.status) || 0;
      const isRedirect = [301, 302, 303, 307, 308].includes(status);
      if (!isRedirect || redirect !== "follow") break;
      const location = headerValue(res.headers, "location", true);
      if (!location || i >= maxRedirects) throw new TypeError("Failed to fetch");
      if (res.body && typeof res.body.cancel === "function") {
        try {
          await res.body.cancel();
        } catch {}
      }
      let next;
      try {
        next = new URL(location, target.href);
      } catch {
        throw new TypeError("Failed to fetch");
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        throw new TypeError("Failed to fetch");
      }
      if (next.origin !== target.origin) {
        for (let j = rawHeaders.length - 1; j >= 0; j -= 1) {
          const key = String(rawHeaders[j][0]).toLowerCase();
          if (key === "authorization" || key === "cookie" || key === "proxy-authorization") {
            rawHeaders.splice(j, 1);
          }
        }
      }
      if (status === 303 || ((status === 301 || status === 302) && method === "POST")) {
        method = "GET";
        body = null;
        for (let j = rawHeaders.length - 1; j >= 0; j -= 1) {
          const key = String(rawHeaders[j][0]).toLowerCase();
          if (key === "content-type" || key === "content-length" || key === "transfer-encoding") {
            rawHeaders.splice(j, 1);
          }
        }
      }
      target = next;
    }

    const status = Number(res?.status);
    if (redirect === "error" && [301, 302, 303, 307, 308].includes(status)) {
      throw new TypeError("Failed to fetch");
    }
    const headers = new Headers();
    for (const pair of Array.isArray(res?.headers) ? res.headers : []) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const key = String(pair[0]);
      if (key.toLowerCase() === "set-cookie") continue;
      try {
        headers.append(key, String(pair[1]));
      } catch {
        // Skip header values the browser will not accept.
      }
    }
    const responseStatus = Number.isInteger(status) && status >= 200 && status <= 599 ? status : 200;
    const emptyBody =
      responseStatus === 204 || responseStatus === 205 || responseStatus === 304 || method === "HEAD";
    return new Response(emptyBody ? null : (res?.body ?? null), {
      status: responseStatus,
      statusText: typeof res?.statusText === "string" ? res.statusText : "",
      headers,
    });
  }

  connectViaRelay(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    let target;
    try {
      target = new URL(url?.href ?? url);
    } catch {
      onerror("Invalid WebSocket URL.");
      return [() => {}, () => {}];
    }
    if (target.protocol === "http:") target.protocol = "ws:";
    else if (target.protocol === "https:") target.protocol = "wss:";

    const socketUrl = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${WS_RELAY}`;
    let socket;
    try {
      socket = new WebSocket(socketUrl);
    } catch (error) {
      onerror(String(error?.message || error));
      return [() => {}, () => {}];
    }
    socket.binaryType = "arraybuffer";

    let opened = false;
    let closed = false;
    let openTimer;
    const queue = [];

    const headers = [];
    for (const pair of requestHeaders || []) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const name = String(pair[0]);
      const key = name.toLowerCase();
      if (
        key.startsWith("sec-websocket-") ||
        key === "host" ||
        HOP_BY_HOP.has(key)
      ) {
        continue;
      }
      headers.push([name, String(pair[1])]);
    }

    socket.onopen = () => {
      socket.send(
        JSON.stringify({
          type: "connect",
          url: target.href,
          protocols: Array.isArray(protocols) ? protocols : [],
          headers,
        }),
      );
      openTimer = setTimeout(() => {
        if (opened || closed) return;
        closed = true;
        try {
          socket.close();
        } catch {}
        onerror("The WebSocket connection timed out.");
      }, 20000);
    };

    socket.onmessage = (event) => {
      if (!opened) {
        let message;
        try {
          const text =
            typeof event.data === "string"
              ? event.data
              : new TextDecoder().decode(event.data);
          message = JSON.parse(text);
        } catch {
          return;
        }
        if (message.type === "open") {
          opened = true;
          clearTimeout(openTimer);
          onopen(message.protocol || "", message.extensions || "");
          for (const item of queue.splice(0)) {
            try {
              socket.send(item);
            } catch {}
          }
        } else if (message.type === "error") {
          closed = true;
          clearTimeout(openTimer);
          try {
            socket.close();
          } catch {}
          onerror(String(message.message || "The WebSocket connection failed."));
        }
        return;
      }
      onmessage(event.data);
    };

    socket.onclose = (event) => {
      clearTimeout(openTimer);
      if (closed) return;
      closed = true;
      if (opened) onclose(event.code || 1000, event.reason || "");
      else onerror(event.reason || "The WebSocket connection closed.");
    };

    socket.onerror = () => {
      if (closed || opened) return;
      closed = true;
      clearTimeout(openTimer);
      onerror("The WebSocket connection failed.");
    };

    return [
      (data) => {
        if (closed) return;
        if (opened && socket.readyState === WebSocket.OPEN) socket.send(data);
        else if (socket.readyState === WebSocket.OPEN) queue.push(data);
      },
      (code, reason) => {
        if (closed) return;
        closed = true;
        clearTimeout(openTimer);
        try {
          socket.close(1000, reason ? String(reason).slice(0, 100) : "");
        } catch {
          try {
            socket.close();
          } catch {}
        }
      },
    ];
  }
}
