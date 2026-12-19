const picker = document.querySelector('#project-select');
const message = document.querySelector('#project-message');
const direct = document.querySelector('#project-direct');
const external = document.querySelector('#project-external');
const title = document.querySelector('#project-title');
const note = document.querySelector('#project-note');
let frame;

function showProject() {
  const selected = new URL(location.href).searchParams.get('project');
  const entry = catalog.find(item => item.url === selected) || catalog[0];
  if (!entry) {
    note.textContent = '网页目录收录项目后，可在这里打开。';
    return;
  }

  picker.value = entry.url;
  document.title = entry.title;
  const url = new URL(entry.url, document.baseURI);
  const hostedHere = entry.url.startsWith('works/');

  frame?.remove();
  frame = null;
  direct.href = url.href;
  direct.hidden = !hostedHere;
  message.hidden = hostedHere;
  external.hidden = hostedHere;
  if (hostedHere) {
    frame = document.createElement('iframe');
    frame.id = 'project-page';
    frame.title = entry.title;
    frame.src = url.href;
    message.before(frame);
  } else {
    title.textContent = entry.title;
    note.textContent = entry.description || `${entry.member} 的演示托管在独立网站。`;
    external.href = url.href;
  }
}

if (window.self !== window.top) {
  document.querySelector('.site-header').hidden = true;
  note.textContent = '请在主窗口打开项目演示。';
  external.href = location.href;
  external.target = '_top';
  external.textContent = '在主窗口打开';
  external.hidden = false;
} else {
  for (const entry of catalog) {
    picker.add(new Option(`${entry.title} · ${entry.member}`, entry.url));
  }
  picker.disabled = catalog.length === 0;
  picker.addEventListener('change', () => {
    const url = new URL(location.href);
    url.searchParams.set('project', picker.value);
    if (url.href === location.href) return;
    history.pushState(null, '', url);
    showProject();
  });
  window.addEventListener('popstate', showProject);
  showProject();
}
