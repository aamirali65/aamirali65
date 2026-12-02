// Generates the terminal SVG the profile README uses. Text is outlined (or the mono font is
// embedded), so the layout does not depend on the viewer's fonts, and everything animates with
// CSS, which GitHub leaves alone inside an <img>.
//
//   cd scripts && npm install && node make_profile.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'assets');
fs.mkdirSync(OUT, { recursive: true });

const font = (pkg, file) => {
  const b = fs.readFileSync(path.join(HERE, 'node_modules', '@fontsource', pkg, 'files', file));
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const BOLD = font('geist-sans', 'geist-sans-latin-600-normal.woff');
const MONO = font('geist-mono', 'geist-mono-latin-500-normal.woff');

const width = (f, s, size, track = 0) => f.getAdvanceWidth(s, size) + track * (s.length - 1);
function d(f, s, x, y, size, { anchor = 'start', track = 0 } = {}) {
  const w = width(f, s, size, track);
  const x0 = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
  return f.getPath(s, x0, y, size, { letterSpacing: track / size }).toPathData(size > 30 ? 1 : 2);
}
const text = (f, s, x, y, size, fill, o = {}) => `<path fill="${fill}" d="${d(f, s, x, y, size, o)}"${o.cls ? ` class="${o.cls}"` : ''}/>`;

// A timeline on one clock. Each element gets its own @keyframes, written in seconds.
function clock(T) {
  const rules = [];
  let n = 0;
  return {
    css: () => rules.join(''),
    anim(stops, extra = '') {
      const id = `a${n++}`;
      const frames = stops.map(([t, p, ease]) => {
        const body = [p.o !== undefined && `opacity:${p.o}`, p.t && `transform:${p.t}`, ease && `animation-timing-function:${ease}`].filter(Boolean).join(';');
        return `${+(t / T * 100).toFixed(3)}%{${body}}`;
      });
      const first = stops[0][1];
      const last = stops[stops.length - 1][1];
      if (stops[0][0] > 0) frames.unshift(`0%{${first.o !== undefined ? `opacity:${first.o};` : ''}${first.t ? `transform:${first.t}` : ''}}`);
      frames.push(`100%{${last.o !== undefined ? `opacity:${last.o};` : ''}${last.t ? `transform:${last.t}` : ''}}`);
      rules.push(`@keyframes ${id}{${frames.join('')}}.${id}{animation:${id} ${T}s linear both;${extra}}`);
      return id;
    },
  };
}

/* ------------------------------------------------------------------ hero */

// A terminal in the style of a coding agent CLI: a rotating wireframe cube on the left, a welcome
// panel on the right and a prompt waiting for a command underneath.
const ART = { cols: 26, rows: 15, size: 9.6, frames: 36, loop: 3.6 };
const RAMP = '.:-=+';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tone = (ch) => ('.:'.includes(ch) ? 'd' : '='.includes(ch) ? 'm' : 'h');

// The twelve edges of a cube, drawn as ASCII lines, brighter the closer they are to the viewer.
function cubeFrames() {
  const { cols, rows, frames } = ART;
  const aspect = 0.6; // a Geist Mono cell is 0.6em wide and 1em tall here
  const K1 = 12, K2 = 3.6;
  const V = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) V.push([x, y, z]);
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const NEAR = 1 / (K2 - 1.74), FAR = 1 / (K2 + 1.74);
  const tilt = 0.62, ct = Math.cos(tilt), st = Math.sin(tilt);
  const out = [];
  for (let f = 0; f < frames; f++) {
    const A = (f / frames) * Math.PI * 2, cs = Math.cos(A), ss = Math.sin(A);
    const zbuf = new Float32Array(cols * rows);
    const chars = new Array(cols * rows).fill(' ');
    const plot = (x, y, ooz) => {
      const col = Math.round(x), row = Math.round(y);
      if (col < 0 || col >= cols || row < 0 || row >= rows) return;
      const k = row * cols + col;
      if (ooz <= zbuf[k]) return;
      zbuf[k] = ooz;
      const t = Math.max(0, Math.min(1, (ooz - FAR) / (NEAR - FAR)));
      chars[k] = RAMP[Math.min(RAMP.length - 1, Math.floor(t * RAMP.length))];
    };
    const S = V.map(([x, y, z]) => {
      const x1 = x * cs + z * ss, z1 = -x * ss + z * cs; // spin about the vertical axis
      const X = x1, Y = y * ct - z1 * st, Z = y * st + z1 * ct; // then tilt
      const ooz = 1 / (Z + K2);
      return [cols / 2 + (K1 * X * ooz) / aspect, rows / 2 - K1 * Y * ooz, ooz];
    });
    for (const [a, b] of E) {
      const n = 60;
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        plot(S[a][0] + (S[b][0] - S[a][0]) * u, S[a][1] + (S[b][1] - S[a][1]) * u, S[a][2] + (S[b][2] - S[a][2]) * u);
      }
    }
    const lines = [];
    for (let r = 0; r < rows; r++) lines.push(chars.slice(r * cols, (r + 1) * cols).join(''));
    out.push(lines);
  }
  return out;
}

// One frame as one <text>: each line starts at its first character, runs of a tone share a tspan.
function frameText(lines, cls, style) {
  const { size } = ART;
  const adv = size * 0.6;
  let body = '';
  lines.forEach((line, r) => {
    const lead = line.length - line.trimStart().length;
    const s = line.trim();
    if (!s) return;
    let runs = '', cur = null, buf = '';
    for (const ch of s) {
      const t = ch === ' ' ? cur : tone(ch);
      if (t !== cur && buf) { runs += `<tspan class="${cur}">${esc(buf)}</tspan>`; buf = ''; }
      cur = t; buf += ch;
    }
    if (buf) runs += `<tspan class="${cur}">${esc(buf)}</tspan>`;
    body += `<tspan x="${(lead * adv).toFixed(1)}" y="${((r + 1) * size - 2).toFixed(1)}">${runs}</tspan>`;
  });
  return `<text class="${cls}"${style ? ` style="${style}"` : ''}>${body}</text>`;
}

function hero() {
  const W = 846, H = 548, L = 5, R = 841, TOP = 30;
  const c = clock(2.6);
  const C = { screen: '#0c0c0c', bar: '#161616', ink: '#ededed', soft: '#a1a1a1', dim: '#6b6b6b', line: '#3a3a3a', accent: '#00d9c0' };
  const mono = (w) => fs.readFileSync(path.join(HERE, 'node_modules', '@fontsource', 'geist-mono', 'files', `geist-mono-latin-${w}-normal.woff2`)).toString('base64');
  const BOX = { x: 24, y: 46, w: 798, h: 248 };
  const BOX2 = { x: 24, y: 306, w: 798, h: 158 };
  const DIV = 330;
  const show = (at, from = 'translateY(4px)') => c.anim([[at, { o: 0, t: from }, 'cubic-bezier(.2,.8,.2,1)'], [at + 0.22, { o: 1, t: 'none' }]]);
  const t = (x, y, s, fill, size = 13, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${extra}>${esc(s)}</text>`;

  // The cube drops in from the depth, lands in the left column and keeps turning.
  const frames = cubeFrames();
  const dt = ART.loop / ART.frames;
  const art = frames.map((lines, i) => frameText(lines, i ? 'f' : 'f f0', `animation-delay:${(-(ART.loop - i * dt)).toFixed(3)}s`)).join('');
  const artW = ART.cols * ART.size * 0.6, artH = ART.rows * ART.size;
  const leftMid = BOX.x + (DIV - BOX.x) / 2;
  const landX = leftMid - artW / 2, landY = BOX.y + 44;
  const centreX = W / 2 - (artW * 1.9) / 2, centreY = (H + 8) / 2 - (artH * 1.9) / 2;
  const at = (x, y, s) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${s})`;
  const land = at(landX, landY, 1);
  const cube = c.anim([
    [0.05, { o: 0, t: at(W / 2 - 4, (H + 8) / 2 - 4, 0.08) }, 'cubic-bezier(.16,1,.3,1)'],
    [0.7, { o: 1, t: at(centreX, centreY, 1.9) }],
    [1.15, { o: 1, t: at(centreX, centreY, 1.9) }, 'cubic-bezier(.7,0,.25,1)'],
    [1.6, { o: 1, t: land }],
  ], 'transform-origin:0 0');

  // Window chrome.
  const chrome = c.anim([[0.55, { o: 0 }], [0.85, { o: 1 }]]);
  const dots = [0, 1, 2].map((i) => `<circle cx="${L + 20 + i * 18}" cy="15" r="5.5" fill="#3a3a3a"/>`).join('');
  const titlebar = `<g class="${chrome}"><path d="M${L} 12a12 12 0 0 1 12-12h${R - L - 24}a12 12 0 0 1 12 12v${TOP - 12}H${L}z" fill="${C.bar}"/>${dots}${t(W / 2, 19.5, '~/aamirali65', C.dim, 12, ' text-anchor="middle"')}</g>`;

  // Welcome panel, its border drawn in.
  const label = 'aamirali65';
  const labelW = label.length * 13 * 0.6 + 14;
  const panel = `<rect x="${BOX.x}" y="${BOX.y}" width="${BOX.w}" height="${BOX.h}" rx="8" fill="none" stroke="${C.line}" stroke-width="1.2" pathLength="1" class="dr"/>
<g class="${show(1.1, 'none')}"><rect x="${BOX.x + 14}" y="${BOX.y - 8}" width="${labelW}" height="16" fill="${C.screen}"/>${t(BOX.x + 21, BOX.y + 4.5, label, C.soft, 13)}</g>
<path d="M${DIV} ${BOX.y + 22}V${BOX.y + BOX.h - 22}" stroke="${C.line}" stroke-width="1.2" class="${show(1.15, 'scaleY(0)')}" style="transform-origin:${DIV}px ${BOX.y + BOX.h / 2}px"/>`;

  // Left column: name above the cube, the city below it.
  const left = `<g class="${show(1.3)}">${text(BOLD, 'Aamir Almani', leftMid, BOX.y + 30, 14.5, C.ink, { anchor: 'middle', track: -0.1 })}</g>
<g class="${show(1.42)}">${t(leftMid, BOX.y + BOX.h - 18, 'Karachi, Pakistan', C.dim, 12.5, ' text-anchor="middle"')}</g>`;

  // Right column: what he does, the tools, where to find him.
  const RX = DIV + 24;
  const rows = [
    ['About', 'h'],
    ['Flutter and React, shipped end to end.', 'b'],
    ['Local-first tools that keep data on device.', 'b'],
    [null, 'rule'],
    ['Elsewhere', 'h'],
    ['aamiralmani.vercel.app · github.com/aamirali65', 's'],
    ['contact.aamirali65@gmail.com', 's'],
  ];
  let y = BOX.y + 34, right = '';
  rows.forEach(([s, kind], i) => {
    const when = 1.35 + i * 0.055;
    if (kind === 'rule') { right += `<path d="M${RX} ${y - 6}H${BOX.x + BOX.w - 24}" stroke="${C.line}" stroke-width="1" class="${show(when, 'scaleX(0)')}" style="transform-origin:${RX}px 0"/>`; y += 22; return; }
    if (kind === 'gap') { y += 10; return; }
    const fill = kind === 'h' ? C.ink : C.soft;
    right += `<g class="${show(when)}">${t(RX, y, s, fill, kind === 's' ? 12.5 : 13, kind === 'h' ? ' font-weight="700"' : '')}</g>`;
    y += kind === 'h' ? 22 : 20;
  });

  // Stack panel: every skill, one category per row, printed like `stack --all`.
  const SX = BOX.x + 24, VX = SX + 78;
  const stack = [
    ['frontend', ['HTML · CSS · TailwindCSS · Bootstrap · JavaScript', 'React.js · Next.js · Angular.js · TypeScript']],
    ['backend', ['Node.js · Express.js · Laravel · PHP · Django · Java · C++']],
    ['databases', ['Firebase Firestore · Supabase · PostgreSQL · MySQL · MongoDB']],
    ['mobile', ['Flutter · Dart']],
    ['devops', ['Docker · Kubernetes · Git · GitHub']],
  ];
  const stackLabel = 'stack';
  const stackLabelW = stackLabel.length * 13 * 0.6 + 14;
  let stackRows = '', sy = BOX2.y + 32;
  stack.flatMap(([key, vals]) => vals.map((v, i) => [i ? '' : key, v])).forEach(([key, v], i) => {
    stackRows += `<g class="${show(1.6 + i * 0.06)}">${key ? t(SX, sy, key, C.accent, 12.5) : ''}${t(VX, sy, v, C.soft, 12.5)}</g>`;
    sy += 19.5;
  });
  const stackPanel = `<rect x="${BOX2.x}" y="${BOX2.y}" width="${BOX2.w}" height="${BOX2.h}" rx="8" fill="none" stroke="${C.line}" stroke-width="1.2" pathLength="1" class="dr2"/>
<g class="${show(1.5, 'none')}"><rect x="${BOX2.x + 14}" y="${BOX2.y - 8}" width="${stackLabelW}" height="16" fill="${C.screen}"/>${t(BOX2.x + 21, BOX2.y + 4.5, stackLabel, C.soft, 13)}</g>`;

  // Prompt box with the cursor waiting and a suggestion, the way the CLI greets you.
  const PY = BOX2.y + BOX2.h + 14, PH = 38;
  const prompt = `<g class="${show(1.9)}"><rect x="${BOX.x}" y="${PY}" width="${BOX.w}" height="${PH}" rx="6" fill="none" stroke="#575757" stroke-width="1.2"/>
${t(BOX.x + 14, PY + 24, '>', C.accent, 13.5)}<rect x="${BOX.x + 32}" y="${PY + 12}" width="8.1" height="16" fill="${C.ink}" class="bl"/>
${t(BOX.x + 44, PY + 24, 'Try "ship something people use"', C.dim, 13.5)}</g>
<g class="${show(2.05)}">${t(BOX.x + 14, PY + PH + 18, '? for shortcuts', C.dim, 12)}</g>`;

  const css = `
@font-face{font-family:GM;font-weight:500;src:url(data:font/woff2;base64,${mono(500)}) format('woff2')}
@font-face{font-family:GM;font-weight:700;src:url(data:font/woff2;base64,${mono(700)}) format('woff2')}
text{font-family:GM,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-weight:500;white-space:pre}
.d{fill:#4d4d4d}.m{fill:#9b9b9b}.h{fill:#f4f4f4}
.f{font-size:${ART.size}px;opacity:0;animation:fr ${ART.loop}s step-end infinite}.f0{opacity:1}
@keyframes fr{0%{opacity:1}${(100 / ART.frames).toFixed(3)}%{opacity:0}100%{opacity:0}}
.dr{stroke-dasharray:1;animation:dr .8s cubic-bezier(.65,0,.35,1) 1.05s both}.dr2{stroke-dasharray:1;animation:dr .8s cubic-bezier(.65,0,.35,1) 1.5s both}@keyframes dr{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
.bl{animation:bl 1.05s steps(1) infinite}@keyframes bl{50%{opacity:0}}
${c.css()}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.f0{opacity:1}}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="A terminal window for Aamir Almani, Karachi. About: Flutter and React shipped end to end, local-first tools that keep data on device. Frontend: HTML, CSS, TailwindCSS, Bootstrap, JavaScript, React.js, Next.js, Angular.js, TypeScript. Backend: Node.js, Express.js, Laravel, PHP, Django, Java, C++. Databases: Firebase Firestore, Supabase, PostgreSQL, MySQL, MongoDB. Mobile: Flutter, Dart. DevOps: Docker, Kubernetes, Git, GitHub. Links: aamiralmani.vercel.app and github.com/aamirali65.">
<title>Aamir Almani</title>
<defs><clipPath id="win"><rect x="${L}" y="0" width="${R - L}" height="${H - 4}" rx="12"/></clipPath></defs>
<style>${css.replace(/\n/g, '')}</style>
<rect x="${L}" y="0" width="${R - L}" height="${H - 4}" rx="12" fill="${C.screen}"/>
<g clip-path="url(#win)">
${panel}
<g class="${cube}" style="transform:${land};transform-origin:0 0">${art}</g>
${titlebar}${left}${right}${stackPanel}${stackRows}${prompt}
</g>
</svg>`;
}

const write = (name, svg) => {
  const clean = svg.replace(/\n/g, '');
  fs.writeFileSync(path.join(OUT, name), clean);
  console.log(name.padEnd(20), `${(Buffer.byteLength(clean) / 1024).toFixed(0)} KB`);
};

write('hero.svg', hero());

/* ------------------------------------------------------------ link pills */

// The brand marks are kept as plain source SVGs next to this script, so building stays offline.
const ICON = (name) => fs.readFileSync(path.join(HERE, 'icons', `${name}.svg`), 'utf8')
  .replace(/^[\s\S]*?<svg[^>]*>/, '')
  .replace(/<\/svg>[\s\S]*$/, '')
  .replace(/<title>[\s\S]*?<\/title>/g, '');

const ACCENT = '#00d9c0';

// A footer button: the brand mark, then its name in mono, on a dark terminal chip.
function pill({ icon, label, title }) {
  const size = 11.5, padL = 12, glyph = 15, gap = 8, padR = 13, h = 32;
  const w = Math.ceil(padL + glyph + gap + width(MONO, label, size, 0.1) + padR);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${title}">
<title>${title}</title>
<rect x="0.6" y="0.6" width="${w - 1.2}" height="${h - 1.2}" rx="8" fill="#131313" stroke="#333333" stroke-width="1.2"/>
<g transform="translate(${padL} ${(h - glyph) / 2}) scale(${glyph / 24})" fill="${ACCENT}">${ICON(icon)}</g>
${text(MONO, label, padL + glyph + gap, h / 2 + 4, size, '#d0d0d0', { track: 0.1 })}
</svg>`;
}

const LINKS = [
  { file: 'portfolio', icon: 'vercel', label: 'portfolio', title: 'Portfolio: aamiralmani.vercel.app' },
  { file: 'linkedin', icon: 'linkedin', label: 'linkedin', title: 'LinkedIn: aamirali65' },
  { file: 'x', icon: 'x', label: 'x', title: 'X: aamirali6565' },
  { file: 'instagram', icon: 'instagram', label: 'instagram', title: 'Instagram: aamir.develop' },
  { file: 'email', icon: 'gmail', label: 'email', title: 'Email: contact.aamirali65@gmail.com' },
  { file: 'resume', icon: 'resume', label: 'resume', title: 'Resume, PDF' },
];
fs.mkdirSync(path.join(OUT, 'links'), { recursive: true });
for (const l of LINKS) write(`links/${l.file}.svg`, pill(l));

// A look at one frame, so the shape can be checked without opening a browser.
if (process.argv.includes('--peek')) {
  const frames = cubeFrames();
  for (const i of [0, 6, 12]) console.log(`--- frame ${i}\n${frames[i].map((l) => l.replace(/ +$/, '')).join('\n')}`);
}
