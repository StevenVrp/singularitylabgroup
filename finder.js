// Shared keyboard and touch navigation. Only index public catalog entries.
window.createFinder = function ({placeholder, shortcuts, load}) {
  const box = document.createElement('dialog');
  box.className = 'finder';
  box.setAttribute('aria-label', 'Quick search');
  box.innerHTML = '<form method="dialog"><input type="search" autocomplete="off" autofocus><button>Close</button></form><div class="hits"></div><small role="status"></small>';
  document.body.append(box);
  const input = box.querySelector('input'), list = box.querySelector('.hits');
  input.placeholder = placeholder;
  input.setAttribute('aria-label', placeholder);
  let entries = shortcuts, pending = false, ready = false, failed = false;
  function show() {
    const q = input.value.toLowerCase().trim();
    const matches = q ? entries.map(([name, url, tag, terms='']) => {
      const title = name.toLowerCase();
      const index = [title, tag.toLowerCase(), terms.toLowerCase()].join(' ');
      const rank = terms.toLowerCase().split('|').includes(q) || title === q ? 0 :
        title.startsWith(q) ? 1 : title.includes(q) ? 2 : q.split(/\s+/).every(word => index.includes(word)) ? 3 : 4;
      return {name, url, tag, rank};
    }).filter(row => row.rank < 4).sort((a,b) => a.rank-b.rank)
      : shortcuts.map(([name,url,tag]) => ({name,url,tag}));
    list.replaceChildren();
    for (const {name, url, tag} of matches) {
      const a = document.createElement('a'), hint = document.createElement('span');
      a.href = url;
      hint.textContent = tag;
      a.append(name, hint);
      a.onclick = () => box.close();
      list.append(a);
    }
    list.scrollTop = 0;
    box.querySelector('small').textContent = pending ? 'Loading catalog…' : failed ?
      'Some results are unavailable. Reopen search to retry.' :
      !q ? 'Quick links' : matches.length ? matches.length + (matches.length===1?' result':' results') : 'No matches. Try a different keyword.';
  }
  async function open() {
    if (!box.open) {
      input.value = '';
      box.showModal();
      input.focus();
    }
    if (ready || pending) return show();
    pending = true;
    show();
    try {
      entries = shortcuts.concat(await load());
      ready = true;
      failed = false;
    } catch { failed = true; }
    pending = false;
    show();
  }
  input.oninput = show;
  box.onclick = event => {
    if (event.target === box) box.close();
  };
  box.onkeydown = event => {
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      list.firstElementChild?.click();
    }
    if (['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const items = [input, ...list.children];
      const index = items.indexOf(event.target);
      items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
    }
  };
  document.addEventListener('keydown', event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]:not(.finder),.modal.active')) {
      event.preventDefault();
      open();
    }
  });
  document.querySelectorAll('[data-find]').forEach(btn => btn.addEventListener('click',open));
};
