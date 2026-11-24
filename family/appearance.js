/* The same two preferences drive the native plots, guides and landing artwork. */
(() => {
  'use strict';
  const root = document.documentElement;
  const app = root.dataset.app;
  const selectors = {
    tracking: {dark: 'input[data-key="darkMode"]', cb: 'input[data-key="colorBlind"]'},
    geometry: {dark: '#themeToggle', cb: '#colorBlindToggle'},
    multinomial: {dark: '#display-theme', cb: '#display-colorblind'}
  };
  if (!Object.hasOwn(selectors, app)) return;
  const key = 'minflux.appearance.' + app;
  const kinds = ['dark', 'cb'];
  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  }

  const saved = read(key);
  const legacy = app === 'geometry' ? read('minflux-crb-theme') : {};
  const query = new URLSearchParams(location.search);
  const diskStore = location.protocol === 'file:' && document.currentScript?.src
    ? new URL('appearance-store.html', document.currentScript.src).href : '';
  // Embedded pages and explicit appearance links inherit the selected palette.
  const explicit = window.parent !== window || query.get('appearance') === 'link';
  const carry = location.protocol === 'file:' && query.get('appearance') === 'carry';
  const handoff = explicit || carry;
  const initialRevision = Number.isFinite(saved.updatedAt) ? saved.updatedAt : 0;
  let changedAt = carry ? 0 : initialRevision;
  function markChanged() {
    changedAt = Math.max(changedAt + 0.001, Date.now());
  }
  if (explicit && (query.has('theme') || query.has('palette'))) markChanged();
  function initial(kind, parameter, enabled, disabled, fallback) {
    const fromURL = query.get(parameter);
    if ((handoff || typeof saved[kind] !== 'boolean') && [enabled, disabled].includes(fromURL))
      return fromURL === enabled;
    return typeof saved[kind] === 'boolean' ? saved[kind] : fallback;
  }
  const state = {
    dark: initial('dark', 'theme', 'dark', 'light', legacy.theme === 'dark'),
    cb: initial('cb', 'palette', 'cb', 'standard', legacy.colorBlind === true)
  };
  function paintRoot() {
    root.dataset.familyDark = String(state.dark);
    root.dataset.familyCb = String(state.cb);
    if (app === 'geometry') {
      root.classList.toggle('dark', state.dark);
      root.classList.toggle('colorblind', state.cb);
    }
  }
  paintRoot();

  function connect() {
    const native = kind => document.querySelector(selectors[app][kind]);
    const checked = el => el.tagName === 'INPUT' ? el.checked : el.getAttribute('aria-checked') === 'true';
    const favicon = document.querySelector('link[data-family-emblem]');
    const standardEmblem = favicon?.getAttribute('href');
    const emblemImages = document.querySelectorAll('img[data-family-emblem]');
    let stored = false;
    let diskPort;
    const preference = () => ({dark: state.dark, cb: state.cb, updatedAt: changedAt});
    function persist() {
      try {
        localStorage.setItem(key, JSON.stringify(preference()));
        stored = true;
        if (app === 'geometry' && !native('dark')) {
          localStorage.setItem('minflux-crb-theme', JSON.stringify({theme: state.dark ? 'dark' : 'light', colorBlind: state.cb}));
        }
      } catch { stored = false; }
    }
    function setParams(params) {
      params.set('theme', state.dark ? 'dark' : 'light');
      params.set('palette', state.cb ? 'cb' : 'standard');
    }
    function syncAddress() {
      const url = new URL(location.href);
      if (url.searchParams.has('theme') || url.searchParams.has('palette') || !stored) {
        setParams(url.searchParams);
        if (url.href !== location.href) {
          try { history.replaceState(history.state, '', url.href); } catch { /* Some file URLs cannot replace their query. */ }
        }
      }
    }

    // Local files can have separate storage buckets. Pass the active appearance
    // explicitly between them and when a browser disallows persistent storage.
    function updateLink(anchor) {
      const href = anchor.getAttribute('href');
      if (!href || href[0] === '#' || anchor.hasAttribute('download')) return;
      let url;
      try { url = new URL(href, document.baseURI); } catch { return; }
      if (url.protocol !== location.protocol || url.origin !== location.origin || !/\.html?$/i.test(url.pathname)) return;
      if (location.protocol === 'file:' || !stored) {
        setParams(url.searchParams);
        url.searchParams.set('appearance', location.protocol === 'file:' ? 'carry' : 'link');
      } else {
        for (const param of ['theme', 'palette', 'appearance']) url.searchParams.delete(param);
      }
      const next = href.split(/[?#]/)[0] + url.search + url.hash;
      if (next !== href) anchor.setAttribute('href', next);
    }

    function paint() {
      paintRoot();
      if (app === 'geometry' && !native('dark')) document.body.classList.toggle('dark', state.dark);
      if (standardEmblem) {
        const suffix = (state.dark ? '-dark' : '') + (state.cb ? '-cb' : '');
        const href = suffix ? favicon.dataset.familyEmblem + suffix + '.svg' : standardEmblem;
        if (favicon.getAttribute('href') !== href) favicon.setAttribute('href', href);
        for (const image of emblemImages) {
          if (image.getAttribute('src') !== href) image.setAttribute('src', href);
        }
      }
      for (const control of document.querySelectorAll('[data-family-toggle]')) {
        const kind = control.dataset.familyToggle;
        if (!kinds.includes(kind) || control === native(kind)) continue;
        if (control.tagName === 'INPUT') control.checked = state[kind];
        else control.setAttribute('aria-checked', String(state[kind]));
      }
      for (const anchor of document.querySelectorAll('a[href*=".htm"]')) updateLink(anchor);
    }
    function applyToApp(kind) {
      const control = native(kind);
      if (!control || checked(control) === state[kind]) return;
      if (app === 'tracking' && window.MFXApp?.setParam) {
        window.MFXApp.setParam(kind === 'dark' ? 'darkMode' : 'colorBlind', state[kind]);
      } else if (app === 'geometry') {
        control.click();
      } else {
        control.checked = state[kind];
        control.dispatchEvent(new Event('input', {bubbles: true}));
        if (app === 'tracking') control.dispatchEvent(new Event('change', {bubbles: true}));
      }
    }
    function commit() { persist(); paint(); syncAddress(); }
    function changed() {
      markChanged();
      commit();
      diskPort?.postMessage(preference());
    }
    function readApp() {
      let different = false;
      for (const kind of kinds) {
        const control = native(kind);
        if (control && checked(control) !== state[kind]) {
          state[kind] = checked(control);
          different = true;
        }
      }
      if (different) changed();
    }
    function setPageControl(kind, enabled) {
      state[kind] = enabled;
      applyToApp(kind);
      changed();
    }

    // Another tab can change the selection while this document is still parsing.
    const latest = read(key);
    if (Number.isFinite(latest.updatedAt) && latest.updatedAt > Math.max(changedAt, initialRevision) &&
        kinds.every(kind => typeof latest[kind] === 'boolean')) {
      changedAt = latest.updatedAt;
      Object.assign(state, {dark: latest.dark, cb: latest.cb});
    }
    for (const kind of kinds) applyToApp(kind);
    commit();
    document.addEventListener('click', event => {
      const anchor = event.target.closest?.('a[href]');
      if (anchor) updateLink(anchor);
    }, {capture: true});
    document.addEventListener('click', event => {
      const control = event.target.closest?.('[data-family-toggle]');
      const kind = control?.dataset.familyToggle;
      if (!kinds.includes(kind)) return;
      if (control === native(kind)) queueMicrotask(readApp);
      else if (control.tagName !== 'INPUT') setPageControl(kind, !state[kind]);
    });
    document.addEventListener('change', event => {
      const control = event.target;
      const kind = control.dataset.familyToggle;
      if (kinds.includes(kind) && control !== native(kind) && control.tagName === 'INPUT') setPageControl(kind, control.checked);
      else if (kinds.some(k => control === native(k))) queueMicrotask(readApp);
    });
    // Settings imported from scientific snapshots also update the page theme.
    new MutationObserver(readApp).observe(document.body, {attributes: true, attributeFilter: ['data-theme', 'data-colorblind', 'class']});
    for (const kind of kinds) {
      const control = native(kind);
      if (!control) continue;
      for (const type of ['input', 'click']) control.addEventListener(type, () => queueMicrotask(readApp));
      if (control.tagName !== 'INPUT') new MutationObserver(readApp).observe(control, {attributes: true, attributeFilter: ['aria-checked']});
    }
    function restore(current, fromDisk) {
      if (!current || !kinds.every(kind => typeof current[kind] === 'boolean')) return;
      const revision = Number.isFinite(current.updatedAt) ? current.updatedAt : 0;
      if ((fromDisk || Number.isFinite(current.updatedAt)) && revision < changedAt) return;
      changedAt = revision;
      if (kinds.every(kind => state[kind] === current[kind])) {
        if (fromDisk) persist();
        return;
      }
      Object.assign(state, {dark: current.dark, cb: current.cb});
      for (const kind of kinds) applyToApp(kind);
      if (fromDisk) persist();
      paint(); syncAddress();
    }
    window.addEventListener('storage', event => {
      if (event.key === key) restore(read(key), false);
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted) {
        restore(read(key), false);
        diskPort?.postMessage(preference());
      }
    });
    if (diskStore && typeof MessageChannel !== 'undefined') {
      // File storage can be partitioned by individual HTML file. The same small
      // local document gives every page in this project a common preference store.
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.title = 'Offline appearance preferences';
      frame.src = diskStore;
      frame.addEventListener('load', () => {
        const channel = new MessageChannel();
        diskPort = channel.port1;
        diskPort.onmessage = event => restore(event.data, true);
        // File URLs can have opaque origins. Only an empty handshake and a new
        // channel go to this exact window; preference data travels over the port.
        frame.contentWindow.postMessage({type: 'minflux-appearance', app}, '*', [channel.port2]);
        diskPort.postMessage(preference());
      }, {once: true});
      document.body.append(frame);
    }
    root.dataset.appReady = 'true';
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', connect, {once: true});
  else connect();
})();
