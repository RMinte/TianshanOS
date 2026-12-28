// The two marks come from the shipping interface. All ridgelines are drawn locally.
export function branding(index) {
  // Extract the unhydrated mountain and wordmark. The interactive pixel
  // layers never belong on a printed cover. Fail closed on new JSX.
  const marks = index.match(/<svg\b[\s\S]*?<\/svg>/g) ?? [];
  const svgs = marks.map(mark => mark
    .replace(/\{hydrated&&<path className="brand-bg-dots"[^>]*\/>\}/g, '')
    .replaceAll('{hydrated&&<Pixels/>}', '')
    .replaceAll(' className={hydrated?"brand-vec":undefined}', '')
    .replaceAll('className=', 'class=').replaceAll('strokeWidth=', 'stroke-width=')
    .replaceAll('strokeLinecap=', 'stroke-linecap=').replaceAll('strokeLinejoin=', 'stroke-linejoin='));
  if (svgs.length !== 2 || !svgs[0].includes('viewBox="0 0 30 30"') ||
      !svgs[1].includes('aria-label="TianshanOS"') || svgs.some(s => /[{}]|<[^/]*(?:script|onClick)/i.test(s)))
    throw Error('Review WebUI branding');
  return svgs.join('').replaceAll('#1d1d1f', 'currentColor');
}

export function mountain(role) {
  const [sky, base, far, middle, near] = {
    admin: ['#115563', '#083c40', '#51959b', '#26757c', '#1c6267'],
    root: ['#17506a', '#0b2e46', '#508fa8', '#286789', '#1b526f'],
    api: ['#294b64', '#162c43', '#789bad', '#466c87', '#34546e'],
  }[role];
  // Fixed seed so that two language editions always show the same landscape.
  let seed = { admin: 407, root: 642, api: 811 }[role];
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const point = (p) => p.map((x) => x.toFixed(1)).join(' ');
  function ridge(ax, ay, bx, by, rough, n) {
    if (!n) return [[ax, ay]];
    const mx = ax + (bx - ax) * (0.35 + 0.3 * random()),
      my = ay + (by - ay) * ((mx - ax) / (bx - ax)) + (random() - 0.5) * rough;
    return ridge(ax, ay, mx, my, rough * 0.6, n - 1).concat(
      ridge(mx, my, bx, by, rough * 0.6, n - 1),
    );
  }
  function trace(pts, rough = 24, n = 5) {
    return pts
      .slice(1)
      .flatMap((p, i) => ridge(...pts[i], ...p, rough, n))
      .concat([pts.at(-1)]);
  }
  const d = (pts) => 'M' + pts.map(point).join('L');
  function layer(pts, color, rough) {
    return '<path fill="' + color + '" d="' + d(trace(pts, rough)) + 'V1124H0Z"/>';
  }
  let out = `<svg aria-hidden="true" viewBox="0 0 794 1124" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
  <linearGradient id="mist" x2="0" y2="1"><stop stop-color="#f9fcfc"/><stop offset=".34" stop-color="#edf7f9"/><stop offset=".62" stop-color="#bddce5"/><stop offset=".98" stop-color="#f0fbf9"/></linearGradient>
  <radialGradient id="halo"><stop stop-color="#ffffff" stop-opacity=".95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  <linearGradient id="light" x2=".25" y2="1"><stop stop-color="#fff"/><stop offset=".59" stop-color="#d4eaf1"/><stop offset="1" stop-color="#85b6c5"/></linearGradient>
  <linearGradient id="shadow" x2=".25" y2="1"><stop stop-color="#72a5bb"/><stop offset=".5" stop-color="#4b8ca2"/><stop offset="1" stop-color="#96c2c7"/></linearGradient>
  <linearGradient id="base" x2=".04" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${base}"/></linearGradient>
  </defs><rect width="794" height="1124" fill="url(#mist)"/>
  <circle cx="619" cy="455" r="248" fill="url(#halo)"/><circle cx="619" cy="455" r="92" fill="#fff" opacity=".63"/>`;
  for (let i = 0; i < 19; i++)
    out += `<path fill="none" stroke="#5394a0" stroke-width="0.65" opacity=".13" d="M${382 + i * 13} -9 C${568 + i * 14} ${66 + i * 4} ${500 + i * 7} ${146 + i * 11} 805 ${198 + i * 10}"/>`;
  out += layer(
    [
      [0, 535],
      [53, 558],
      [118, 527],
      [188, 550],
      [243, 512],
      [292, 537],
      [357, 531],
      [430, 501],
      [568, 561],
      [649, 537],
      [707, 486],
      [761, 526],
      [796, 501],
    ],
    '#b3d3de',
    24,
  );
  out += layer(
    [
      [0, 590],
      [68, 551],
      [128, 592],
      [206, 559],
      [265, 577],
      [340, 524],
      [442, 619],
      [532, 637],
      [703, 548],
      [795, 577],
    ],
    '#90bbc9',
    21,
  );
  function peak(coords) {
    const pts = trace(coords, 23, 5);
    out += '<path d="' + d(pts) + 'V960H' + pts[0][0] + 'Z" fill="url(#light)"/>';
    const top = coords.reduce((a, b) => (a[1] < b[1] ? a : b));
    // Secondary rock faces below the snow line follow each ridge.
    for (let i = 0; i < pts.length - 3; i += 3) {
      const start = pts[i],
        end = pts[i + 3];
      const dx = (start[0] - top[0]) * 0.35,
        drop = 22 + random() * 98;
      const lip = [start[0] + dx + 10 * random(), start[1] + drop];
      out +=
        '<path d="' +
        d([start, end, lip, [start[0] + dx * 0.54 - 3, start[1] + drop * 0.49]]) +
        'Z" fill="#67a1b8" opacity="' +
        (0.09 + random() * 0.25) +
        '"/>';
    }
    const edge = pts.slice(pts.indexOf(pts.find((p) => p[0] === top[0])));
    const flank = trace(
      [
        top,
        [top[0] + 25, top[1] + 62],
        [top[0] + 18, top[1] + 89],
        [top[0] + 53, top[1] + 143],
        [top[0] + 39, top[1] + 170],
        [top[0] + 103, top[1] + 230],
        [top[0] + 154, top[1] + 278],
        [top[0] + 205, 914],
      ],
      13,
      4,
    );
    out +=
      '<path d="' +
      d(edge) +
      'V925L' +
      flank.reverse().map(point).join('L') +
      'Z" fill="url(#shadow)"/>';
    for (let j = 0; j < edge.length - 8; j += 7) {
      const [x, y] = edge[j],
        q = edge[j + 6],
        len = random() * 67;
      out +=
        '<path d="' +
        d([
          [x, y],
          q,
          [q[0] + 6, y + len * 0.45],
          [q[0] + 12, y + len * 0.55],
          [x + 18, y + len],
          [x + 1, y + len * 0.32],
        ]) +
        'Z" fill="#effafc" opacity="' +
        (0.16 + 0.51 * random()) +
        '"/>';
    }
  }
  peak([
    [-60, 732],
    [40, 648],
    [91, 612],
    [123, 621],
    [187, 545],
    [215, 572],
    [243, 565],
    [316, 650],
    [424, 761],
  ]);
  peak([
    [368, 723],
    [514, 602],
    [555, 607],
    [603, 545],
    [655, 614],
    [681, 603],
    [827, 723],
  ]);
  peak([
    [12, 809],
    [135, 723],
    [218, 646],
    [252, 639],
    [297, 575],
    [329, 556],
    [341, 533],
    [383, 506],
    [423, 451],
    [465, 505],
    [492, 521],
    [523, 590],
    [549, 584],
    [626, 676],
    [691, 711],
    [813, 810],
  ]);
  out += layer(
    [
      [0, 683],
      [88, 698],
      [171, 737],
      [247, 713],
      [318, 701],
      [367, 662],
      [396, 687],
      [465, 708],
      [537, 737],
      [586, 756],
      [676, 695],
      [786, 651],
      [796, 655],
    ],
    '#7bb0b9',
    18,
  );
  out += layer(
    [
      [0, 634],
      [84, 713],
      [137, 722],
      [198, 781],
      [313, 818],
      [407, 824],
      [456, 766],
      [533, 750],
      [612, 770],
      [685, 739],
      [795, 704],
    ],
    far,
    13,
  );
  out += layer(
    [
      [0, 760],
      [122, 798],
      [196, 841],
      [290, 862],
      [389, 814],
      [502, 786],
      [632, 746],
      [713, 675],
      [795, 655],
    ],
    middle,
    13,
  );
  out += layer(
    [
      [0, 723],
      [112, 757],
      [246, 835],
      [320, 857],
      [434, 871],
      [538, 840],
      [662, 774],
      [795, 758],
    ],
    near,
    9,
  );
  out += layer(
    [
      [0, 806],
      [102, 822],
      [188, 868],
      [290, 906],
      [387, 876],
      [554, 854],
      [689, 811],
      [795, 807],
    ],
    'url(#base)',
    6,
  );
  return out + '</svg>';
}
