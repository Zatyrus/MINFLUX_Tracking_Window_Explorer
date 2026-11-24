/* Highlight the displayed source without changing the text used by copy and search. */
(() => {
  'use strict';

  const keywords = new Set((
    'and as assert async await break class continue def del elif else except False finally for from ' +
    'global if import in is lambda None nonlocal not or pass raise return True try while with yield'
  ).split(' '));
  const python = /(?<comment>#[^\r\n]*)|(?<string>(?:\b(?:[rR][bBfF]?|[bBfF][rR]?|[uU]))?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'))|(?<number>\b0(?:[xX][\da-fA-F_]+|[oO][0-7_]+|[bB][01_]+)|(?:\b\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?[jJ]?)|(?<name>[a-zA-Z_]\w*)/g;
  const latex = /(?<comment>%[^\r\n]*)|(?<keyword>\\[a-zA-Z@]+|\\[^\r\n])|(?<number>\d+(?:\.\d+)?)/g;
  const json = /(?<string>"(?:\\[\s\S]|[^"\\])*")|(?<number>-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(?<keyword>\b(?:true|false|null)\b)/g;
  const languages = new Map([['python', python], ['latex', latex], ['tex', latex], ['json', json]]);

  function highlight(element, language) {
    const pattern = languages.get(language);
    if (!pattern) return;
    const source = element.textContent;
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of source.matchAll(pattern)) {
      const value = match[0];
      let kind = Object.keys(match.groups).find(key => match.groups[key] !== undefined);
      if (kind === 'name') {
        if (keywords.has(value)) kind = 'keyword';
        else if (/^[ \t]*\(/.test(source.slice(match.index + value.length))) kind = 'call';
        else continue;
      } else if (language === 'json' && kind === 'string' && /^\s*:/.test(source.slice(match.index + value.length))) {
        kind = 'call';
      }
      fragment.append(source.slice(cursor, match.index));
      const token = document.createElement('span');
      token.dataset.codeToken = kind;
      token.textContent = value;
      fragment.append(token);
      cursor = match.index + value.length;
    }
    if (cursor) {
      fragment.append(source.slice(cursor));
      element.replaceChildren(fragment);
    }
  }

  function start() {
    for (const article of document.querySelectorAll('[data-doc-content]')) {
      for (const code of article.querySelectorAll('pre > code')) {
        const language = /\blanguage-([\w-]+)/.exec(code.className)?.[1] || 'python';
        highlight(code, language);
      }
      for (const source of article.querySelectorAll(':is(.equation, .equation-card, [data-reader-equation]) > details code')) {
        highlight(source, 'latex');
      }
      // Running the TCP worked example replaces this specific output with raw JSON.
      const output = article.querySelector('#scienceExampleResult');
      if (output) {
        const colorResult = () => {
          if (output.childNodes.length === 1 && output.firstChild.nodeType === Node.TEXT_NODE &&
              /^\s*(?:\[|\{)/.test(output.firstChild.data)) highlight(output, 'json');
        };
        colorResult();
        new MutationObserver(colorResult).observe(output, {childList: true});
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
  else start();
})();
