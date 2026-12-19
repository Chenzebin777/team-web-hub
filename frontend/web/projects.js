const picker = document.querySelector('#project-select');
const message = document.querySelector('#project-message');
const direct = document.querySelector('#project-direct');
const openTop = document.querySelector('#project-open-top');
const note = document.querySelector('#project-note');
let frame;

function currentEntry() {
  const selected = new URL(location.href).searchParams.get('project');
  return catalog.find(item => item.url === selected) || catalog[0];
}

function showProject() {
  const entry = currentEntry();
  if (!entry) {
    note.textContent = '网页目录收录项目后，可在这里打开。';
    return;
  }

  picker.value = entry.url;
  document.title = entry.title;
  const url = new URL(entry.url, document.baseURI);
  if (!entry.url.startsWith('works/')) {
    location.replace(url.href);
    return;
  }

  frame?.remove();
  direct.href = url.href;
  direct.hidden = false;
  message.hidden = true;
  frame = document.createElement('iframe');
  frame.id = 'project-page';
  frame.title = entry.title;
  frame.src = url.href;
  message.before(frame);
}

if (window.self !== window.top) {
  document.querySelector('.site-header').hidden = true;
  note.textContent = '请在主窗口打开项目演示。';
  openTop.href = location.href;
  openTop.hidden = false;
} else {
  for (const entry of catalog) {
    picker.add(new Option(`${entry.title} · ${entry.member}`, entry.url));
  }
  picker.disabled = catalog.length === 0;
  picker.addEventListener('change', () => {
    if (!picker.value) return;
    if (!picker.value.startsWith('works/')) {
      const url = new URL(picker.value, document.baseURI);
      picker.value = currentEntry().url;
      location.assign(url.href);
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set('project', picker.value);
    if (url.href === location.href) return;
    history.pushState(null, '', url);
    showProject();
  });
  window.addEventListener('popstate', showProject);
  showProject();
}
