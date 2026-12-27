// Runs after the shared cover and page furniture have been created.
async function paginateApi({ zh, draft, index, page, elem, guide, version }) {
  const toc = draft.querySelector('#book-contents');
  const [meta, intro, support] = draft.children;
  const list = toc.nextElementSibling;
  const examples = list.nextElementSibling;
  const appendix = [...examples.querySelectorAll('a')];
  const start = examples.nextElementSibling;
  const entries = [...list.querySelectorAll('a'), ...appendix];
  const overview = elem('a');
  overview.textContent = start.textContent;
  overview.href = '#' + start.id;
  entries.unshift(overview);
  const numbers = new Map();
  index.append(toc, intro);
  intro.className = 'intro';
  meta.remove();
  entries.forEach((a, i) => {
    const number = appendix.includes(a)
      ? String.fromCharCode(65 + appendix.indexOf(a))
      : String(i).padStart(2, '0');
    if (i) numbers.set(a.hash.slice(1), number);
    a.className = 'entry';
    a.prepend(elem('b', '', i ? number : ''));
    a.append(elem('span'));
    index.append(a);
  });
  support.className = 'note';
  index.append(support);
  list.remove();
  examples.remove();

  if (guide.commit) {
    for (const a of appendix) {
      const title = document.getElementById(a.hash.slice(1));
      const link = elem(
        'a',
        'source',
        zh ? '在 GitHub 上复制完整源码' : 'Copy the complete file on GitHub',
      );
      link.href =
        'https://github.com/RMinte/TianshanOS/blob/' +
        guide.commit +
        '/docs/api-guides/' +
        version +
        '/examples/' +
        title.textContent;
      const line = elem('p');
      line.append(link);
      title.after(line);
    }
  }

  const methods = [
    ...draft.querySelectorAll('h3[id^="part-reference-"]:not([id^="part-reference-readme-"])'),
  ];
  if (methods.length !== guide.count) throw Error('Missing API details');
  for (const h of methods) {
    h.className = 'method';
    const title = h.nextElementSibling;
    title.className = 'summary';
    const route = title.nextElementSibling;
    route.className = 'route';
    route.querySelectorAll('br')[1].replaceWith('　　 ');
  }
  for (const label of draft.querySelectorAll('h4')) {
    // Keep the PDF outline at chapter, topic and API depth.
    label.replaceWith(elem('div', 'label', label.innerHTML));
  }
  for (const a of draft.querySelectorAll('p > a:only-child[href="#book-contents"]'))
    a.parentElement.remove();

  // Fixed columns let a table resume on the next page with the same header and widths.
  const numbered = [];
  for (const table of draft.querySelectorAll('table')) {
    const cols = table.rows[0].cells.length;
    const link = table.rows[1].cells[0].querySelector('a[href^="#part-reference-"]');
    if (link) {
      table.className = cols === 4 ? 'catalog' : 'group';
      table.rows[0].append(elem('th', '', zh ? '页码' : 'Page'));
      for (const row of table.tBodies[0].rows) {
        const a = row.cells[0].querySelector('a').cloneNode(false);
        a.textContent = '000';
        row.insertCell().append(a);
        numbered.push(a);
      }
    } else if (cols === 5) {
      table.className = table.rows[1].cells[0].querySelector('code') ? 'params' : 'routes';
    }
  }
  for (const h of draft.querySelectorAll('h2')) {
    if (numbers.has(h.id)) h.prepend(elem('span', 'number', numbers.get(h.id) + '\u00a0'));
  }
  // Keep complete lines selectable. Split only the long source listings.
  for (const pre of draft.querySelectorAll('pre')) {
    const code = pre.firstChild;
    const lang = code.className.slice('language-'.length);
    let source = code.textContent.replace(/\n$/, '');
    if (lang === 'json' && source.split('\n').some((line) => line.length > 85))
      source = JSON.stringify(JSON.parse(source), null, 2);
    // The inline Python import can end with a newline inside the shell quotes.
    if (lang === 'sh') source = source.replace(/(python3 -c 'import [\w,]+;) (?=print\()/g, '$1\n');
    const lines = source.split('\n');
    const chunks = Math.ceil(lines.length / 44);
    const caption = pre.previousElementSibling;
    let label = { json: 'JSON', sh: 'Shell', js: 'JavaScript', python: 'Python' }[lang];
    if (caption?.matches('.label')) {
      label = caption.textContent + '    /    ' + label;
      caption.remove();
    }
    let i = 0;
    for (let left = chunks; left > 0; left--) {
      let end = i + Math.ceil((lines.length - i) / left);
      // Avoid leaving a function signature or a control statement at the foot of a page.
      if (left > 1) {
        const seam = lines
          .slice(end - 3, end + 4)
          .findIndex((line) => /^(def |    ws\.on\w+ =)/.test(line));
        if (seam >= 0) end += seam - 3;
        else if (/[:{]$/.test(lines[end - 1].trim())) end--;
      }
      const block = pre.cloneNode(true);
      const part = lines.slice(i, end);
      block.firstChild.textContent = part.join('\n');
      block.dataset.lang = label;
      if (chunks > 1) block.dataset.lang += '   /   ' + (i + 1) + '–' + (i + part.length);
      pre.before(block);
      i = end;
    }
    pre.remove();
  }

  await document.fonts.ready;
  for (const code of draft.querySelectorAll('pre code')) {
    const box = code.parentElement;
    const width = box.clientWidth - 2 * parseFloat(getComputedStyle(box).paddingLeft);
    if (code.offsetWidth > width) {
      code.style.fontSize = '11.5px';
      code.style.transform = 'scaleX(' + Math.min(1, width / code.offsetWidth) + ')';
    }
  }
  const stats = [];
  const target = (a) => document.getElementById(decodeURIComponent(a.hash.slice(1)));
  const height = (node) => node.getBoundingClientRect().height;
  const bottomSpace = (node) => parseFloat(getComputedStyle(node).marginBottom);
  const limit =
    index.querySelector('footer').offsetTop - height(index.querySelector('header')) - 45;
  let current, method;
  const items = [];
  for (const node of draft.children) {
    if (node.matches('hr')) continue;
    if (node.matches('h2')) {
      current = node;
      method = null;
    }
    if (node.matches('h3.method')) method = node;
    const kind = node.matches('h3.method') ? 'api' : node.tagName;
    if (node.matches('table')) {
      const head = height(node.tHead) + 2;
      const margin = bottomSpace(node);
      const rows = [...node.tBodies[0].rows];
      for (const [j, row] of rows.entries())
        items.push({
          node,
          row,
          kind,
          current,
          method,
          h: height(row) + (j ? 0 : head) + (j === rows.length - 1 ? margin : 0),
          extra: j ? head : 0,
        });
    } else {
      const keep =
        node.matches('h2,h3,.label,.summary,.route') ||
        (node.nextElementSibling?.matches('pre') && node.matches('p') && height(node) < 110);
      items.push({
        node,
        kind,
        current,
        method,
        h: height(node) + bottomSpace(node),
        keep,
      });
    }
  }
  // An API that fits on one page must travel as a unit.
  const sizes = new Map();
  for (const { method, h } of items) if (method) sizes.set(method, (sizes.get(method) || 0) + h);
  // Prefer breaks at section boundaries, repeating the header on long tables.
  const n = items.length,
    cost = Array(n + 1).fill(Infinity),
    end = [];
  cost[n] = 0;
  for (let i = n - 1; i >= 0; i--) {
    let used = items[i].extra || 0;
    for (let j = i; j < n; j++) {
      const item = items[j],
        next = items[j + 1];
      if (
        j > i &&
        item.kind === 'H2' &&
        (numbers.has(item.current.id) || item.current.id.startsWith('part-reference-'))
      )
        break;
      used += item.h;
      if (used > limit) break;
      if (item.keep) continue;
      if (
        item.method &&
        item.method === next?.method &&
        (sizes.get(item.method) <= limit || item.method !== items[i].method)
      )
        continue;
      let penalty = 0;
      if (next && !['H2', 'api'].includes(next.kind)) {
        if (next.kind === 'H3') penalty = 8;
        else if (item.row && item.node === next.node)
          penalty =
            item.row.sectionRowIndex === 0 || next.row === item.node.rows[item.node.rows.length - 1]
              ? 160
              : 50;
        else if (item.method) penalty = next.kind === 'PRE' ? 20 : 120;
        else penalty = 24;
      }
      const candidate = cost[j + 1] + 95 + 130 * (1 - used / limit) ** 2 + penalty;
      if (candidate < cost[i]) {
        cost[i] = candidate;
        end[i] = j + 1;
      }
    }
  }
  if (!end[0])
    throw Error('Cannot paginate ' + items.find((it) => it.h > limit)?.node.innerText.slice(0, 70));

  const pages = new Map();
  for (let i = 0; i < n; i = end[i]) {
    const no = stats.length + 3;
    const p = page(no),
      flow = elem('article', 'flow');
    const chapter = items[i].current;
    const header = p.querySelector('header span');
    const continued = items[i].method && items[i].kind !== 'api';
    header.textContent =
      'API   /   ' +
      (continued
        ? items[i].method.textContent + (zh ? '（续）' : ' (continued)')
        : chapter.lastChild.textContent);
    const lookup = elem('a', '', zh ? '接口索引' : 'API index');
    lookup.href = '#part-reference-readme';
    p.querySelector('footer a').after(lookup);
    p.append(flow);
    let table;
    for (const { node, row } of items.slice(i, end[i])) {
      if (!row) flow.append(node);
      else {
        if (table !== node) {
          table = node;
          const clone = node.cloneNode(false);
          clone.append(node.tHead.cloneNode(true), elem('tbody'));
          flow.append(clone);
        }
        flow.lastElementChild.tBodies[0].append(row);
      }
    }
    for (const h of flow.querySelectorAll('[id]')) pages.set(h.id, no);
    stats.push([no, Math.round(height(flow)), flow.innerText.slice(0, 38)]);
  }
  draft.remove();
  for (const a of [...entries, ...numbered]) {
    const no = pages.get(decodeURIComponent(a.hash.slice(1)));
    if (!no) throw Error('Missing page number ' + a.hash);
    (a.lastElementChild || a).textContent = no;
  }
  for (const a of document.querySelectorAll('a[href^="#"]'))
    if (!target(a)) throw Error('Broken link ' + a.hash);
  for (const p of document.querySelectorAll('section.page')) {
    const bottom = p.lastElementChild.getBoundingClientRect().bottom;
    if (bottom > p.querySelector('footer').getBoundingClientRect().top - 5)
      throw Error(
        'Page overflow ' +
          p.querySelector('footer').innerText +
          ' ' +
          (bottom - p.querySelector('footer').getBoundingClientRect().top),
      );
  }
  for (const e of document.querySelectorAll('.flow, td, th, pre code, .entry'))
    if (
      e.matches('pre code')
        ? e.getBoundingClientRect().right > e.parentElement.getBoundingClientRect().right - 7
        : e.scrollWidth > e.clientWidth + 1
    )
      throw Error('Overflow ' + e.innerText.slice(0, 80));
  return stats;
}
