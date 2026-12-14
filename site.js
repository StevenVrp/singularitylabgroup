(() => {
  const nav = document.querySelector('.site-head');
  const menu = nav.querySelector('nav');
  const toggle = nav.querySelector('[aria-controls]');
  function expand(value) {
    toggle.setAttribute('aria-expanded', String(value));
    menu.classList.toggle('expanded', value);
  }
  toggle.onclick = () => expand(!menu.classList.contains('expanded'));
  document.addEventListener('click', e => { if (!toggle.contains(e.target)) expand(false); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.classList.contains('expanded')) {
      expand(false);
      toggle.focus();
    }
  });
  nav.addEventListener('focusout', e => { if (e.relatedTarget && !nav.contains(e.relatedTarget)) expand(false); });
  const account = nav.querySelector('.account');
  try {
    const age = Date.now() - Number(localStorage.getItem('login_time'));
    if (age >= 0 && age < 86400000) account.textContent = 'Account';
  } catch {}
  createFinder({
    placeholder: 'Search lessons, tools and the team',
    shortcuts: [
      ['All lessons','/lessons/','Learn'],['Discovery lessons','/lessons/#discovery','Learn'],
      ['Study Assistant Pro','https://study.singularitylabgroup.org/','Study','desk planner periodic table'],
      ['Equationarium','https://study.singularitylabgroup.org/equationarium/','Physics','experiments'],
      ['Function Wars','/home/#functionwars','Math'],['Community','/community/','Discuss'],
      ['Meet the team','/home/#members','About'],['Join the lab','/home/#join','Contact'],['FAQs','/home/#community','Help']
    ],
    load: () => Promise.all(['standard','discovery'].map(async type => {
      const res = await fetch('/lessons/files/' + (type === 'standard' ? 'lessons' : type) + '.json');
      const items = await res.json();
      return items.map(item => [item.replace(/^NEW_/,'').replaceAll('_',' '),'/lessons/#'+type+'/'+encodeURIComponent(item),type === 'standard'?'Lesson':'Discovery']);
    })).then(groups => groups.flat())
  });
})();
