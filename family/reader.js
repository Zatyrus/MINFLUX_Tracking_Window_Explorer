/* Reading-only layout hooks for the three independently runnable explorers.
   Preserve the native scientific markup, anchors and MathML. */
(() => {
  'use strict';

  const page = document.documentElement;
  if (!page.dataset.app) return;
  const inWorkspace = document.querySelector('nav.tabs, [role="tablist"], #sciencePane, #reading-tools');
  const offline = !inWorkspace && (page.dataset.view === 'docs' ||
    /\/docs\/[^/]+$|\/guide(?:\.html)?\/?$/.test(location.pathname));
  if (offline) {
    page.setAttribute('data-reader-offline', '');
    const root = document.querySelector('[data-doc-content]') ||
      document.querySelector('article, .layout > main, main.reading-pane, main');
    root?.setAttribute('data-doc-content', '');
    const mast = document.querySelector('body > header');
    mast?.setAttribute('data-reader-mast', '');
  }

  // Tracking labels its three reading tabs and their search tools here.
  if (page.dataset.app === 'tracking') {
    for (const article of document.querySelectorAll('.reading-tab .info-block')) {
      article.setAttribute('data-doc-content', '');
    }
    for (const nav of document.querySelectorAll('.reading-search, .science-toc')) {
      nav.setAttribute('data-doc-nav', '');
    }
  }
  const articles = [...document.querySelectorAll('[data-doc-content]')];
  if (!articles.length) return;

  function numberEquation(eq) {
    const match = /^eq-(\d+[a-z]?)$/i.exec(eq.id);
    if (!match) return;
    let row = eq.querySelector(':scope > .equation-row');
    const display = row?.querySelector(':scope > .math-render') ||
      eq.querySelector(':scope > .equation-math, :scope > .katex-display');
    if (!display) return;
    row ||= eq;
    const number = row.querySelector(':scope > .equation-number, :scope > .eq-number, :scope > [data-reader-num]') ||
      document.createElement('a');
    if (!number.parentElement) {
      number.href = '#' + eq.id;
      number.textContent = '(' + match[1] + ')';
      number.setAttribute('aria-label', 'Link to equation ' + match[1]);
      row.insertBefore(number, row.querySelector(':scope > details'));
    }
    eq.setAttribute('data-reader-equation', '');
    row.setAttribute('data-reader-row', '');
    display.setAttribute('data-reader-expression', '');
    number.setAttribute('data-reader-num', '');
  }

  // Some reading pages use sibling headings in a single article.
  // Keep section links and search targets on their existing nodes.
  function groupHeadings(article) {
    const title = article.querySelector(':scope > h1, :scope > h2');
    for (const heading of [...article.children].filter(el =>
      /^H[23]$/.test(el.tagName) && el !== title)) {
      const section = document.createElement('section');
      heading.before(section);
      let node = heading;
      while (node && (node === heading || !(node.nodeType === 1 &&
        node.matches('h1, h2, h3, section, nav, aside, footer, header, [data-doc-nav]')))) {
        const next = node.nextSibling;
        section.append(node);
        node = next;
      }
    }
  }

  function markTopics(article) {
    const title = article.querySelector(':scope > h1, :scope > h2, :scope > .intro > h1, :scope > #overview > h1') ||
      article.querySelector(':scope > .reading-section:first-child > h2, :scope > section:first-child > h1');
    if (title) {
      title.setAttribute('data-reader-title', '');
      if (title.parentElement !== article) title.parentElement.setAttribute('data-reader-title-section', '');
      if (title.nextElementSibling?.matches('p')) title.nextElementSibling.setAttribute('data-reader-deck', '');
    }
    const topics = article.querySelectorAll(':scope > section, :scope > #embeddedGuide > section');
    for (const topic of topics) {
      const heading = topic.querySelector(':scope > h2, :scope > h3, :scope > h4');
      if (!heading || heading === title) continue;
      topic.setAttribute('data-reader-topic', '');
      heading.setAttribute('data-reader-heading', '');

    }
  }

  function markDetails(root) {
    for (const eq of root.querySelectorAll('.equation[id], .equation-card[id]')) numberEquation(eq);
    for (const table of root.querySelectorAll('table')) {
      if (table.closest('.katex, math, svg') || table.parentElement.hasAttribute('data-reader-table')) continue;
      let wrap = table.parentElement;
      if (!wrap.matches('.table-wrap, .table-scroll')) {
        wrap = document.createElement('div');
        table.before(wrap);
        wrap.append(table);
      }
      wrap.setAttribute('data-reader-table', '');
    }
  }

  for (const article of articles) {
    groupHeadings(article);
    markTopics(article);
    markDetails(article);
  }

  // Keep the tab order short. A wide expression or table gains keyboard
  // scrolling when its viewport actually clips and loses it when it fits.
  function updateScrollTargets() {
    for (const article of articles) {
      for (const region of article.querySelectorAll('[data-reader-expression], [data-reader-table]')) {
        const clips = region.clientWidth > 0 && region.scrollWidth > region.clientWidth + 1;
        if (clips && !region.hasAttribute('tabindex')) {
          region.setAttribute('tabindex', '0');
          region.setAttribute('data-reader-scroll-target', '');
          region.setAttribute('role', 'region');
          const id = region.closest('[data-reader-equation]')?.id;
          region.setAttribute('aria-label', id ? 'Equation ' + id.slice(3) + ', scroll horizontally' : 'Table, scroll horizontally');
        } else if (!clips && region.hasAttribute('data-reader-scroll-target')) {
          for (const attribute of ['tabindex', 'data-reader-scroll-target', 'role', 'aria-label']) region.removeAttribute(attribute);
        }
      }
    }
  }
  let queued = false;
  function scheduleScrollCheck() {
    if (queued || typeof requestAnimationFrame !== 'function') return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      updateScrollTargets();
    });
  }
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(scheduleScrollCheck);
    articles.forEach(article => observer.observe(article));
  }
  document.fonts?.ready.then(scheduleScrollCheck);
  scheduleScrollCheck();

  function installRail(rail) {
    const layout = rail.parentElement;
    const article = layout.querySelector(':scope > [data-doc-content]');
    const search = rail.querySelector('input[type="search"]');
    const status = rail.querySelector('output');
    const toc = rail.querySelector('[data-reader-toc]');
    const entries = [...toc.querySelectorAll('a[href^="#"]')].map(link => {
      const section = document.getElementById(decodeURIComponent(link.hash.slice(1)));
      return { link, section, text: section.textContent.toLocaleLowerCase() };
    });
    // The viewport supplies the initial default. The disclosure preference
    // restores a reader's own choice and keeps it when the viewport changes.
    toc.open = matchMedia('(min-width: 49.01rem)').matches;

    function clearHighlights() {
      const parents = new Set();
      for (const mark of article.querySelectorAll('mark[data-rail-hit]')) {
        parents.add(mark.parentNode);
        mark.replaceWith(document.createTextNode(mark.textContent));
      }
      parents.forEach(parent => parent.normalize());
    }

    function highlight(section, pattern, remaining) {
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.parentElement.closest('svg, math, .katex, button, script, style, mark, [data-reader-num]')) nodes.push(node);
      }
      for (const node of nodes) {
        if (!remaining) break;
        const text = node.data;
        let end = 0;
        const fragment = document.createDocumentFragment();
        for (const match of text.matchAll(pattern)) {
          fragment.append(text.slice(end, match.index));
          const mark = document.createElement('mark');
          mark.setAttribute('data-rail-hit', '');
          mark.textContent = match[0];
          fragment.append(mark);
          end = match.index + match[0].length;
          if (--remaining === 0) break;
        }
        if (end) { fragment.append(text.slice(end)); node.replaceWith(fragment); }
      }
      return remaining;
    }

    function filter() {
      clearHighlights();
      const words = [...new Set(search.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean))];
      const escapeRE = word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const terms = words.filter(word => word.length >= 2).sort((a, b) => b.length - a.length);
      const pattern = terms.length ? new RegExp(terms.map(escapeRE).join('|'), 'giu') : null;
      let count = 0, remaining = 180;
      for (const {link, section, text} of entries) {
        const matches = words.every(word => text.includes(word));
        link.hidden = section.hidden = !matches;
        if (!matches) continue;
        count++;
        if (pattern && remaining) remaining = highlight(section, pattern, remaining);
      }
      status.textContent = count + ' of ' + entries.length + ' ' + (rail.dataset.readerUnit || 'sections') + ' match';
    }

    search.addEventListener('input', filter);
    search.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); search.value = ''; filter(); }
      if (event.key === 'Enter') {
        const result = entries.find(entry => !entry.link.hidden);
        if (result) { event.preventDefault(); result.link.click(); }
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === '/' && !event.altKey && !event.ctrlKey && !event.metaKey &&
          !event.target.closest('input, textarea, select, [contenteditable="true"]') &&
          rail.getClientRects().length) { event.preventDefault(); search.focus(); }
    });
    window.addEventListener('hashchange', () => {
      const target = document.getElementById(location.hash.slice(1));
      if (target && article.contains(target) && target.closest('[hidden]') && search.value) {
        search.value = ''; filter(); target.scrollIntoView({block: 'start'});
      }
    });
  }

  document.querySelectorAll('[data-reader-index]').forEach(installRail);

  // Native details retain their keyboard, focus and reduced-motion behavior.
  // Animate the answer region only, keeping the question in a stable position.
  const activeSlides = new WeakMap();
  document.addEventListener('click', event => {
    const summary = event.target.closest('.faq-item > summary, .lesson-disclosure > summary');
    if (!summary || event.defaultPrevented || event.button !== 0 ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const item = summary.parentElement;
    const answer = summary.nextElementSibling;
    if (!answer?.animate) return;
    event.preventDefault();
    const previous = activeSlides.get(item);
    const opening = previous ? !previous.opening : !item.open;
    const start = item.open ? answer.getBoundingClientRect().height : 0;
    previous?.animation.cancel();
    item.open = true;
    answer.style.overflow = 'hidden';
    const height = answer.scrollHeight;
    const animation = answer.animate([{height: start + 'px'}, {height: (opening ? height : 0) + 'px'}],
      {duration: 195, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both'});
    activeSlides.set(item, {animation, opening});
    animation.onfinish = () => {
      if (activeSlides.get(item)?.animation !== animation) return;
      item.open = opening;
      activeSlides.delete(item);
      animation.cancel();
      answer.style.removeProperty('overflow');
    };
  });

  function openBookmarkedAnswer() {
    const target = document.getElementById(location.hash.slice(1));
    const item = target?.closest('.faq-item');
    if (item) item.open = true;
  }
  window.addEventListener('hashchange', openBookmarkedAnswer);
  openBookmarkedAnswer();
})();
