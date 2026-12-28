// Casting helpers for proxied pages.
//
// Proxied pages run in a same-origin iframe, so the shell can find their
// video and audio elements. Casting uses the browser's own device picker:
// the Remote Playback API (Chrome, Edge, Safari) and Safari's AirPlay picker.
// The browser connects to the TV or speaker; no Cast SDK or account is needed.

const mediaIds = new WeakMap();
let nextMediaId = 1;

export function mediaId(element) {
  let id = mediaIds.get(element);
  if (!id) {
    id = `media-${nextMediaId}`;
    nextMediaId += 1;
    mediaIds.set(element, id);
  }
  return id;
}

export function castingSupport() {
  if (typeof HTMLMediaElement === "undefined") {
    return { remote: false, airplay: false, supported: false };
  }
  let remote = false;
  let airplay = false;
  try {
    remote = "remote" in HTMLMediaElement.prototype;
  } catch {
    remote = false;
  }
  try {
    airplay =
      "webkitShowPlaybackTargetPicker" in HTMLMediaElement.prototype ||
      (typeof window !== "undefined" && "WebKitPlaybackTargetAvailabilityEvent" in window);
  } catch {
    airplay = false;
  }
  return { remote, airplay, supported: remote || airplay };
}

// Collect video and audio elements from a document, its same-origin frames,
// and (on a deep scan) its open shadow roots.
export function collectMedia(root, { deep = true } = {}) {
  const found = [];
  const seenDocs = new Set();
  const seenMedia = new Set();

  const visit = (doc) => {
    if (!doc || seenDocs.has(doc)) return;
    seenDocs.add(doc);
    let media = [];
    try {
      media = [...doc.querySelectorAll("video, audio")];
    } catch {
      return;
    }
    for (const element of media) {
      if (seenMedia.has(element)) continue;
      seenMedia.add(element);
      found.push(element);
    }
    let frames = [];
    try {
      frames = [...doc.querySelectorAll("iframe, frame")];
    } catch {
      frames = [];
    }
    for (const frame of frames) {
      try {
        const child = frame.contentDocument;
        if (child && child !== doc) visit(child);
      } catch {
        // A cross-origin child frame cannot be read.
      }
    }
    if (!deep) return;
    let all = [];
    try {
      all = doc.querySelectorAll("*");
    } catch {
      all = [];
    }
    for (const element of all) {
      if (element.shadowRoot) visit(element.shadowRoot);
    }
  };

  visit(root);
  return found;
}

export function playbackState(element) {
  try {
    const remoteState = element.remote?.state;
    if (remoteState === "connected" || remoteState === "connecting") return remoteState;
  } catch {
    // Remote playback is not readable on this element.
  }
  try {
    if (element.webkitCurrentPlaybackTargetIsWireless) return "connected";
  } catch {
    // AirPlay state is not readable on this element.
  }
  return "disconnected";
}

function classifyError(error) {
  const name = String(error?.name || "");
  const message = String(error?.message || "");
  if (name === "AbortError") return "aborted";
  if (name === "NotFoundError") return "no-devices";
  if (name === "NotAllowedError") {
    // The picker needs a click inside the frame that holds the media. A closed
    // picker also arrives as NotAllowedError, but with a different message.
    return /user gesture|activation/i.test(message) ? "blocked" : "dismissed";
  }
  if (name === "NotSupportedError") return "unsupported";
  if (name === "InvalidStateError") return "already";
  return "failed";
}

export async function startCast(element, { gestureDocument = null } = {}) {
  if (!element) return { ok: false, reason: "missing" };
  try {
    // User activation does not pass from a parent frame to a child frame, so a
    // player inside a child frame needs its own Cast or AirPlay control.
    if (gestureDocument && element.ownerDocument && element.ownerDocument !== gestureDocument) {
      return { ok: false, reason: "embedded" };
    }
  } catch {
    // Keep going when the owner document cannot be read.
  }
  const remote = element.remote;
  if (remote && typeof remote.prompt === "function") {
    try {
      await remote.prompt();
      return { ok: true, mode: "remote" };
    } catch (error) {
      return { ok: false, mode: "remote", reason: classifyError(error) };
    }
  }
  if (typeof element.webkitShowPlaybackTargetPicker === "function") {
    try {
      element.webkitShowPlaybackTargetPicker();
      return { ok: true, mode: "airplay" };
    } catch {
      return { ok: false, mode: "airplay", reason: "failed" };
    }
  }
  return { ok: false, reason: "unsupported" };
}

export function castErrorMessage(reason) {
  switch (reason) {
    case "no-devices":
      return "No cast devices found. Check that your TV or speaker is on the same Wi-Fi network.";
    case "blocked":
      return "The browser blocked the device picker. Click Cast again.";
    case "dismissed":
      return "The device picker closed. Select Cast to try again.";
    case "embedded":
      return "This player is inside an embedded frame. Use its own Cast or AirPlay button.";
    case "unsupported":
      return "This browser cannot cast. Use Chrome for Chromecast or Safari for AirPlay.";
    case "already":
      return "Casting is already on for this video. Use the browser's Cast or AirPlay control to change the device.";
    case "missing":
      return "That video is no longer on the page.";
    default:
      return "Casting could not start. Try again.";
  }
}

export function canCastElement(element) {
  if (!element) return false;
  if (element.remote && typeof element.remote.prompt === "function") return true;
  return typeof element.webkitShowPlaybackTargetPicker === "function";
}

export function formatDuration(seconds) {
  const value = Number(seconds);
  if (value === Infinity) return "Live";
  if (!Number.isFinite(value) || value <= 0) return "";
  const total = Math.round(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
}
