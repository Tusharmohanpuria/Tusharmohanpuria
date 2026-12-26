// Draws images/activity.svg and images/activity-phone.svg from GitHub's public numbers. No packages, only Node.
// If anything is wrong with the answer it stops before writing, so the old pictures stay.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LETTERS = JSON.parse(readFileSync(new URL('activity-letters.json', import.meta.url), 'utf8'));
const C = { win: '#231d2f', bar: '#1a1524', line: '#443a56', ink: '#f3e9da', soft: '#c3b7ca', gold: '#f2ab3d' };
const GOOD_STREAK = 7; // a shorter run of days is left out
const QUERY = `query($login:String!,$after:String){user(login:$login){
  contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}
  repositories(first:100,after:$after,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC){pageInfo{hasNextPage endCursor}
    nodes{languages(first:30,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}}}}`;

async function ask(token, variables, wait) {
  for (let left = 2; ; left--) {
    try {
      const r = await fetch('https://api.github.com/graphql', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { authorization: `bearer ${token}`, 'content-type': 'application/json', 'user-agent': 'profile-activity' },
        body: JSON.stringify({ query: QUERY, variables }),
      });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const { data, errors } = await r.json();
      if (errors?.length || !data?.user) throw new Error(errors?.[0]?.message ?? 'no such user');
      return data.user;
    } catch (e) {
      if (!left) throw e;
      await new Promise(ok => setTimeout(ok, wait));
    }
  }
}

export async function load(login, token, wait = 5000) {
  const user = await ask(token, { login }, wait);
  const repos = [...user.repositories.nodes];
  for (let page = user.repositories.pageInfo; page.hasNextPage;) {
    const more = (await ask(token, { login, after: page.endCursor }, wait)).repositories;
    repos.push(...more.nodes); page = more.pageInfo;
  }
  return numbers(user.contributionsCollection.contributionCalendar, repos);
}

export function numbers(calendar, repos) {
  const total = calendar?.totalContributions, days = calendar?.weeks?.flatMap(w => w.contributionDays) ?? [];
  if (!Number.isInteger(total) || total < 1 || days.length < 360 || days.some(d => !(d.contributionCount >= 0)))
    throw new Error('the calendar in the answer is empty or not complete');
  // whole weeks only: the week that has just begun would look like a fall
  const weeks = calendar.weeks.filter(w => w.contributionDays.length === 7).slice(-52)
    .map(w => ({ from: w.contributionDays[0].date, count: w.contributionDays.reduce((a, d) => a + d.contributionCount, 0) }));
  let run = 0, longest = 0;
  days.forEach((d, i) => {
    if (d.contributionCount) longest = Math.max(longest, ++run);
    else if (i < days.length - 1) run = 0; // today may still be empty, that does not end a streak
  });
  const bytes = new Map();
  for (const r of repos) for (const e of r.languages.edges) bytes.set(e.node.name, (bytes.get(e.node.name) ?? 0) + e.size);
  const languages = [...bytes].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name]) => name);
  return { total, weeks, longest, current: run, languages };
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const n1 = v => +v.toFixed(1);

function width(text, size, face = 'text', gap = 0) {
  const { g, k } = LETTERS[face];
  return [...text].reduce((x, c, i, a) => x + (g[c] ?? g['?'])[0] + (k[c + a[i + 1]] ?? 0) + (i < a.length - 1 ? gap * 1000 : 0), 0) * size / 1000;
}
function write(text, x, y, size, color, face = 'text', gap = 0) {
  const { g, k } = LETTERS[face]; let at = 0, out = ''; // each letter is drawn once in <defs> and used from there
  [...text].forEach((c, i, a) => {
    const [w, d] = g[c] ?? g['?'];
    if (d) out += `<use href="#${face}${(g[c] ? c : '?').charCodeAt(0)}"${at ? ` x="${Math.round(at)}"` : ''}/>`;
    at += w + (k[c + a[i + 1]] ?? 0) + gap * 1000;
  });
  return `<g fill="${color}" transform="translate(${n1(x)} ${n1(y)}) scale(${size / 1000})">${out}</g>`;
}
function fit(text, size, room) {
  if (width(text, size) <= room) return text;
  while (text && width(text + '...', size) > room) text = text.slice(0, -1).trimEnd();
  return text + '...';
}

// a smooth line through every week that never rises above or falls below the real numbers
function ridge(p) {
  const s = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => i === 0 || i === p.length - 1 || s[i - 1] * s[i] <= 0 ? 0 : 2 * s[i - 1] * s[i] / (s[i - 1] + s[i]));
  return `M${p[0].map(n1)}` + p.slice(1).map((q, i) => {
    const h = (q[0] - p[i][0]) / 3;
    return `C${[p[i][0] + h, p[i][1] + m[i] * h, q[0] - h, q[1] - m[i + 1] * h, ...q].map(n1)}`;
  }).join('');
}

const WIDE = { w: 846, bar: 31, barText: 13, pad: 26, num: [60, 98], cap: [18, 127], top: 148, sea: 250, shore: 292, month: [13.5, 271], every: 1,
  streak: { x: [556, 724], value: [26, 86], label: [15, 109] }, lang: { size: 16, y: 319, gap: 24 } };
const PHONE = { w: 308, bar: 28, barText: 12, pad: 16, num: [50, 81], cap: [15.5, 106], top: 124, sea: 208, shore: 246, month: [13, 227], every: 3,
  streak: { x: [16, 162], value: [22, 276], label: [14, 296] }, lang: { size: 14, y: 332, gap: 11 } };

// version A: the hills are the whole year. version B: only the last 13 weeks, with a line that says so
const lower = (L, by) => ({ ...L, top: L.top + by, sea: L.sea + by, shore: L.shore + by, month: [L.month[0], L.month[1] + by], every: 1,
  streak: L === PHONE ? { ...L.streak, value: [L.streak.value[0], L.streak.value[1] + by], label: [L.streak.label[0], L.streak.label[1] + by] } : L.streak,
  lang: { ...L.lang, y: L.lang.y + by } });

export function draw(d, phone = false, version = 'A') {
  if (version !== 'A' && version !== 'B') throw new Error('VERSION must be A or B');
  const short = version === 'B', base = phone ? PHONE : WIDE, L = short ? lower(base, 30) : base, out = [], { w, pad } = L;
  const weeks = short ? d.weeks.slice(-13) : d.weeks;
  const facts = d.longest < GOOD_STREAK ? []
    : d.current === d.longest ? [[d.longest, 'longest streak, still going']]
    : [[d.longest, 'longest streak'], ...(d.current >= GOOD_STREAK ? [[d.current, 'current streak']] : [])];
  let h = phone && facts.length ? L.streak.label[1] + 20 : L.shore + 6; // grows with what is shown

  const max = Math.max(...weeks.map(k => k.count), 1), step = w / (weeks.length - 1);
  const pts = weeks.map((k, i) => [i * step, L.sea - (L.sea - L.top) * k.count / max]);
  const line = ridge(pts), hill = `${line}V${L.sea}H0Z`;
  out.push(`<path fill="url(#sky)" d="M0 ${L.top - 40}H${w}V${L.sea}H0Z"/><path fill="url(#sea)" d="M0 ${L.sea}H${w}V${L.shore}H0Z"/>`);
  out.push(`<path fill="#1a1020" opacity=".5" d="${hill}" transform="translate(0 ${n1(L.sea * 1.32)}) scale(1 -.32)"/>`);
  out.push(`<path fill="url(#hill)" d="${hill}"/><path fill="none" stroke="${C.gold}" stroke-width="1.6" stroke-linejoin="round" d="${line}"/>`);

  let free = 0;
  weeks.forEach((k, i) => {
    const day = new Date(k.from + 'T00:00:00Z'), end = new Date(+day + 6 * 864e5);
    const first = end.getUTCDate() <= 7; // this week holds the first day of a month
    if (!first || end.getUTCMonth() % L.every) return;
    const name = end.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), x = Math.max(i * step, pad), wide = width(name, L.month[0]);
    if (x < free || x + wide > w - 8) return;
    out.push(write(name, x, L.month[1], L.month[0], C.ink)); free = x + wide + 8;
  });

  const total = d.total.toLocaleString('en-US'), size = Math.min(L.num[0], L.num[0] * (w / (phone ? 1 : 2) - 2 * pad) / width(total, L.num[0], 'bold', -.02));
  out.push(write(total, pad - 2, L.num[1], size, C.ink, 'bold', -.02), write(`contribution${d.total === 1 ? '' : 's'} in the last 12 months`, pad, L.cap[1], L.cap[0], C.gold));
  if (short) out.push(write('The last three months, week by week', pad, L.top - 10, phone ? 14 : 15, C.ink));
  facts.forEach(([n, label], i) => {
    const x = L.streak.x[!phone && facts.length === 1 ? 1 : i];
    const at = Math.min(x, w - pad - width(label, L.streak.label[0]));
    out.push(write(`${n} days`, at, L.streak.value[1], L.streak.value[0], C.ink), write(label, at, L.streak.label[1], L.streak.label[0], C.soft));
  });

  if (d.languages.length) {
    const { size, gap } = L.lang; let y = phone && !facts.length ? L.shore + 26 : L.lang.y, x = pad;
    out.push(write('Most used languages', pad, y, phone ? 14 : 15, C.soft));
    if (phone) y += 24; else x += width('Most used languages', 15) + gap;
    const start = x, lines = phone ? 2 : 1; let row = 1;
    for (const l of d.languages) {
      const name = fit(l, size, w - pad - start), wide = width(name, size);
      if (x > start && x + wide > w - pad) { if (row++ === lines) break; x = start; y += 22; }
      out.push(write(name, x, y, size, C.ink)); x += wide + gap;
    }
    h = y + 21;
  }

  const label = write('~/activity', phone ? 13 : 15, L.bar / 2 + L.barText * .33, L.barText, C.soft, 'mono');
  const used = [...new Set([...(out.join('') + label).matchAll(/href="#([a-z]+)(\d+)"/g)].map(m => m[0]))]
    .map(m => { const [, face, code] = m.match(/#([a-z]+)(\d+)/); return `<path id="${face}${code}" d="${LETTERS[face].g[String.fromCharCode(code)][1]}"/>`; });
  const say = `${total} contribution${d.total === 1 ? '' : 's'} in the last 12 months. ${facts.map(([n, l]) => `${n} days, ${l}. `).join('')}${d.languages.length ? `Most used languages: ${d.languages.join(', ')}.` : ''}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t"><title id="t">${esc(say.trim())}</title>
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#231d2f" stop-opacity="0"/><stop offset=".35" stop-color="#432743"/><stop offset=".7" stop-color="#8a3f52"/><stop offset=".92" stop-color="#cf6d4e"/><stop offset="1" stop-color="#e58c52"/></linearGradient>
<linearGradient id="sea" x2="0" y2="1"><stop stop-color="#a94f55"/><stop offset=".3" stop-color="#6b3650"/><stop offset="1" stop-color="#231d2f"/></linearGradient>
<linearGradient id="hill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${L.top}" y2="${L.sea}"><stop stop-color="#6d3c50"/><stop offset="1" stop-color="#2a1a2c"/></linearGradient>
<clipPath id="win"><rect width="${w}" height="${h}" rx="6"/></clipPath>
${used.join('')}</defs>
<g clip-path="url(#win)"><path fill="${C.win}" d="M0 0H${w}V${h}H0Z"/>
${out.join('\n')}
<path fill="${C.bar}" d="M0 0H${w}V${L.bar}H0Z"/>${label}</g>
<rect x=".75" y=".75" width="${w - 1.5}" height="${h - 1.5}" rx="5.5" fill="none" stroke="${C.line}" stroke-width="1.5"/></svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const d = await load(process.env.PROFILE, process.env.GITHUB_TOKEN);
  const version = process.env.VERSION || 'A';
  const files = [['activity.svg', draw(d, false, version)], ['activity-phone.svg', draw(d, true, version)]]; // both are ready before one is written
  for (const [name, svg] of files) writeFileSync(new URL(`../images/${name}`, import.meta.url), svg);
  console.log(`${d.total} contributions, longest streak ${d.longest}, current ${d.current}, ${d.languages.join(', ')}`);
}
