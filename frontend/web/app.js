const search = document.querySelector('#search');
const category = document.querySelector('#category');
const entries = document.querySelector('#entries');
const empty = document.querySelector('#empty');

function getEntryUrl(value) {
  return new URL(value, document.baseURI);
}

const websites = catalog.map(entry => ({ ...entry, path: entry.url, url: getEntryUrl(entry.url) }));

function makeCard(entry) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'entry-card';
  if (entry.path.startsWith('works/')) {
    const project = new URL('projects.html', document.baseURI);
    project.searchParams.set('project', entry.path);
    link.href = project.href;
  } else {
    link.href = entry.url.href;
  }
  link.target = '_top';

  const label = document.createElement('span');
  label.className = 'entry-tag';
  label.textContent = entry.category;
  const title = document.createElement('h3');
  title.textContent = entry.title;
  const member = document.createElement('span');
  member.className = 'entry-member';
  member.textContent = entry.member;
  link.append(label, title, member);

  if (entry.description) {
    const description = document.createElement('p');
    description.textContent = entry.description;
    link.append(description);
  }
  item.append(link);
  return item;
}

function render() {
  const terms = search.value.trim().toLocaleLowerCase('zh-CN').split(/\s+/).filter(Boolean);
  const matching = websites.filter(entry => {
    const text = [entry.title, entry.member, entry.category, entry.description, entry.url.hostname]
      .join(' ').toLocaleLowerCase('zh-CN');
    return (!category.value || category.value === entry.category) && terms.every(term => text.includes(term));
  });

  document.querySelector('#result-count').textContent = matching.length === websites.length
    ? `共 ${websites.length} 个网页`
    : `找到 ${matching.length} 个网页`;
  entries.replaceChildren(...matching.map(makeCard));
  entries.hidden = matching.length === 0;
  empty.hidden = matching.length > 0;
  document.querySelector('#empty-title').textContent = websites.length ? '没有匹配的网页' : '等待收录网页';
  document.querySelector('#empty-detail').textContent = websites.length
    ? '试试其他关键词，或选择全部分类。'
    : '添加成员网页后，就能在这里打开。';
}

const categories = [...new Set(websites.map(entry => entry.category))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
for (const name of categories) category.add(new Option(name, name));
document.querySelector('.filters').hidden = websites.length === 0;
search.addEventListener('input', render);
category.addEventListener('change', render);
render();
