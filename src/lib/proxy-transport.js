const FETCH_RELAY = "/__safari/fetch";
const WS_RELAY = "/__safari/ws";
const RELAY_VERSION = "fetch-v1";
const BLOCKED_EVENT = "safari-proxy-blocked";
const SIGN_IN_BLOCKED_EVENT = "safari-signin-blocked";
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

function dispatchToShell(type, detail) {
  if (typeof window === "undefined") return;
  // Proxied pages run in frames, so tell the top window (the Safari shell)
  // instead of only the frame that saw the event.
  let view = window;
  try {
    if (window.top && window.top !== window && window.top.document) view = window.top;
  } catch {
    view = window;
  }
  const EventType = view.CustomEvent || globalThis.CustomEvent;
  if (typeof EventType !== "function") return;
  view.dispatchEvent(new EventType(type, { detail }));
}

function parseUrl(target) {
  try {
    const url = new URL(target);
    return { host: url.hostname.toLowerCase(), pathname: url.pathname };
  } catch {
    return null;
  }
}

function reportBlockedSite(target, cause) {
  const parsed = parseUrl(target);
  if (!parsed?.host) return;
  dispatchToShell(BLOCKED_EVENT, { url: target, host: parsed.host, cause });
}

// Discord rate-limits sign-in requests from Cloudflare Workers' shared
// address (HTTP 429, sometimes with Cloudflare error 1015). The login page
// ignores that reply for password sign-in, and the QR code login silently
// starts a new QR session, so tell the browser UI to show a message instead.
// Returns { host, flow } when `status` and `headers` look like that block.
function discordSignInBlock(target, status, headers) {
  if (status !== 429) return null;
  const parsed = parseUrl(target);
  if (!parsed) return null;
  if (parsed.host !== "discord.com" && !parsed.host.endsWith(".discord.com")) return null;
  let flow = "";
  if (/(^|\/)auth\/(login|register)(\/|$)/.test(parsed.pathname)) flow = "password";
  else if (/(^|\/)users\/@me\/remote-auth\/login(\/|$)/.test(parsed.pathname)) flow = "qr";
  if (!flow) return null;
  // Cloudflare answers with either a global JSON rate limit or an HTML 1015
  // block page; a normal per-route Discord rate limit has neither.
  const globalLimit = headerValue(headers, "x-ratelimit-global") === "true";
  const blockPage = headerValue(headers, "content-type").startsWith("text/html");
  return globalLimit || blockPage ? { host: parsed.host, flow } : null;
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

function headerValue(headers, name) {
  const wanted = name.toLowerCase();
  for (const pair of headers || []) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    if (String(pair[0]).toLowerCase() === wanted) return String(pair[1]).trim().toLowerCase();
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
    this.fallback = null;
    this.fallbackInit = null;
    this.fallbackReady = false;
    this.relay = false;
  }

  async ensureFallback() {
    if (this.fallbackReady) return true;
    if (!this.fallbackInit) {
      this.fallbackInit = (async () => {
        const { default: RealEpoxyTransport } = await import("@safari-proxy/epoxy-real");
        const fallback = new RealEpoxyTransport(this.options);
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
    if (this.relay) {
      this.ready = true;
      return;
    }
    this.fallbackReady = await this.ensureFallback();
    this.ready = this.fallbackReady;
    if (!this.ready) throw new Error("No proxy transport is available.");
  }

  async request(remote, method, body, headers, signal) {
    if (!this.relay) {
      if (!this.fallback) throw new Error("No proxy transport is available.");
      return this.fallback.request(remote, method, body, headers, signal);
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

    const status = Number(meta.status) || 200;
    const responseHeaders = Array.isArray(meta.headers) ? meta.headers : [];
    const blockedSignIn = discordSignInBlock(target, status, responseHeaders);
    if (blockedSignIn) dispatchToShell(SIGN_IN_BLOCKED_EVENT, { url: String(target), ...blockedSignIn });
    if (meta.blocked === "worker" && isPageNavigation(relayedHeaders)) {
      reportBlockedSite(target, meta.blocked);
    }

    return {
      body: res.body,
      headers: responseHeaders,
      status,
      statusText: typeof meta.statusText === "string" ? meta.statusText : "",
    };
  }

  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    if (!this.relay) {
      if (!this.fallback) {
        onerror("No proxy transport is available.");
        return [() => {}, () => {}];
      }
      return this.fallback.connect(
        url,
        protocols,
        requestHeaders,
        onopen,
        onmessage,
        onclose,
        onerror,
      );
    }
    return this.connectViaRelay(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror);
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
