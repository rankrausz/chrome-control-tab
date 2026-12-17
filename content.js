// Ctrl-Tab Switcher — content script.
// Runs in every frame. Subframes only forward Ctrl key state to the top frame;
// the top frame tracks whether Ctrl is held and owns the overlay.
(() => {
  const prev = window.__ctrlTabSwitcher;
  if (prev && prev.alive()) return; // already running (e.g. injected twice)
  if (prev) prev.destroy(); // orphaned copy from a previous extension version

  const IS_TOP = window === window.top;
  const SHOW_DELAY = 70; // ms; a quick tap switches without the overlay ever painting
  const NAV_KEYS = new Set(['Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'Tab']);

  const bound = [];
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    bound.push([target, type, fn, opts]);
  }

  function alive() {
    try {
      return !!chrome.runtime.id;
    } catch {
      return false;
    }
  }

  function send(msg) {
    if (!alive()) return destroy();
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {
      destroy();
    }
  }

  function destroy() {
    for (const [t, type, fn, opts] of bound) t.removeEventListener(type, fn, opts);
    bound.length = 0;
    if (IS_TOP) close();
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
    } catch {}
    if (window.__ctrlTabSwitcher === api) delete window.__ctrlTabSwitcher;
  }

  const api = { alive, destroy };
  window.__ctrlTabSwitcher = api;

  // ------------------------------------------------------------------ subframe
  if (!IS_TOP) {
    const relay = (e) => {
      if (!e.isTrusted) return;
      if (e.key === 'Control') {
        send({ type: 'relay', kind: 'ctrl', down: e.type === 'keydown' });
      } else if (e.type === 'keydown' && e.ctrlKey && NAV_KEYS.has(e.key)) {
        send({ type: 'relay', kind: 'key', key: e.key, shift: e.shiftKey });
      }
    };
    on(window, 'keydown', relay, true);
    on(window, 'keyup', relay, true);
    return;
  }

  // ----------------------------------------------------------------- top frame
  // Ctrl state. The Tab press itself never reaches the page (Chrome consumes it
  // for the command), so when a command arrives we assume Ctrl is still held
  // unless we saw it released just before. Key events can come from this frame
  // or be relayed from an iframe that has focus (e.g. Google Docs/Slides).
  const RELEASE_WINDOW = 700; // ms
  let lastDown = 0;
  let lastUp = 0;
  const sawDown = () => {
    lastDown = performance.now();
  };
  const sawUp = () => {
    lastUp = performance.now();
  };
  const justReleased = () => lastUp > lastDown && performance.now() - lastUp < RELEASE_WINDOW;

  let s = null; // open session: { items, current, sel, host, rows, list, timer }

  function onKeyDown(e) {
    if (!e.isTrusted) return;
    if (e.key === 'Control' || e.ctrlKey) sawDown();
    if (!s) return;
    if (handleNav(e.key, e.shiftKey)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  function onKeyUp(e) {
    if (!e.isTrusted || e.key !== 'Control') return;
    sawUp();
    if (s) {
      e.preventDefault();
      e.stopImmediatePropagation();
      commit();
    }
  }

  function handleNav(key, shift) {
    switch (key) {
      case 'Escape':
        close();
        return true;
      case 'Enter':
        commit();
        return true;
      case 'ArrowDown':
        move(1);
        return true;
      case 'ArrowUp':
        move(-1);
        return true;
      case 'Tab':
        move(shift ? -1 : 1);
        return true;
    }
    return false;
  }

  on(window, 'keydown', onKeyDown, true);
  on(window, 'keyup', onKeyUp, true);
  // Same-origin iframes (Google Docs/Slides keep keyboard focus in one) often
  // don't get the content script, so listen for Ctrl inside them directly.
  const hooked = new WeakSet();
  function onFrameKey(e) {
    if (!e.isTrusted || e.key !== 'Control') return;
    if (e.type === 'keydown') sawDown();
    else {
      sawUp();
      if (s) commit();
    }
  }
  function hookFrames(doc = document, depth = 0) {
    let frames;
    try {
      frames = doc.querySelectorAll('iframe, frame');
    } catch {
      return;
    }
    for (const f of frames) {
      let w;
      try {
        w = f.contentWindow;
        if (!w || !w.document) continue; // cross-origin access throws
      } catch {
        continue;
      }
      if (!hooked.has(w)) {
        hooked.add(w);
        try {
          on(w, 'keydown', onFrameKey, true);
          on(w, 'keyup', onFrameKey, true);
        } catch {}
      }
      if (depth < 3) hookFrames(w.document, depth + 1);
    }
  }

  on(
    window,
    'blur',
    (e) => {
      if (e.target !== window) return;
      // Focus moving into one of our own iframes also blurs the top window.
      setTimeout(() => {
        hookFrames();
        if (!document.hasFocus()) close();
      }, 0);
    },
    true
  );
  on(window, 'load', () => hookFrames(), true);
  on(document, 'DOMContentLoaded', () => hookFrames(), true);
  on(document, 'visibilitychange', () => document.hidden && close(), true);
  on(
    window,
    'mousedown',
    (e) => {
      if (s && !e.composedPath().includes(s.host)) close();
    },
    true
  );

  function onMessage(msg, _sender, reply) {
    if (!msg) return;
    if (msg.type === 'cycle') {
      reply(cycle(msg));
    } else if (msg.type === 'relay') {
      if (msg.kind === 'ctrl') {
        if (msg.down) sawDown();
        else {
          sawUp();
          if (s) commit();
        }
      } else if (msg.kind === 'key' && s) {
        handleNav(msg.key, msg.shift);
      }
    }
  }
  chrome.runtime.onMessage.addListener(onMessage);

  function cycle({ dir, currentId, tabs }) {
    if (s) {
      move(dir);
      return { action: 'shown' };
    }
    const current = tabs.find((t) => t.id === currentId);
    const items = tabs.filter((t) => t.id !== currentId);
    if (!items.length) return { action: 'none' };
    const sel = dir > 0 ? 0 : items.length - 1;

    // Ctrl already released (quick tap), or the page can't receive the release
    // because focus is outside it (address bar): switch right away, no overlay.
    if (!document.hasFocus() || justReleased()) {
      return { action: 'activate', tabId: items[sel].id };
    }

    hookFrames(); // make sure the Ctrl release is heard wherever focus is
    s = { items, current, sel, host: null, rows: [], list: null, timer: 0 };
    s.timer = setTimeout(render, SHOW_DELAY);
    return { action: 'shown' };
  }

  function move(delta) {
    if (!s) return;
    const n = s.items.length;
    s.sel = (((s.sel + delta) % n) + n) % n;
    if (!s.host) render();
    else highlight();
  }

  function commit() {
    if (!s) return;
    const t = s.items[s.sel];
    close();
    send({ type: 'activate', tabId: t.id });
  }

  function close() {
    if (!s) return;
    const done = s;
    s = null;
    clearTimeout(done.timer);
    if (done.host) {
      try {
        done.host.hidePopover();
      } catch {}
      done.host.remove();
    }
  }


  // ------------------------------------------------------------------ overlay
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function row(t, cls) {
    const r = el('div', cls);
    const title = t.title || t.site || 'Untitled tab';
    const icon = el('span', 'icon', (t.site || title).charAt(0).toUpperCase());
    icon.setAttribute('aria-hidden', 'true');
    const text = el('span', 'text');
    text.append(el('span', 'title', title));
    if (t.site) text.append(el('span', 'host', t.site));
    r.append(icon, text);
    return r;
  }

  function render() {
    if (!s || s.host || !alive()) return;
    clearTimeout(s.timer);

    const host = document.createElement('ctrl-tab-switcher');
    host.setAttribute('popover', 'manual');
    host.style.cssText = [
      'all:initial',
      'position:fixed',
      'inset:0',
      'margin:auto',
      'width:fit-content',
      'height:fit-content',
      'max-width:none',
      'max-height:none',
      'padding:0',
      'border:0',
      'background:transparent',
      'overflow:visible',
      'display:block',
      'z-index:2147483647',
      'pointer-events:auto',
    ]
      .map((d) => d + ' !important')
      .join(';');

    const root = host.attachShadow({ mode: 'closed' });
    const style = el('style', null, CSS);
    const panel = el('div', 'panel');

    if (s.current) {
      const cur = row(s.current, 'row current');
      cur.append(el('span', 'badge', 'Current'));
      panel.append(cur, el('div', 'sep'));
    }

    const list = el('div', 'list');
    s.rows = s.items.map((t, i) => {
      const r = row(t, 'row item');
      r.addEventListener('mousemove', (e) => {
        if (!e.isTrusted || !s || i === s.sel) return;
        // Ignore synthetic moves fired when the overlay appears under a still cursor.
        if (e.movementX === 0 && e.movementY === 0) return;
        s.sel = i;
        highlight(false);
      });
      r.addEventListener('click', (e) => {
        if (!e.isTrusted || !s) return;
        s.sel = i;
        commit();
      });
      list.append(r);
      return r;
    });
    panel.append(list);
    // Keep clicks inside the overlay away from the page.
    for (const type of ['mousedown', 'mouseup', 'click', 'pointerdown', 'pointerup', 'dblclick', 'contextmenu']) {
      panel.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'mousedown' || type === 'contextmenu') e.preventDefault();
      });
    }
    root.append(style, panel);

    s.host = host;
    s.list = list;
    (document.body || document.documentElement).append(host);
    try {
      host.showPopover();
    } catch {}
    highlight();
  }

  function highlight(scroll = true) {
    if (!s || !s.host) return;
    s.rows.forEach((r, i) => r.classList.toggle('sel', i === s.sel));
    if (scroll) s.rows[s.sel].scrollIntoView({ block: 'nearest' });
  }

  const CSS = `
    :host { color-scheme: light dark; }
    * { box-sizing: border-box; }
    .panel {
      --bg: rgba(248, 248, 250, 0.82);
      --fg: #1d1d1f;
      --muted: rgba(29, 29, 31, 0.55);
      --sep: rgba(0, 0, 0, 0.08);
      --sel: #0a66ff;
      --sel-fg: #fff;
      --chip: rgba(0, 0, 0, 0.06);
      width: min(460px, calc(100vw - 32px));
      max-height: min(70vh, 620px);
      display: flex;
      flex-direction: column;
      padding: 6px;
      border-radius: 14px;
      background: var(--bg);
      color: var(--fg);
      -webkit-backdrop-filter: blur(28px) saturate(180%);
      backdrop-filter: blur(28px) saturate(180%);
      box-shadow:
        0 0 0 0.5px rgba(0, 0, 0, 0.14),
        0 1px 2px rgba(0, 0, 0, 0.06),
        0 18px 48px rgba(0, 0, 0, 0.22);
      font: 13px/1.3 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
      user-select: none;
      cursor: default;
      animation: in 0.09s ease-out;
    }
    @media (prefers-color-scheme: dark) {
      .panel {
        --bg: rgba(38, 38, 42, 0.8);
        --fg: #f5f5f7;
        --muted: rgba(245, 245, 247, 0.5);
        --sep: rgba(255, 255, 255, 0.09);
        --sel: #0a66ff;
        --chip: rgba(255, 255, 255, 0.08);
        box-shadow:
          0 0 0 0.5px rgba(255, 255, 255, 0.12),
          0 18px 48px rgba(0, 0, 0, 0.5);
      }
    }
    @keyframes in {
      from { opacity: 0; transform: scale(0.985); }
      to { opacity: 1; transform: none; }
    }
    .list {
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
      scroll-padding: 2px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 10px;
      height: 40px;
      padding: 0 10px;
      border-radius: 8px;
    }
    .icon {
      flex: none;
      width: 18px;
      height: 18px;
      display: grid;
      place-items: center;
      border-radius: 4px;
      overflow: hidden;
    }
    .icon {
      background: var(--chip);
      font-size: 10px;
      font-weight: 600;
      color: var(--muted);
    }
    .text {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: baseline;
      gap: 8px;
    }
    .title {
      flex: 0 1 auto;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      font-weight: 500;
    }
    .host {
      flex: 1 1 0;
      min-width: 40px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      font-size: 11.5px;
      color: var(--muted);
    }
    .current { height: 34px; font-size: 12px; }
    .current .icon { opacity: 0.65; }
    .current .title { font-weight: 400; color: var(--muted); }
    .current .host { opacity: 0.8; }
    .badge {
      flex: none;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: var(--muted);
      padding: 2px 6px;
      border-radius: 4px;
      background: var(--chip);
    }
    .sep { height: 1px; margin: 3px 8px 5px; background: var(--sep); flex: none; }
    .item.sel { background: var(--sel); color: var(--sel-fg); }
    .item.sel .host { color: rgba(255, 255, 255, 0.75); }
    .item.sel .icon { background: rgba(255, 255, 255, 0.2); color: #fff; }
  `;
})();
