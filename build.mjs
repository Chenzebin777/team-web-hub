import { cp, lstat, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const frontend = join(root, 'frontend');
const members = join(frontend, 'members');
const dist = join(root, 'dist');
const staging = await mkdtemp(join(root, '.build-'));
const output = join(staging, 'dist');
const previous = join(staging, 'previous');

async function statIfPresent(path) {
  return lstat(path).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
}

function readString(value, field, context, optional = false) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string' || (!optional && !value.trim())) {
    throw new Error(`${context} 的 ${field} 需要填写文字。`);
  }
  return value.trim();
}

async function entryUrl(page, site, memberId, context) {
  if (page.url !== undefined && page.path !== undefined) {
    throw new Error(`${context} 同时填写了 url 和 path，请保留一个。`);
  }
  if (page.url !== undefined) {
    const value = readString(page.url, 'url', context);
    const url = URL.parse(value);
    if (!/^https?:\/\//i.test(value) || !url || url.username || url.password) {
      throw new Error(`${context} 的 url 需要使用完整的 HTTP 或 HTTPS 网址。`);
    }
    return url.href;
  }

  const entryPath = readString(page.path, 'path', context);
  const parts = entryPath.split('/');
  if (!/\.html?$/i.test(entryPath) || parts.some(part => !part || part === '.' || part === '..' || /[\\:]/.test(part))) {
    throw new Error(`${context} 的 path 需要指向 site 目录内的 HTML 文件。`);
  }
  const file = await statIfPresent(join(site, ...parts));
  if (!file?.isFile()) throw new Error(`${context} 找不到 site/${entryPath}。`);
  return `works/${memberId}/${parts.map(encodeURIComponent).join('/')}`;
}

async function build() {
  await cp(join(frontend, 'web'), output, { recursive: true });
  const catalog = [];
  const directories = (await readdir(members, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const { name: memberId } of directories) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(memberId)) {
      throw new Error(`成员目录名 ${memberId} 需要使用小写字母、数字和连字符。`);
    }
    const base = join(members, memberId);
    const context = `frontend/members/${memberId}/pages.json`;
    const data = JSON.parse(await readFile(join(base, 'pages.json'), 'utf8').then(text => text.replace(/^\uFEFF/, '')));
    const member = readString(data?.member, 'member', context);
    if (!Array.isArray(data.pages)) throw new Error(`${context} 需要填写 pages 数组。`);

    const site = join(base, 'site');
    for (const [index, page] of data.pages.entries()) {
      const record = `${context} 第 ${index + 1} 条网页`;
      catalog.push({
        member,
        title: readString(page?.title, 'title', record),
        category: readString(page.category, 'category', record, true) || '其他',
        description: readString(page.description, 'description', record, true),
        url: await entryUrl(page, site, memberId, record),
      });
    }

    if ((await statIfPresent(site))?.isDirectory()) {
      await cp(site, join(output, 'works', memberId), { recursive: true });
    }
  }

  await writeFile(join(output, 'catalog.js'), `const catalog = ${JSON.stringify(catalog, null, 2)};\n`);
  console.log(`已生成 ${catalog.length} 个网页入口。`);
}

let retainStaging = false;
try {
  await build();
  const current = await statIfPresent(dist);
  if (current && !current.isDirectory()) throw new Error('dist 需要是一个目录。');
  if (current) await rename(dist, previous);
  try {
    await rename(output, dist);
  } catch (error) {
    if (current) {
      retainStaging = true;
      await rename(previous, dist);
      retainStaging = false;
    }
    throw error;
  }
} finally {
  if (!retainStaging && resolve(staging).startsWith(join(root, '.build-'))) {
    await rm(staging, { recursive: true, force: true });
  }
}
