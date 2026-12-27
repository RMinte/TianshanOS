// Runs in print media after the standalone HTML has loaded.
async function paginate({ zh, role, version, brand, landscape, ids, guide }) {
  const elem = (tag, cls = '', html = '') => {
    const el = document.createElement(tag);
    el.className = cls;
    el.innerHTML = html;
    return el;
  };
  const draft = document.querySelector('#draft');
  const headings = [...draft.querySelectorAll('h1,h2,h3')];
  const api = role === 'api';
  if (api) {
    for (const a of draft.querySelectorAll('a[id]')) {
      const p = a.parentElement;
      p.nextElementSibling.id = a.id;
      p.remove();
    }
  } else {
    if (headings.length !== ids.length) throw Error('Unexpected heading markup');
    headings.forEach((h, i) => (h.id = ids[i]));
  }
  const root = role === 'root',
    name = api ? 'API' : root ? 'Root' : 'Admin';
  const mast = '<div class="brand">' + brand + '</div>';
  const kids = [...draft.children];
  const [title, meta, intro, links, examples, about] = kids;
  const date = api
    ? guide.revision
    : meta.innerText
        .split('·')[1]
        .trim()
        .replace(/^(Revised|修订日期)\s*/, '');
  const roleTitle = title.innerText.split(name).pop().trim();
  const stamp = api ? (zh ? '文档修订' : 'Revision') : zh ? '修订日期' : 'Revised';
  const cover = elem('div', 'page cover', '<div class="scene">' + landscape + '</div>' + mast);
  title.innerHTML = '<span>' + name + '&#160;</span>' + roleTitle;
  cover.append(
    title,
    elem('div', 'ed', '<i></i>RM-01 &nbsp; / &nbsp; ' + (zh ? '天山 OS' : 'TianshanOS')),
    elem(
      'div',
      'meta',
      `<div class="release"><strong>${zh ? '适用版本' : 'Firmware'} &nbsp;${version}</strong><span>${stamp} &nbsp;${date}</span></div>
      <p>${api ? meta.innerText.split('·')[1].trim() : zh ? '后续版本仍可参考本指南。如界面或操作有变化，请以设备页面和发布说明为准。' : 'These instructions may also apply to later versions. If the interface or steps change, check your device and the release notes.'}</p>`,
    ),
  );
  const toc = api ? document.getElementById('book-contents') : headings[2],
    idx = kids.indexOf(toc),
    cut = kids.findIndex((n) => n.matches('hr'));
  if (!toc.matches('h2') || (!api && !about.matches('h2')) || cut < idx)
    throw Error('Missing introduction or contents');
  const tocText = toc.innerText;
  function page(no) {
    const p = elem('section', 'page');
    p.append(
      elem('header', '', mast + '<span>' + name + ' &nbsp; / &nbsp; ' + roleTitle + '</span>'),
    );
    p.append(
      elem(
        'footer',
        '',
        `<a href="#${toc.id}">${tocText} &nbsp;↑</a><span>TianshanOS &nbsp; ${version} &nbsp; &nbsp; / &nbsp; &nbsp; ${String(no).padStart(2, '0')}</span>`,
      ),
    );
    document.body.append(p);
    return p;
  }
  document.body.append(cover);
  const index = page(2);
  index.classList.add('index');
  if (api) return paginateApi({ zh, draft, index, page, elem, guide, version });
  intro.className = 'intro';
  links.className = 'links';
  examples.className = 'examples';
  index.append(toc, intro, links);
  const entries = [];
  for (const el of kids.slice(idx + 1, cut)) {
    if (el.matches('p')) {
      index.append(elem('div', 'group', el.innerText));
      continue;
    }
    for (const link of el.querySelectorAll('li a')) {
      link.className = 'entry';
      entries.push(link);
      link.prepend(elem('b', '', String(entries.length).padStart(2, '0')));
      link.append(elem('span'));
      index.append(link);
    }
  }
  if (entries.length !== (root ? 18 : 10)) throw Error('Missing table of contents entry');
  const note = elem('section', 'note');
  note.append(elem('h3', '', about.innerText), ...kids.slice(6, idx));
  note.id = about.id;
  index.append(note, examples);
  const items = [];
  function wrap(node, kind = '') {
    const el = elem('div', 'unit ' + kind);
    el.append(node);
    draft.append(el);
    items.push({ el, tag: node.tagName });
  }
  for (const table of draft.querySelectorAll('table'))
    if (table.rows[0].cells.length === 3) table.className = 'triple';
  for (let i = cut + 1; i < kids.length; i++) {
    const k = kids[i];
    if (k.matches('hr')) continue;
    if (k.matches('h2')) {
      k.innerHTML = k.textContent.replace(
        /^(\d+)\. /,
        (_, d) => '<span class="number">' + d.padStart(2, '0') + '&#160;</span>',
      );
      wrap(k, 'spaced');
      continue;
    }
    if (k.matches('h3')) {
      wrap(k, 'sub');
      continue;
    }
    if (k.matches('ul,ol')) {
      const rows = [...k.children];
      for (let j = 0; j < rows.length; j++) {
        const line = k.cloneNode(false);
        if (k.matches('ol')) line.start = k.start + j;
        if (rows[j].querySelector('input')) rows[j].classList.add('task');
        line.append(rows[j]);
        wrap(line, j === rows.length - 1 ? '' : 'short');
      }
      continue;
    }
    if (k.querySelector('img')) {
      const img = k.querySelector('img'),
        id = img.alt.slice(0, 2);
      img.dataset.id = id;
      const fig = elem('figure');
      img.alt = img.alt.slice(3);
      const caption = kids[++i].textContent;
      if (!caption || caption !== img.alt) throw Error('Mismatched caption for ' + id);
      fig.append(img, elem('figcaption', '', caption));
      if (id === '03' || id === '04') {
        const row = elem('div', 'compare'),
          aside = elem('aside');
        if (id === '03') {
          if (!kids[i + 1].matches('table')) throw Error('Expected TTI comparison');
          aside.append(kids[++i]);
        } else {
          while (kids[i + 1]?.matches('p,blockquote')) aside.append(kids[++i]);
        }
        row.append(fig, aside);
        wrap(row);
      } else wrap(fig);
      continue;
    }
    wrap(k);
  }
  await document.fonts.ready;
  await Promise.all([...document.images].map((i) => i.decode()));
  const max = 903;
  while (
    examples.getBoundingClientRect().bottom >
    index.querySelector('footer').getBoundingClientRect().top - 6
  ) {
    const size = parseFloat(getComputedStyle(note).fontSize);
    if (size < 12.1) throw Error('Contents overflow ' + role);
    note.style.fontSize = size - 0.3 + 'px';
  }
  // Find a sequence of breaks that keeps titles and their first block together.
  // A two-line continuation beats a nearly blank page only if it can't stay with its list.
  const n = items.length,
    cost = Array(n + 1).fill(Infinity),
    end = [];
  cost[n] = 0;
  for (const it of items) it.h = it.el.getBoundingClientRect().height;
  for (let i = n - 1; i >= 0; i--) {
    let h = 0;
    for (let j = i; j < n; j++) {
      h += items[j].h;
      if (h > max) break;
      if (/^H[23]$/.test(items[j].tag)) continue;
      const next = items[j + 1]?.tag;
      const gap = (max - h) / max;
      let penalty = 80 + gap * gap * (next ? 325 : 90);
      if (next === 'H2') penalty -= 90;
      else if (next === 'H3') penalty -= 36;
      else if (next && next === items[j].tag && ['OL', 'UL'].includes(next)) penalty += 72;
      if (next === 'FIGURE' || items[j].tag === 'FIGURE') penalty += 20;
      if (
        next === 'UL' &&
        items[j + 1].el.querySelector('.task') &&
        !items[j].el.querySelector('.task')
      )
        penalty += 225;
      if (next === 'TABLE' && items[j].tag === 'P') penalty += 120;
      if (h < 240) penalty += 120;
      const score = cost[j + 1] + penalty;
      if (score < cost[i]) {
        end[i] = j + 1;
        cost[i] = score;
      }
    }
  }
  if (!end[0])
    throw Error(
      'Block too large: ' + items.filter((x) => x.h > max).map((x) => x.el.innerText.slice(0, 50)),
    );
  const stats = [];
  let no = 3;
  for (let i = 0; i < n; i = end[i]) {
    const p = page(no),
      flow = elem('article', 'flow');
    p.append(flow);
    for (const item of items.slice(i, end[i])) flow.append(item.el);
    for (const link of entries)
      if (p.contains(document.getElementById(decodeURIComponent(link.hash.slice(1)))))
        link.lastElementChild.textContent = no;
    stats.push([no, Math.round(flow.getBoundingClientRect().height), flow.innerText.slice(0, 36)]);
    no++;
  }
  draft.remove();
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    if (!document.getElementById(decodeURIComponent(link.hash.slice(1))))
      throw Error('Broken anchor ' + link.hash);
  }
  for (const e of document.querySelectorAll('.flow, .unit, td, .compare, figcaption, .entry')) {
    if (e.scrollWidth > e.clientWidth + 2) throw Error('Overflow ' + e.innerText.slice(0, 64));
  }
  if (entries.some((a) => !a.lastElementChild.textContent)) throw Error('Missing page number');
  return stats;
}
