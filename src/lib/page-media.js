// Keeps track of media elements that a page plays without leaving them in the
// DOM, such as `new Audio(url).play()` soundboards and players inside shadow
// roots. The tab audio capture in tab-audio.js merges this list with the DOM's
// <audio>/<video> elements so those players can be boosted and reported as
// audible too.

const registries = new WeakMap(); // Document -> Set<HTMLMediaElement>

export function trackPageMedia(win) {
  if (!win) return;
  let doc = null;
  try {
    doc = win.document;
  } catch {
    return;
  }
  if (!doc || registries.has(doc)) return;
  const played = new Set();
  registries.set(doc, played);

  try {
    const proto = win.HTMLMediaElement?.prototype;
    const nativePlay = proto?.play;
    if (typeof nativePlay !== "function" || nativePlay.__safariTracked) return;
    const play = function (...args) {
      try {
        if (this && this.nodeType === 1) played.add(this);
      } catch {
        // Keep playing even if the element cannot be recorded.
      }
      return nativePlay.apply(this, args);
    };
    play.__safariTracked = true;
    Object.defineProperty(proto, "play", {
      value: play,
      configurable: true,
      writable: true,
      enumerable: false,
    });
  } catch {
    // Leave the page's media methods untouched.
  }
}

export function playedPageMedia(win) {
  try {
    const doc = win?.document;
    if (!doc) return [];
    const played = registries.get(doc);
    return played ? [...played] : [];
  } catch {
    return [];
  }
}
