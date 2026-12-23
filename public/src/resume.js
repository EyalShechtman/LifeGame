// Keep all content in the HTML for printing, search and script-free readers.
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const entries = [];
  const active = new Map();

  // Reinsert the original elements in reading order to preserve links and
  // listeners. A list item enters the DOM with its first words, never empty.
  function* reveal(parent) {
    const children = [...parent.childNodes];
    parent.replaceChildren();
    for (const node of children) {
      if (node.nodeType === Node.TEXT_NODE) {
        const chunks = node.data.match(/(?:\s*\S+\s*){1,2}/g);
        if (!chunks) {
          parent.append(node);
          continue;
        }
        node.data = '';
        parent.append(node);
        for (const chunk of chunks) {
          node.appendData(chunk);
          yield;
        }
      } else {
        parent.append(node);
        if (node.matches('img, video, .strip, .posts a')) yield;
        else yield* reveal(node);
      }
    }
  }

  function stream(panel) {
    if (reduced.matches) return;
    const words = panel.textContent.trim().split(/\s+/).length;
    const interval = Math.min(70, 5800 / Math.max(1, words));
    const steps = reveal(panel);
    const start = performance.now();
    let frame, count = 0;
    function finish() {
      cancelAnimationFrame(frame);
      while (!steps.next().done) { /* flush on skip or collapse */ }
      panel.classList.remove('streaming');
      panel.removeAttribute('aria-busy');
      active.delete(panel);
    }
    function tick(now) {
      const due = 1 + Math.floor((now-start) / interval);
      while (count < due) {
        if (steps.next().done) return finish();
        count++;
      }
      frame = requestAnimationFrame(tick);
    }
    active.set(panel,finish);
    panel.setAttribute('aria-busy','true');
    panel.classList.add('streaming');
    tick(start);
  }

  for (const [i,lead] of [...document.querySelectorAll('.entry .lead')].entries()) {
    const article = lead.closest('article');
    const panel = document.createElement('div');
    panel.id = 'experience-'+i;
    panel.className = 'story-body';
    while (lead.nextSibling) panel.append(lead.nextSibling);
    const button = document.createElement('button');
    button.className = 'reveal';
    button.append(...lead.childNodes);
    button.setAttribute('aria-controls',panel.id);
    lead.replaceWith(button,panel);
    const entry = { panel,
      get open(){ return !panel.hidden; },
      show(open,animate=false) {
        active.get(panel)?.();
        panel.hidden = !open;
        button.setAttribute('aria-expanded',String(open));
        article.classList.toggle('expanded',open);
        if (open && animate) stream(panel);
      }
    };
    entries.push(entry);
    entry.show(false);
    button.onclick = () => entry.show(!entry.open,true);
    panel.addEventListener('pointerdown',()=>active.get(panel)?.());
    panel.addEventListener('focusin',()=>active.get(panel)?.());
  }
  function followAnchor() {
    finishAll();
    const target = document.getElementById(location.hash.slice(1));
    // Preserve older annual timeline links.
    if (location.hash === '#projects-2025' || location.hash === '#projects-2026') {
      document.getElementById(location.hash.endsWith('5') ? 'project-pictur' : 'project-panenka').scrollIntoView();
      return;
    }
    if (target?.matches('#projects article, article[id^=hack-]')) {
      const entry = entries.find(e=>target.contains(e.panel));
      if (entry && !entry.open) entry.show(true,true);
    }
    const body = target?.closest('.story-body');
    if (body?.hidden) {
      entries.find(e=>e.panel===body)?.show(true);
      target.scrollIntoView();
    }
  }
  const finishAll = () => { for (const finish of active.values()) finish(); };
  followAnchor();
  addEventListener('hashchange',followAnchor);
  // Clicking a dot again after collapsing its entry does not fire hashchange.
  for (const dot of document.querySelectorAll('.project-dot,.hack-dot,.result-row')) {
    dot.addEventListener('click', () => {
      if (dot.getAttribute('href') === location.hash) followAnchor();
    });
  }
  reduced.addEventListener('change',finishAll);
  addEventListener('beforeprint',finishAll);
  addEventListener('keydown',e=>{ if(e.key==='Escape') finishAll(); });
})();
