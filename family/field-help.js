/* One fixed field hint across scrolling panels and repeated controls. */
(() => {
  'use strict';
  const inputs = window.MinfluxInputTips || [];
  const results = window.MinfluxResultTips || [];
  const hoverDelay = 1050;
  const resultSelector = results.map(([selector]) => selector).join(',');
  const controls = 'input,select,textarea,button,[data-handle],[role="slider"],[data-tip],[title]:not(iframe,link,style,script,meta,base),[data-mf-native-tip],[data-mf-result-name]';
  const targets = resultSelector ? controls + ',' + resultSelector : controls;
  const scanSelector = targets + ',svg title';
  const svgNS = 'http://www.w3.org/2000/svg';
  const descriptions = new Map();
  const resultDescriptions = new Map();
  for (const [selectors, text] of results) {
    for (const selector of selectors.split(',')) resultDescriptions.set(selector.trim(), text);
  }
  const bindings = new WeakMap();
  const bank = document.createElement('div');
  bank.setAttribute('data-mf-hint-bank', '');
  document.body.append(bank);
  document.documentElement.classList.add('tooltips-ready');

  function createTip(id, text) {
    const tip = document.createElement('div');
    tip.id = 'mf-field-hint-' + id;
    tip.setAttribute('role', 'tooltip');
    tip.setAttribute('data-mf-tooltip', '');
    tip.hidden = true;
    tip.textContent = text;
    bank.append(tip);
    return tip;
  }
  // Generated coordinates and status messages change often. A single visible
  // description handles those; descriptions remain available to assistive technology.
  const contextTip = createTip('context', '');
  function reference(field, tip, on) {
    const ids = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    if (on) ids.add(tip.id); else ids.delete(tip.id);
    if (ids.size) field.setAttribute('aria-describedby', [...ids].join(' '));
    else field.removeAttribute('aria-describedby');
  }
  function bind(field) {
    if (field.hasAttribute('title')) {
      const title = field.getAttribute('title').trim();
      if (title) {
        field.dataset.mfNativeTip = title;
        if (!field.hasAttribute('aria-label') && !field.hasAttribute('aria-labelledby') &&
            !field.labels?.length && !field.textContent.trim()) field.setAttribute('aria-label', title);
      } else delete field.dataset.mfNativeTip;
      field.removeAttribute('title');
    }
    const previous = bindings.get(field);
    const names = field.dataset.mfResultName;
    if (previous?.curated && previous.names === names) return previous;
    // A label points to its value by ID, result key or selector. A
    // shared matrix heading can name several components, in their printed order.
    const texts = names && names.split('|').map(key =>
      resultDescriptions.get('#' + key) || resultDescriptions.get('[data-mf-result="' + key + '"]') || resultDescriptions.get(key)
    ).filter(Boolean);
    const nameText = texts?.length ? [...new Set(texts)].join(' ') : '';
    const result = nameText ? [null, nameText] :
      results.length && field.matches(resultSelector) && results.find(([selector]) => field.matches(selector));
    const rule = result || inputs.find(([selector]) => field.matches(selector));
    if (rule) {
      const text = rule[1];
      if (!descriptions.has(text)) descriptions.set(text, createTip(descriptions.size + 1, text));
      const binding = {tip: descriptions.get(text), text, curated: true, names};
      if (previous?.curated && previous.tip !== binding.tip) reference(field, previous.tip, false);
      bindings.set(field, binding);
      reference(field, binding.tip, true);
      if (result) {
        field.setAttribute('data-mf-result-target', '');
        if (!field.matches('a[href],button,input,select,textarea,summary,[tabindex]')) field.setAttribute('tabindex', '0');
      }
      return binding;
    }
    const text = field.dataset.tip || field.dataset.mfNativeTip;
    if (!text) return null;
    if (previous?.text === text) return previous;
    if (!field.hasAttribute('aria-description') || (previous && field.getAttribute('aria-description') === previous.text)) {
      field.setAttribute('aria-description', text);
    }
    const binding = {tip: contextTip, text, curated: false};
    bindings.set(field, binding);
    if (field === anchor && active === contextTip) contextTip.textContent = text;
    return binding;
  }
  function prepare(element) {
    // Native SVG titles otherwise show an additional tooltip on the browser's
    // own timer. Keep their accessible text and references in the live DOM.
    if (element.namespaceURI === svgNS && element.localName === 'title') {
      const field = element.parentElement;
      const label = element.textContent.trim();
      if (!field || !label) return;
      field.dataset.mfNativeTip = label;
      if (!field.hasAttribute('aria-label') && !field.hasAttribute('aria-labelledby')) field.setAttribute('aria-label', label);
      const desc = document.createElementNS(svgNS, 'desc');
      if (element.id) desc.id = element.id;
      desc.textContent = label;
      element.replaceWith(desc);
      bind(field);
    } else bind(element);
  }
  let active, anchor, hovering, dismissed, pressedWithMouse, showTimer, hideTimer;
  document.querySelectorAll(scanSelector).forEach(prepare);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (bank.contains(record.target)) continue;
      if (record.type === 'attributes') {
        if (record.target.matches(targets) &&
            (record.attributeName === 'data-mf-result-name' || record.target.hasAttribute('title'))) {
          if (record.target === anchor && active) show(anchor);
          else bind(record.target);
        }
        continue;
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        // Thousands of unlabelled primitives can be repainted in a scientific
        // plot. Their parent handles, SVG titles and result text are sufficient.
        if (node.namespaceURI === svgNS && !node.childNodes.length &&
            !node.hasAttribute('data-handle') && !node.hasAttribute('data-mf-result') && !node.hasAttribute('title')) continue;
        if (node.matches(scanSelector)) prepare(node);
        if (node.childElementCount && !node.closest('math,.katex,[data-mf-hint-bank]')) {
          node.querySelectorAll(scanSelector).forEach(prepare);
        }
      }
    }
  });
  observer.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'data-mf-result-name']});
  function fieldFor(node) {
    if (!node?.closest || bank.contains(node)) return null;
    const field = node.closest(targets);
    if (field && bind(field)) return field;
    const label = node.closest('label');
    if (label?.control && bind(label.control)) return label.control;
    return null;
  }

  function hide() {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    if (active) {
      active.hidden = true;
      if (active === contextTip && anchor) reference(anchor, contextTip, false);
    }
    active = anchor = null;
  }

  function position() {
    if (!anchor?.isConnected || !anchor.getClientRects().length) { hide(); return; }
    // Use the switch label when its accessible checkbox has a 1 px paint box.
    let box = anchor.getBoundingClientRect();
    if ((box.width < 4 || box.height < 4) && anchor.labels?.length) box = anchor.labels[0].getBoundingClientRect();
    const viewport = window.visualViewport;
    const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
    const right = x + (viewport?.width || innerWidth), bottom = y + (viewport?.height || innerHeight);
    const gap = 7, pad = 8;
    const width = Math.max(1, right - x - pad * 2);
    active.style.maxWidth = Math.min(320, width) + 'px';
    const size = active.getBoundingClientRect();
    const above = box.top - gap - size.height;
    const top = box.bottom + gap + size.height <= bottom - pad || above < y + pad ? box.bottom + gap : above;
    active.style.left = Math.max(x + pad, Math.min(box.left, right - size.width - pad)) + 'px';
    active.style.top = Math.max(y + pad, Math.min(top, bottom - size.height - pad)) + 'px';
  }

  function show(field) {
    if (!field || field === dismissed) return;
    const item = bind(field);
    if (!item) return;
    hide();
    anchor = field;
    active = item.tip;
    if (!item.curated) {
      active.textContent = item.text;
      reference(field, active, true);
    }
    active.hidden = false;
    position();
  }
  function later(field) {
    clearTimeout(hideTimer);
    clearTimeout(showTimer);
    if (anchor === field) return;
    if (active && field.hasAttribute('data-mf-result-target') && bind(field)?.tip === active) {
      anchor = field;
      position();
      return;
    }
    if (active) hide();
    showTimer = setTimeout(() => show(field), hoverDelay);
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || event.buttons) return;
    if (active?.contains(event.target)) { clearTimeout(hideTimer); return; }
    const next = fieldFor(event.target);
    if (next === hovering) return;
    hovering = next;
    if (next !== dismissed) dismissed = null;
    if (next) later(next);
  });
  document.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch') return;
    const next = fieldFor(event.relatedTarget);
    if (active?.contains(event.relatedTarget) || (next && next === hovering)) return;
    // Let the next control's pointerover start its own delay, even when two
    // adjacent number fields share a border.
    hovering = null;
    clearTimeout(showTimer);
    if (!next && (!anchor || anchor !== document.activeElement || !anchor.matches(':focus-visible'))) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, 160);
    }
  });
  document.addEventListener('focusin', event => {
    const field = fieldFor(event.target);
    dismissed = null;
    if (field && field !== pressedWithMouse) show(field);
    else hide();
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('keydown', event => {
    pressedWithMouse = null;
    if (event.key === 'Escape') { dismissed = anchor || hovering; hide(); }
  });
  document.addEventListener('pointerdown', event => {
    if (active?.contains(event.target)) return;
    const field = fieldFor(event.target);
    pressedWithMouse = event.pointerType === 'mouse' ? field : null;
    // Leave native pickers, selection and slider drags in full control.
    if (event.pointerType === 'touch' && field) show(field);
    else hide();
  });
  document.addEventListener('pointerup', event => {
    if (event.pointerType !== 'touch' && hovering && fieldFor(event.target) === hovering) later(hovering);
    pressedWithMouse = null;
  });
  document.addEventListener('scroll', event => {
    if (!active?.contains(event.target)) { hovering = null; hide(); }
  }, true);
  window.addEventListener('resize', () => { if (active) position(); });
  window.addEventListener('blur', hide);
})();
