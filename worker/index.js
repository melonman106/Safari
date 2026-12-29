import { isLocal, isPublic } from "@cryosleep/wisp/server";
import { handle as handleWisp } from "@cryosleep/wisp/workers";

// The web proxy needs standard web ports. Other services are not relayed.
const WEB_PORTS = new Set([80, 443, 8080, 8443]);
const FETCH_PATH = "/__safari/fetch";
const WS_PATH = "/__safari/ws";
const RELAY_VERSION = "fetch-v1";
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
const RESPONSE_SKIP = new Set([
  ...HOP_BY_HOP,
  "content-encoding",
  "content-length",
]);
// Some sites (Discord, for one) answer Worker subrequests with this 400.
const WORKER_BLOCK_PATTERN = /^\s*bad worker origin\s*$/i;
const BLOCK_BODY_LIMIT = 512;
// Discord blocks its /assets/ files when the request comes from a Worker, but
// serves the same files from its static hosts. Retry those requests there.
const DISCORD_STATIC_HOSTS = ["static.discord.com", "static-edge.discord.com"];
// Optional Workers VPC Network binding. Add a binding with this name to the
// Worker to send Discord requests through your Cloudflare Tunnel instead of
// Cloudflare's shared Worker fetch address. See the README.
const VPC_BINDING = "VPC_EGRESS";
// Only these hosts use the VPC tunnel. Other sites stay on Cloudflare fetch,
// so a public proxy cannot use the tunnel to reach its local network.
const VPC_HOSTS = [
  "discord.com",
  "discord.gg",
  "discordapp.com",
  "discordapp.net",
  "discord.media",
  "discordcdn.com",
  "discord.co",
  "dis.gd",
  "discordactivities.com",
  "discordsays.com",
  "discordpartygames.com",
  "discord-activities.com",
];
// Used by the /__safari/fetch?vpc=1 check to see if the tunnel answers.
const VPC_CHECK_URL = "https://discord.com/api/v9/gateway";
const VPC_CHECK_TIMEOUT_MS = 5000;

function isWispPath(pathname) {
  return pathname === "/wisp" || pathname.startsWith("/wisp/");
}

function originAllowed(request, url, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  if (origin === url.origin) return true;
  const allowed = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

function normalizeHost(host) {
  return String(host).toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

function isDiscordHost(host) {
  const name = normalizeHost(host);
  return VPC_HOSTS.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));
}

function vpcBinding(env) {
  const binding = env?.[VPC_BINDING];
  return binding && typeof binding.fetch === "function" ? binding : null;
}

async function vpcTunnelStatus(vpc) {
  if (!vpc) return "no VPC binding";
  try {
    const res = await vpc.fetch(VPC_CHECK_URL, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(VPC_CHECK_TIMEOUT_MS),
    });
    if (res.body) res.body.cancel().catch(() => {});
    return res.ok ? "connected" : `unexpected HTTP ${res.status}`;
  } catch {
    // The tunnel may be offline. Discord requests use the normal fetch then.
    return "not reachable; Discord uses Cloudflare fetch";
  }
}

function relayFetch(env, target, init) {
  const vpc = vpcBinding(env);
  if (vpc && isDiscordHost(target.hostname)) {
    return vpc.fetch(target.href, init).catch(() => {
      // If the tunnel is down, use the normal Worker fetch so Discord pages
      // still load. Sign-in is rate-limited again on that path.
      return fetch(target.href, init);
    });
  }
  return fetch(target.href, init);
}

function hostAllowed(host) {
  if (!host) return false;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    return false;
  }
  if (isLocal(host)) return false;
  return isPublic(host) !== false;
}

function targetAllowed(target) {
  if (target.type !== "tcp") return false;
  if (!WEB_PORTS.has(target.port)) return false;
  return hostAllowed(normalizeHost(target.host));
}

function canUseDiscordStatic(target, method) {
  // Only GET: a HEAD error has no body, so the Worker block cannot be detected.
  if (method !== "GET") return false;
  if (!isDiscordHost(target.hostname)) return false;
  return target.pathname.startsWith("/assets/");
}

async function fetchDiscordStatic(target, init) {
  for (const host of DISCORD_STATIC_HOSTS) {
    const fallbackUrl = new URL(target.href);
    fallbackUrl.protocol = "https:";
    fallbackUrl.hostname = host;
    fallbackUrl.port = "";
    try {
      const response = await fetch(fallbackUrl.href, init);
      if (response.ok) return response;
      try {
        await response.body?.cancel();
      } catch {}
    } catch {
      // Try the next static host.
    }
  }
  return null;
}

function webUrlAllowed(rawUrl) {
  let target;
  try {
    target = new URL(rawUrl);
  } catch {
    return null;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return null;
  if (target.username || target.password) return null;
  const port = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;
  if (!WEB_PORTS.has(port)) return null;
  if (!hostAllowed(normalizeHost(target.hostname))) return null;
  return target;
}

function encodeBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value) {
  const base64 = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function relayHeaders() {
  return {
    "x-safari-relay": RELAY_VERSION,
    "cache-control": "no-store",
  };
}

function relayError(message, status = 502) {
  return new Response(message, {
    status,
    headers: {
      ...relayHeaders(),
      "content-type": "text/plain; charset=utf-8",
    },
  });
}

async function handleFetchRelay(request, url, env) {
  if (request.method === "GET") {
    const vpc = vpcBinding(env);
    const lines = [`Safari fetch relay (${vpc ? "VPC binding for Discord hosts" : "Cloudflare fetch"})`];
    // The app polls the plain endpoint at boot (with ?probe=1), so only test
    // the tunnel when the page asks for it with ?vpc=1.
    const vpcParam = url.searchParams.get("vpc");
    if (vpcParam !== null && vpcParam !== "0" && vpcParam !== "false") {
      lines.push(`VPC tunnel: ${await vpcTunnelStatus(vpc)}`);
    }
    return new Response(`${lines.join("\n")}\n`, {
      headers: { ...relayHeaders(), "content-type": "text/plain; charset=utf-8" },
    });
  }
  if (request.method !== "POST" || request.headers.get("x-safari-proxy") !== RELAY_VERSION) {
    return relayError("Forbidden", 403);
  }
  if (!originAllowed(request, url, env)) {
    return relayError("Forbidden", 403);
  }

  let meta;
  try {
    meta = JSON.parse(decodeBase64Url(request.headers.get("x-safari-request")));
  } catch {
    return relayError("Invalid request.", 400);
  }
  if (!meta || typeof meta.url !== "string") return relayError("Invalid request.", 400);
  const target = webUrlAllowed(meta.url);
  if (!target) return relayError("This address is not allowed.", 403);

  const method = String(meta.method || "GET").toUpperCase();
  const upstreamHeaders = new Headers();
  for (const pair of Array.isArray(meta.headers) ? meta.headers : []) {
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
    try {
      upstreamHeaders.append(name, String(pair[1]));
    } catch {
      // Ignore header names or values that the runtime will not accept.
    }
  }

  const hasBody = method !== "GET" && method !== "HEAD";
  let body;
  if (hasBody) {
    const buffer = await request.arrayBuffer();
    body = buffer.byteLength ? buffer : undefined;
  }

  let upstream;
  try {
    upstream = await relayFetch(env, target, {
      method,
      headers: upstreamHeaders,
      body,
      redirect: "manual",
    });
  } catch {
    return relayError("Could not reach this website.");
  }

  // A few sites reject requests that come from a Cloudflare Worker. Read back
  // small plain-text errors so the browser can show a useful message instead
  // of a blank page when the site's scripts are blocked this way.
  let relayBody = upstream.body;
  let blocked = null;
  if (upstream.status >= 400 && upstream.status < 500) {
    const type = (upstream.headers.get("content-type") || "").toLowerCase();
    const lengthHeader = upstream.headers.get("content-length");
    const length = lengthHeader === null ? 0 : Number(lengthHeader);
    if (type.startsWith("text/plain") && Number.isFinite(length) && length <= BLOCK_BODY_LIMIT) {
      try {
        const text = await upstream.text();
        relayBody = text;
        if (text.length <= BLOCK_BODY_LIMIT && WORKER_BLOCK_PATTERN.test(text)) {
          blocked = "worker";
        }
      } catch {
        relayBody = null;
      }
    }
  }

  if (blocked === "worker" && canUseDiscordStatic(target, method)) {
    const fallback = await fetchDiscordStatic(target, {
      method,
      headers: upstreamHeaders,
      redirect: "manual",
    });
    if (fallback) {
      upstream = fallback;
      relayBody = upstream.body;
      blocked = null;
    }
  }

  const rawHeaders = [];
  for (const [key, value] of upstream.headers) {
    const lower = key.toLowerCase();
    if (lower === "set-cookie" || RESPONSE_SKIP.has(lower)) continue;
    rawHeaders.push([key, value]);
  }
  let cookies = [];
  try {
    cookies = upstream.headers.getSetCookie?.() ?? [];
  } catch {
    cookies = [];
  }
  if (cookies.length) {
    for (const cookie of cookies) rawHeaders.push(["set-cookie", cookie]);
  } else {
    const cookie = upstream.headers.get("set-cookie");
    if (cookie) rawHeaders.push(["set-cookie", cookie]);
  }

  let encoded;
  try {
    const metadata = {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: rawHeaders,
    };
    if (blocked) metadata.blocked = blocked;
    encoded = encodeBase64Url(JSON.stringify(metadata));
  } catch {
    return relayError("The website sent too much data.", 502);
  }

  return new Response(relayBody, {
    status: 200,
    headers: {
      ...relayHeaders(),
      "content-type": "application/octet-stream",
      "x-safari-response": encoded,
    },
  });
}

function sendJson(socket, value) {
  try {
    socket.send(JSON.stringify(value));
  } catch {}
}

function closeSocket(socket, code = 1000, reason = "") {
  try {
    socket.close(code, reason);
  } catch {
    try {
      socket.close();
    } catch {}
  }
}

function handleWebSocketRelay(request, url, env) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("This endpoint is a WebSocket relay.\n", { status: 426 });
  }
  if (!originAllowed(request, url, env)) {
    return new Response("Forbidden\n", { status: 403 });
  }

  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  bridgeWebSocket(server, env);
  return new Response(null, { status: 101, webSocket: client });
}

function bridgeWebSocket(client, env) {
  let upstream = null;
  let closed = false;
  let handshake = true;
  const pending = [];

  const fail = (message) => {
    if (closed) return;
    closed = true;
    sendJson(client, { type: "error", message });
    closeSocket(client, 1011);
    if (upstream) {
      try {
        upstream.close();
      } catch {}
    }
  };

  const onClientClose = () => {
    closed = true;
    if (upstream) {
      try {
        upstream.close();
      } catch {}
    }
  };

  client.addEventListener("message", (event) => {
    if (handshake) {
      if (typeof event.data !== "string") {
        fail("Invalid WebSocket handshake.");
        return;
      }
      let meta;
      try {
        meta = JSON.parse(event.data);
      } catch {
        fail("Invalid WebSocket handshake.");
        return;
      }
      if (meta?.type !== "connect") {
        fail("Invalid WebSocket handshake.");
        return;
      }
      handshake = false;
      openUpstream(meta);
      return;
    }
    if (closed) return;
    if (!upstream) {
      pending.push(event.data);
      return;
    }
    try {
      upstream.send(event.data);
    } catch {
      fail("Could not send WebSocket data.");
    }
  });
  client.addEventListener("close", onClientClose);
  client.addEventListener("error", onClientClose);

  async function openUpstream(meta) {
    let target;
    try {
      target = new URL(String(meta.url));
    } catch {
      fail("Invalid WebSocket URL.");
      return;
    }
    if (target.protocol !== "ws:" && target.protocol !== "wss:") {
      fail("Only WebSocket URLs are allowed.");
      return;
    }
    if (!hostAllowed(normalizeHost(target.hostname))) {
      fail("This address is not allowed.");
      return;
    }
    const port = target.port ? Number(target.port) : target.protocol === "wss:" ? 443 : 80;
    if (!WEB_PORTS.has(port)) {
      fail("This port is not allowed.");
      return;
    }

    const upstreamUrl = new URL(target.href);
    upstreamUrl.protocol = target.protocol === "wss:" ? "https:" : "http:";
    upstreamUrl.hash = "";

    const headers = new Headers();
    for (const pair of Array.isArray(meta.headers) ? meta.headers : []) {
      if (!Array.isArray(pair) || pair.length < 2) continue;
      const name = String(pair[0]);
      const key = name.toLowerCase();
      if (
        !key ||
        HOP_BY_HOP.has(key) ||
        key.startsWith("sec-websocket-") ||
        key === "host" ||
        key === "content-length"
      ) {
        continue;
      }
      try {
        headers.append(name, String(pair[1]));
      } catch {}
    }
    headers.set("Upgrade", "websocket");
    const protocols = Array.isArray(meta.protocols)
      ? meta.protocols.filter((value) => typeof value === "string" && value)
      : [];
    if (protocols.length) {
      try {
        headers.set("Sec-WebSocket-Protocol", protocols.join(", "));
      } catch {}
    }

    let response;
    try {
      response = await relayFetch(env, upstreamUrl, {
        method: "GET",
        headers,
        redirect: "manual",
      });
    } catch {
      fail("Could not connect to the WebSocket server.");
      return;
    }
    const socket = response.webSocket;
    if (!socket) {
      fail(`WebSocket upgrade failed (${response.status}).`);
      return;
    }
    if (closed) {
      try {
        socket.close();
      } catch {}
      return;
    }

    upstream = socket;
    upstream.accept();
    const protocol = response.headers.get("sec-websocket-protocol") || "";
    sendJson(client, { type: "open", protocol, extensions: "" });
    for (const item of pending.splice(0)) {
      try {
        upstream.send(item);
      } catch {}
    }

    upstream.addEventListener("message", (event) => {
      if (closed) return;
      try {
        client.send(event.data);
      } catch {}
    });
    upstream.addEventListener("close", (event) => {
      if (closed) return;
      closed = true;
      const code =
        event.code && event.code !== 1005 && event.code !== 1006 ? event.code : 1000;
      closeSocket(client, code, event.reason || "");
    });
    upstream.addEventListener("error", () => {
      if (closed) return;
      closed = true;
      closeSocket(client, 1011, "Upstream WebSocket error");
    });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === FETCH_PATH) return handleFetchRelay(request, url, env);
    if (url.pathname === WS_PATH) return handleWebSocketRelay(request, url, env);
    if (isWispPath(url.pathname)) {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("This endpoint is a WebSocket relay.\n", { status: 426 });
      }
      if (!originAllowed(request, url, env)) {
        return new Response("Forbidden\n", { status: 403 });
      }
      return handleWisp(request, {
        allow: targetAllowed,
        streams: 64,
        timeout: 10000,
        udp: false,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
