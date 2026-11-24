/* Search each reading page independently and preserve the accessible equation renderings. */
(function (root) {
  "use strict";
  const maximumHighlights = 500;
  const blockElements = "h1,h2,h3,h4,p,li,dt,dd,td,th,pre,summary,nav a,details > code";

  function buildContents(doc) {
    const toc = doc.querySelector(".science-toc");
    if (!toc) return;
    const links = toc.querySelector("nav");
    const sections = toc.parentElement.querySelectorAll(":scope > section[id]");
    for (const section of sections) {
      const heading = section.querySelector("h2,h3");
      if (!heading) continue;
      const link = doc.createElement("a");
      link.href = "#" + section.id;
      link.textContent = heading.textContent.trim();
      links.append(link);
    }
    const count = links.childElementCount;
    toc.querySelector("summary").textContent = `Contents · ${count} sections`;
    toc.hidden = count === 0;
  }

  // Adjacent inline elements in one paragraph form one searchable passage.
  // A new block, equation rendering, or control starts a fresh passage.
  function passages(doc, content) {
    const walker = doc.createTreeWalker(content, root.NodeFilter.SHOW_TEXT);
    const list = [];
    let active = null;
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const parent = node.parentElement;
      if (parent.closest("svg,.katex,button,script,style")) {
        active = null;
        continue;
      }
      const block = parent.closest(blockElements) || parent;
      if (!active || active.block !== block) {
        active = {block, text: "", spans: []};
        list.push(active);
      }
      const start = active.text.length;
      active.text += node.data;
      active.spans.push({node, start, end: active.text.length});
    }
    return list;
  }

  function install(doc) {
    buildContents(doc);
    doc.querySelectorAll(".reading-search").forEach((bar) => {
      const content = bar.parentElement.querySelector(".info-block");
      const input = bar.querySelector("input"), output = bar.querySelector("output");
      const previous = bar.querySelector('[data-search-action="previous"]');
      const next = bar.querySelector('[data-search-action="next"]');
      let groups = [], current = -1, total = 0;

      function report() {
        previous.disabled = next.disabled = groups.length === 0;
        if (!input.value.trim()) output.textContent = "Type to search";
        else if (!total) output.textContent = "No matches";
        else {
          const position = current < 0 ? "" : (current + 1) + " / ";
          const limit = total > groups.length ? ` (first ${groups.length} highlighted)` : "";
          output.textContent = `${position}${total} ${total === 1 ? "match" : "matches"}${limit}`;
        }
      }

      function clearMarks() {
        const parents = new Set();
        for (const group of groups) {
          for (const mark of group) {
            parents.add(mark.parentNode);
            mark.replaceWith(doc.createTextNode(mark.textContent));
          }
        }
        parents.forEach(parent => parent.normalize());
        groups = [];
        current = -1;
        total = 0;
      }

      function search() {
        clearMarks();
        const query = input.value.trim();
        if (!query) {
          report();
          return;
        }
        // Match layout whitespace naturally, including a source newline before a bold word.
        const literal = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
        const pattern = new RegExp(literal, "giu");
        const parts = new Map();
        for (const passage of passages(doc, content)) {
          let firstSpan = 0;
          for (const hit of passage.text.matchAll(pattern)) {
            total++;
            if (groups.length >= maximumHighlights) continue;
            const group = [];
            groups.push(group);
            const end = hit.index + hit[0].length;
            while (firstSpan < passage.spans.length && passage.spans[firstSpan].end <= hit.index) firstSpan++;
            for (let i = firstSpan; i < passage.spans.length && passage.spans[i].start < end; i++) {
              const span = passage.spans[i];
              if (!parts.has(span.node)) parts.set(span.node, []);
              parts.get(span.node).push({group, start: Math.max(0, hit.index-span.start), end: Math.min(end,span.end)-span.start});
            }
          }
        }
        for (const [node, hits] of parts) {
          const value = node.data, fragment = doc.createDocumentFragment();
          let last = 0;
          for (const hit of hits) {
            fragment.append(doc.createTextNode(value.slice(last,hit.start)));
            const mark = doc.createElement("mark");
            mark.dataset.readingMatch = "";
            mark.textContent = value.slice(hit.start,hit.end);
            hit.group.push(mark);
            fragment.append(mark);
            last = hit.end;
          }
          fragment.append(doc.createTextNode(value.slice(last)));
          node.replaceWith(fragment);
        }
        report();
      }

      function move(delta) {
        if (!groups.length) return;
        if (current >= 0) groups[current].forEach(mark => mark.classList.remove("search-current"));
        current = current < 0 ? (delta > 0 ? 0 : groups.length-1) : (current + delta + groups.length) % groups.length;
        const group = groups[current];
        group.forEach(mark => mark.classList.add("search-current"));
        for (let parent = group[0].parentElement; parent && parent !== content; parent = parent.parentElement) {
          if (parent.tagName === "DETAILS") parent.open = true;
        }
        group[0].scrollIntoView?.({block:"center", behavior:"auto"});
        report();
      }

      input.addEventListener("input",search);
      input.addEventListener("keydown",event => {
        if (event.key === "Enter") {
          event.preventDefault();
          move(event.shiftKey ? -1 : 1);
        } else if (event.key === "Escape") {
          input.value = "";
          search();
        }
      });
      previous.addEventListener("click",() => move(-1));
      next.addEventListener("click",() => move(1));
      bar.querySelector('[data-search-action="clear"]').addEventListener("click",() => {
        input.value = "";
        search();
        input.focus();
      });
      report();
    });
  }
  root.MFXReading = { install };
})(globalThis);
