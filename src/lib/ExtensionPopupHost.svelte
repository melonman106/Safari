<script>
  // Popup host for Chrome extensions.
  //
  // It replaces the ChemicalJS popup host to measure popup pages correctly
  // when scrollbars take up space (Windows and Linux): the width is measured
  // with a tall frame, so a vertical scrollbar does not make the popup wider
  // than its content.
  import { flushSync, getContext } from "svelte";

  const ctx = getContext("chemical:extensions");

  const MIN_WIDTH = 160;
  const MIN_HEIGHT = 60;
  const MAX_WIDTH = 800;
  const MAX_HEIGHT = 600;
  const DEFAULT_WIDTH = 360;
  const DEFAULT_HEIGHT = 480;
  const GAP = 8;
  const EDGE = 8;

  let active = $state(null);
  let popupEl = $state();
  let bodyEl = $state();

  function anchorRect(anchor) {
    if (!anchor?.isConnected || typeof anchor.getBoundingClientRect !== "function") return null;
    const rect = anchor.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 ? rect : null;
  }

  function place(anchor, contentW, contentH, chrome) {
    const width = contentW + chrome.w;
    const height = contentH + chrome.h;
    const rect = anchorRect(anchor);
    if (!rect) {
      return `position:fixed;top:12px;right:12px;width:${width}px;height:${height}px;`;
    }
    const below = window.innerHeight - rect.bottom - GAP - EDGE;
    const above = rect.top - GAP - EDGE;
    const openAbove = below < height && above > below;
    const rawTop = openAbove
      ? rect.top - GAP - height
      : Math.min(rect.bottom + GAP, window.innerHeight - height - EDGE);
    const top = Math.round(Math.max(EDGE, rawTop));
    const left = Math.round(
      Math.max(EDGE, Math.min(rect.right - width, window.innerWidth - width - EDGE)),
    );
    const clampedHeight = Math.min(height, window.innerHeight - EDGE * 2);
    return `position:fixed;top:${top}px;left:${left}px;width:${width}px;height:${clampedHeight}px;`;
  }

  function mountPopup(ext, iframe, options = {}) {
    const anchor = options.anchor?.getBoundingClientRect ? options.anchor : null;
    const extId = ext?.id;

    const chrome = () => {
      if (!popupEl || !bodyEl || !popupEl.isConnected) return { w: 2, h: 2 };
      return {
        w: Math.max(0, popupEl.offsetWidth - bodyEl.offsetWidth),
        h: Math.max(0, popupEl.offsetHeight - bodyEl.offsetHeight),
      };
    };

    const bounds = () => {
      const c = chrome();
      return {
        c,
        maxW: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 16 - c.w)),
        maxH: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, window.innerHeight - 16 - c.h)),
      };
    };

    const initial = bounds();
    flushSync(() => {
      active = {
        ext,
        anchor,
        ready: false,
        style: place(anchor, Math.min(DEFAULT_WIDTH, initial.maxW), MIN_HEIGHT, initial.c),
      };
    });
    if (!popupEl || !bodyEl) {
      active = null;
      return null;
    }
    bodyEl.appendChild(iframe);

    let disposed = false;
    let measured = false;
    let lastW = 0;
    let lastH = 0;
    let raf = 0;
    let ro = null;
    let mo = null;
    let observedDoc = null;
    let keyWin = null;
    let revealTimer = 0;

    function applySize(width, height) {
      if (disposed) return;
      if (Math.abs(width - lastW) <= 1 && Math.abs(height - lastH) <= 1 && active?.ready) return;
      lastW = width;
      lastH = height;
      const entry = active;
      if (!entry || entry.ext?.id !== extId) return;
      entry.style = place(anchor, width, height, chrome());
      if (!entry.ready) {
        entry.ready = true;
        try {
          iframe.contentWindow?.focus?.();
        } catch {
          // The popup page may not be ready for focus yet.
        }
      }
    }

    function measure() {
      let doc = null;
      let win = null;
      try {
        doc = iframe.contentDocument;
        win = iframe.contentWindow;
      } catch {
        return null;
      }
      if (!doc?.documentElement || !doc.body || !win) return null;
      const html = doc.documentElement;
      const body = doc.body;
      if (
        body.children.length === 0 &&
        !String(body.textContent || "").trim() &&
        !String(html.textContent || "").trim()
      ) {
        return null;
      }
      const { maxW, maxH } = bounds();
      const prevW = iframe.style.width;
      const prevH = iframe.style.height;

      // Measure the natural width with a tall frame. A 1px-tall frame shows a
      // vertical scrollbar (15px on Windows and Linux) that steals width and
      // makes the popup too wide.
      iframe.style.width = `${maxW}px`;
      iframe.style.height = `${maxH}px`;
      const viewportW = html.clientWidth || maxW;
      const htmlRect = html.getBoundingClientRect();
      const bodyStyle = win.getComputedStyle(body);
      const marginLeft = parseFloat(bodyStyle.marginLeft) || 0;
      const marginRight = parseFloat(bodyStyle.marginRight) || 0;
      const marginTop = parseFloat(bodyStyle.marginTop) || 0;
      const marginBottom = parseFloat(bodyStyle.marginBottom) || 0;
      const padBottom = parseFloat(bodyStyle.paddingBottom) || 0;
      const borderBottom = parseFloat(bodyStyle.borderBottomWidth) || 0;

      let width = 0;
      if (html.scrollWidth > viewportW + 1) {
        width = html.scrollWidth;
      } else if (htmlRect.width > 16 && htmlRect.width < viewportW - 1) {
        // The page gave <html> its own width.
        width = htmlRect.width;
      } else {
        const bodyRect = body.getBoundingClientRect();
        const bodyWidth = Math.max(bodyRect.width, body.scrollWidth) + marginLeft + marginRight;
        // A body that fills the frame is a responsive page: use full width.
        width = bodyWidth > 16 && bodyWidth < viewportW - 1 ? bodyWidth : maxW;
      }
      width = Math.ceil(Math.max(MIN_WIDTH, Math.min(maxW, width)));

      // Measure the natural height at the chosen width.
      iframe.style.width = `${width}px`;
      iframe.style.height = "1px";
      const bodyRect = body.getBoundingClientRect();
      let childBottom = 0;
      for (const child of body.children) {
        const cs = win.getComputedStyle(child);
        if (cs.display === "none" || cs.position === "fixed") continue;
        const rect = child.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const bottom = rect.bottom + (parseFloat(cs.marginBottom) || 0);
        if (bottom > childBottom) childBottom = bottom;
      }
      const contentBottom =
        childBottom > 16 ? childBottom + padBottom + borderBottom + marginBottom : 0;
      const rawHeight = Math.max(
        html.scrollHeight,
        body.scrollHeight + marginTop + marginBottom,
        bodyRect.bottom + marginBottom,
        contentBottom,
      );
      let height = rawHeight > 16 ? rawHeight : Math.min(DEFAULT_HEIGHT, maxH);
      height = Math.ceil(Math.max(MIN_HEIGHT, Math.min(maxH, height)));

      iframe.style.width = prevW;
      iframe.style.height = prevH;
      return { width, height };
    }

    function observeBody() {
      if (disposed || typeof ResizeObserver === "undefined") return;
      let doc = null;
      try {
        doc = iframe.contentDocument;
      } catch {
        return;
      }
      if (!doc?.body) return;
      try {
        if (observedDoc !== doc) {
          ro?.disconnect();
          ro = null;
          observedDoc = doc;
        }
        if (!ro) {
          ro = new ResizeObserver(schedule);
          ro.observe(doc.body);
        }
        for (const child of doc.body.children) ro.observe(child);
      } catch {
        ro = null;
      }
    }

    function runMeasure() {
      raf = 0;
      if (disposed) return;
      const size = measure();
      if (!size) return;
      measured = true;
      try {
        mo?.disconnect();
      } catch {
        // The observer may already be gone.
      }
      mo = null;
      applySize(size.width, size.height);
      observeBody();
    }

    function schedule() {
      if (disposed || raf) return;
      raf = requestAnimationFrame(runMeasure);
    }

    function onFrameKey(event) {
      if (disposed || event.key !== "Escape") return;
      close();
    }

    function bindFrameKeys() {
      let win = null;
      try {
        win = iframe.contentWindow;
      } catch {
        win = null;
      }
      try {
        keyWin?.removeEventListener("keydown", onFrameKey, true);
      } catch {
        // The old window may be gone.
      }
      keyWin = win;
      try {
        keyWin?.addEventListener("keydown", onFrameKey, true);
      } catch {
        keyWin = null;
      }
    }

    function attach() {
      if (disposed) return;
      try {
        mo?.disconnect();
      } catch {
        // The observer may already be gone.
      }
      mo = null;
      bindFrameKeys();
      let doc = null;
      try {
        doc = iframe.contentDocument;
      } catch {
        doc = null;
      }
      if (observedDoc !== doc) {
        try {
          ro?.disconnect();
        } catch {
          // The observer may already be gone.
        }
        ro = null;
        observedDoc = doc;
        measured = false;
      }
      if (measured) {
        observeBody();
        schedule();
        return;
      }
      if (doc?.body) {
        try {
          mo = new MutationObserver(schedule);
          mo.observe(doc.body, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
          });
        } catch {
          mo = null;
        }
        doc.fonts?.ready?.then?.(() => schedule()).catch?.(() => {});
      }
      schedule();
    }

    function close() {
      if (disposed) return;
      try {
        ctx.closePopup?.(extId);
      } catch {
        // The extension host may be gone.
      }
    }

    function onPointerDown(event) {
      if (disposed) return;
      const target = event.target;
      if (popupEl?.contains?.(target)) return;
      if (anchor?.isConnected && anchor.contains?.(target)) return;
      close();
    }

    function onKey(event) {
      if (disposed || event.key !== "Escape") return;
      close();
    }

    function onBlur() {
      setTimeout(() => {
        if (disposed) return;
        const focused = document.activeElement;
        if (focused && popupEl?.contains?.(focused)) return;
        if (focused?.tagName === "IFRAME") close();
      }, 0);
    }

    function onResize() {
      if (disposed) return;
      const entry = active;
      if (entry && entry.ext?.id === extId) {
        const { c, maxW, maxH } = bounds();
        const width = lastW || Math.min(DEFAULT_WIDTH, maxW);
        const height = lastH || Math.min(DEFAULT_HEIGHT, maxH);
        entry.style = place(anchor, width, height, c);
      }
      schedule();
    }

    function cleanup() {
      if (disposed) return;
      disposed = true;
      clearTimeout(revealTimer);
      cancelAnimationFrame(raf);
      try {
        ro?.disconnect();
        mo?.disconnect();
      } catch {
        // The observers may already be gone.
      }
      ro = null;
      mo = null;
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
      try {
        keyWin?.removeEventListener("keydown", onFrameKey, true);
      } catch {
        // The popup window may be gone.
      }
      iframe.removeEventListener("load", attach);
      try {
        iframe.remove();
      } catch {
        // The frame may already be detached.
      }
      if (active?.ext?.id === extId) active = null;
    }

    iframe.addEventListener("load", attach);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);

    revealTimer = setTimeout(() => {
      if (disposed || measured) return;
      const { maxW, maxH } = bounds();
      applySize(Math.min(DEFAULT_WIDTH, maxW), Math.min(DEFAULT_HEIGHT, maxH));
    }, 1500);

    attach();
    return cleanup;
  }

  $effect(() =>
    ctx.registerPopupHost({
      mount(ext, iframe, options = {}) {
        return mountPopup(ext, iframe, options);
      },
    }),
  );
</script>

{#if active}
  <div
    bind:this={popupEl}
    class="ext-popup"
    role="dialog"
    aria-label={`${active.ext?.name || active.ext?.id || "Extension"} popup`}
    data-extension-popup=""
    data-extension-id={active.ext?.id}
    data-ready={active.ready || undefined}
    style={active.style || undefined}
    style:visibility={active.ready ? undefined : "hidden"}
    style:pointer-events={active.ready ? undefined : "none"}
  >
    <div bind:this={bodyEl} data-extension-popup-body=""></div>
  </div>
{/if}
