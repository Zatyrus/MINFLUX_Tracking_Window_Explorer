/* Only the range track paint is mirrored. Form values and native events
   belong to the scientific applications. Firefox paints its own progress. */
(() => {
  'use strict';
  function updateRange(input) {
    const minimum = input.min === '' ? 0 : Number(input.min);
    const maximum = input.max === '' ? 100 : Number(input.max);
    const fraction = maximum > minimum && Number.isFinite(input.valueAsNumber)
      ? Math.max(0, Math.min(1, (input.valueAsNumber - minimum) / (maximum - minimum))) : 0;
    // The 18 px thumb center travels from 9 px to width minus 9 px.
    const percent = Number((fraction * 100).toFixed(6));
    const offset = Number((9 - 18 * fraction).toFixed(4));
    const stop = fraction === 0 || fraction === 1 || offset === 0
      ? percent + '%'
      : 'calc(' + percent + '% ' + (offset < 0 ? '- ' : '+ ') + Math.abs(offset) + 'px)';
    if (input.style.getPropertyValue('--mf-range-stop') !== stop) {
      input.style.setProperty('--mf-range-stop', stop);
    }
  }

  let pending = false;
  function syncRanges() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      document.querySelectorAll('input[type="range"]').forEach(updateRange);
    });
  }

  // The apps call this after native control synchronization, including
  // settings import, resets and programmatic changes during plot drags.
  window.MFInterface = {syncRanges};
  for (const type of ['input','change']) {
    document.addEventListener(type, event => {
      const input = event.target;
      if (input instanceof HTMLInputElement && input.type === 'range') updateRange(input);
    }, true);
  }
  document.addEventListener('reset', syncRanges);
  window.addEventListener('pageshow', syncRanges);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncRanges, {once: true});
  } else {
    syncRanges();
  }
})();

// Save only the disclosures people actually change. Independent entries prevent
// two tabs editing different sections from overwriting one another.
(() => {
  const app = document.documentElement.dataset.app;
  if (!app) return;
  const file = location.pathname.split('/').filter(Boolean).pop() || '';
  const page = document.documentElement.dataset.view === 'docs'
    ? file.replace(/\.html?$/i, '').toLowerCase() : 'workspace';
  const prefix = 'minflux.sections.' + app + '.' + page + '.';
  const selector = 'details, [data-parameter-toggle]';
  const tracked = new Map();
  const nativeIds = new Set(window.MinfluxSections?.ids || []);

  function keyFor(node) {
    if (node.id) return node.id;
    if (node.hasAttribute('data-parameter-toggle')) return 'table/' + node.getAttribute('aria-controls');
    const scope = node.parentElement?.closest('[id], [data-science-panel]');
    const group = scope?.id || scope?.dataset.sciencePanel || 'page';
    const summary = node.querySelector(':scope > summary')?.textContent.trim().replace(/\s+/g, ' ');
    return summary ? group + '/' + summary : null;
  }
  const isOpen = node => node.tagName === 'DETAILS' ? node.open : node.getAttribute('aria-expanded') === 'true';
  function setOpen(node, open) {
    if (node.tagName === 'DETAILS') node.open = open;
    else {
      node.setAttribute('aria-expanded', String(open));
      const table = document.getElementById(node.getAttribute('aria-controls'));
      if (table) table.hidden = !open;
    }
  }
  function remember(node) {
    const record = tracked.get(node);
    if (!record || record.open === isOpen(node)) return;
    record.open = isOpen(node);
    try { localStorage.setItem(record.key, record.open ? '1' : '0'); } catch { /* Still operable on disk or without storage. */ }
  }
  function attach(node) {
    // The Multinomial workspace also exports these known IDs in snapshots.
    // Its existing preference reader owns them and migrates its older row IDs.
    if (tracked.has(node) || nativeIds.has(node.id)) return;
    const key = keyFor(node);
    if (!key) return;
    const name = prefix + key;
    let stored;
    try { stored = localStorage.getItem(name); } catch {}
    if (stored === '0' || stored === '1') setOpen(node, stored === '1');
    tracked.set(node, {key: name, open: isOpen(node)});
  }
  document.querySelectorAll(selector).forEach(attach);
  document.addEventListener('toggle', event => remember(event.target), true);
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-parameter-toggle]');
    if (!button) return;
    setOpen(button, !isOpen(button));
    remember(button);
  });
  // Native toggle notifications can be coalesced until the next event-loop task.
  window.addEventListener('pagehide', () => tracked.forEach((_, node) => remember(node)));
  // Limit mutation work to the part of TCP that can insert Monte Carlo results.
  // Plot draws and scientific sidebar updates do not need disclosure scans.
  const region = document.getElementById('simulationMetrics');
  if (region) new MutationObserver(records => {
    for (const {removedNodes, addedNodes} of records) {
      for (const node of removedNodes) if (node.nodeType === 1 && !node.isConnected) {
        tracked.delete(node);
        node.querySelectorAll(selector).forEach(child => tracked.delete(child));
      }
      for (const node of addedNodes) if (node.nodeType === 1) {
        if (node.matches(selector)) attach(node);
        node.querySelectorAll(selector).forEach(attach);
      }
    }
  }).observe(region, {childList: true, subtree: true});

  // A direct link to a specific question should expose its answer.
  const bookmarked = document.getElementById(location.hash.slice(1))?.closest('.faq-item');
  if (bookmarked) bookmarked.open = true;
})();

// The comparison can link directly to the same talk preset as the native menu.
if (location.hash === '#export' && new URLSearchParams(location.search).get('figure') === 'presentation') {
  const preset = document.querySelector('option[value="presentation"]')?.parentElement;
  if (preset?.tagName === 'SELECT' && preset.value !== 'presentation') {
    preset.value = 'presentation';
    preset.dispatchEvent(new Event('input', {bubbles: true}));
    preset.dispatchEvent(new Event('change', {bubbles: true}));
  }
}
