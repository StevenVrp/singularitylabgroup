let supabaseClient;
let revision = 0;

/* ---------- Auth ---------- */
document.addEventListener('DOMContentLoaded', async () => {
    try {
        supabaseClient = createLabAuthClient();
        const ONE_DAY = 24 * 60 * 60 * 1000;
        const loginTime = localStorage.getItem('login_time');
        const elapsed = Date.now() - Number(loginTime);
        const loginURL = '/login/?next=' + encodeURIComponent('/lessons/' + location.hash);
        if (!loginTime || !Number.isFinite(elapsed) || elapsed < 0 || elapsed >= ONE_DAY) {
            await supabaseClient.auth.signOut();
            return location.replace(loginURL);
        }
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (!session) return location.replace(loginURL);
        setLibrary(session.user.id);
        window.addEventListener('hashchange', renderRoute);
        renderRoute();
    } catch {
      document.querySelector('#app').innerHTML = '<p role="alert">Unable to check sign-in. <a href="/login/">Sign in again</a></p>';
    }
});

/* ---------- Helpers ---------- */
async function exists(url) {
    try { return (await fetch(url, { method: 'HEAD' })).ok; } catch { return false; }
}
async function detect(folder, exts) {
    for (const e of exts) {
        const p = `/lessons/files/${folder}/${folder}.${e}`;
        if (await exists(p)) return p;
    }
    return null;
}
function escapeText(value) {
    return value.replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
}

async function renderRoute() {
    const id = ++revision;
    const [path, encodedFolder] = location.hash.slice(1).split('/');
    const type = path === 'discovery' ? 'discovery' : 'standard';
    const app = document.getElementById('app');

    app.setAttribute('aria-busy', 'true');
    app.innerHTML = '<p role="status" class="p-10">Loading lessons…</p>';
    try {
        const file = type === 'discovery' ? 'discovery.json' : 'lessons.json';
        const res = await fetch('/lessons/files/' + file);
        if (!res.ok) throw new Error('Catalog unavailable');
        const folders = await res.json();
        if (id !== revision) return;
        const folder = folders.find(name => encodeURIComponent(name) === encodedFolder);
        if (folder) await loadLesson(folder, type, id);
        else showCurriculum(type, folders);
        if (id === revision) window.scrollTo(0, 0);
    } catch {
        if (id !== revision) return;
        app.innerHTML = '<div class="p-10"><p role="alert">Could not load this learning path.</p><button class="underline mt-3" id="retry-catalog">Try again</button></div>';
        document.getElementById('retry-catalog').addEventListener('click', renderRoute);
    } finally {
        if (id === revision) app.removeAttribute('aria-busy');
    }
}

let saved = new Set();
let storageKey;
function setLibrary(userId) {
  storageKey = 'singularity.bookmarks.'+userId;
  try { saved = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]')); } catch {}
}
function bookmark(folder) {
  const button = document.createElement('button');
  function label() {
    button.setAttribute('aria-pressed',String(saved.has(folder)));
    button.setAttribute('aria-label','Save '+titleOf(folder)+' on this device');
    button.textContent = saved.has(folder) ? '✓ Saved' : 'Save';
  }
  label();
  button.onclick = () => {
    const next = new Set(saved);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    try {
      localStorage.setItem(storageKey,JSON.stringify([...next]));
      saved = next;
      label();
      document.querySelector('#only-saved')?.dispatchEvent(new Event('change'));
    } catch { button.textContent = 'Storage unavailable'; }
  };
  return button;
}
const titleOf = folder => folder.replace(/^NEW_/,'').replaceAll('_',' ');
function showCurriculum(type, lessons) {
  const app = document.querySelector('#app');
  document.title = 'Lessons · Singularity Lab';
  app.innerHTML = `
    <h1>Lessons</h1>
    <div class="filters">
      <nav aria-label="Lesson collections">
        <a href="#standard">Standard</a><a href="#discovery">Discovery</a>
      </nav>
      <input type="search" aria-label="Find a lesson" placeholder="Find a lesson">
      <label><input id="only-saved" type="checkbox"> Saved on this device</label>
    </div>
    <p role="status"></p><div class="collection"></div>`;
  app.querySelector('a[href="#'+type+'"]').setAttribute('aria-current','page');
  const list = app.querySelector('.collection');
  for (const [i,folder] of lessons.entries()) {
    const item = document.createElement('article');
    const link = document.createElement('a');
    link.href = '#'+type+'/'+encodeURIComponent(folder);
    link.innerHTML = '<span>'+String(i+1).padStart(2,'0')+'</span><h2>'+escapeText(titleOf(folder))+'</h2>';
    item.append(link,bookmark(folder));
    list.append(item);
  }
  const input = app.querySelector('input[type=search]');
  const check = app.querySelector('#only-saved');
  function filter() {
    const term = input.value.toLowerCase().trim();
    let count = 0;
    lessons.forEach((folder,i) => {
      const match = (!check.checked || saved.has(folder)) && titleOf(folder).toLowerCase().includes(term);
      list.children[i].hidden = !match;
      if (match) count++;
    });
    app.querySelector('[role=status]').textContent = count ? count+' of '+lessons.length+' lessons' : 'No matches in this collection. Try another search or filter.';
  }
  input.oninput = check.onchange = filter;
  filter();
}

async function loadLesson(folder, type, id) {

    const [image, video, ppt, notes, details] = await Promise.all([
        detect(folder, ['png','jpg','jpeg']),
        detect(folder, ['mp4','mov']),
        detect(folder, ['pptx','ppt']),
        detect(folder, ['docx','doc']),
        fetch(`/lessons/files/${folder}/description.txt`)
            .then(response => response.ok ? response.text() : '').catch(() => '')
    ]);
    if (id !== revision) return;
    const description = details.split(/iframevideohere:/i)[0].trim();
    const source = details.match(/iframevideohere:[\s\S]*?<iframe[^>]*src="([^"]+)"/i)?.[1];
    const bili = source && /^(https:)?\/\/player\.bilibili\.com\//i.test(source) ? escapeText(source) : '';
    document.title = folder.replace(/^NEW_/, '').replaceAll('_', ' ') + ' · Singularity Lab';
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="back"><a href="#${type}">← All ${type} lessons</a></div>
      <article class="lesson">
        <h1>${escapeText(titleOf(folder))}</h1>
        <p>${escapeText(description)}</p>
        ${image ? `<img class="cover" src="${image}" alt="">` : ''}
      </article>
      ${(video || bili) ? `<h2>Lesson video</h2>
        ${video ? `<video controls src="${video}"></video>` :
          `<iframe title="Lesson video" src="${bili}" allowfullscreen></iframe>`}` : ''}
      ${(ppt || notes) ? `<h2>Downloads</h2><div class="downloads">
        ${ppt ? `<a href="${ppt}" download>Presentation slides ↓</a>` : ''}
        ${notes ? `<a href="${notes}" download>Guided notes ↓</a>` : ''}
      </div>` : ''}`;
    app.querySelector('.back').append(bookmark(folder));
}
