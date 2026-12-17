const picker = document.querySelector('#project-select');
const frame = document.querySelector('#project-page');
const message = document.querySelector('#project-message');
const direct = document.querySelector('#project-direct');
const external = document.querySelector('#project-external');
const title = document.querySelector('#project-title');
const note = document.querySelector('#project-note');

for (const entry of catalog) {
  picker.add(new Option(`${entry.title} · ${entry.member}`, entry.url));
}
picker.disabled = catalog.length === 0;

function showProject() {
  const selected = new URL(location.href).searchParams.get('project');
  const entry = catalog.find(item => item.url === selected) || catalog[0];
  if (!entry) {
    note.textContent = '首页收录项目后，可在这里打开。';
    return;
  }

  picker.value = entry.url;
  document.title = `${entry.title} · 科创网页汇`;
  const url = new URL(entry.url, document.baseURI);
  const hostedHere = entry.url.startsWith('works/');

  direct.href = url.href;
  direct.hidden = !hostedHere;
  message.hidden = hostedHere;
  frame.hidden = !hostedHere;
  external.hidden = hostedHere;
  if (hostedHere) {
    frame.title = entry.title;
    frame.src = url.href;
  } else {
    title.textContent = entry.title;
    note.textContent = entry.description || `${entry.member} 的演示托管在独立网站。`;
    external.href = url.href;
  }
}

picker.addEventListener('change', () => {
  const url = new URL(location.href);
  url.searchParams.set('project', picker.value);
  location.assign(url);
});
showProject();
