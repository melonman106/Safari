import { isLocal, isPublic } from "@cryosleep/wisp/server";
import { handle as handleWisp } from "@cryosleep/wisp/workers";

// The web proxy needs standard web ports. Other services are not relayed.
const WEB_PORTS = new Set([80, 443, 8080, 8443]);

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

function targetAllowed(target) {
  if (target.type !== "tcp") return false;
  if (!WEB_PORTS.has(target.port)) return false;

  const host = normalizeHost(target.host);
  if (!host) return false;
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    return false;
  }
  if (isLocal(host)) return false;
  return isPublic(host) !== false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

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
