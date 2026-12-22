// Maakt namen.js: Pokémon-namen in het Japans en Chinees met de Engelse naam erbij (via het dex-nummer).
// Leest alleen, voert niets uit. Gebruik: node tools/namen-update.mjs /pad/naar/cards-database > namen.js
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] || '.';
// zh-cn heeft in de bron nog geen kaarten, dus alleen Japans en Chinees traditioneel.
const TALEN = { ja: 'ja', 'zh-tw': 'zh-tw' };
const naamBlok = src => src.match(/\bname\s*:\s*\{([^}]*)\}/)?.[1] || '';
const veld = (b, key) => b.match(new RegExp(`(?:^|[\\s{,])['"]?${key}['"]?\\s*:\\s*(?:"([^"]*)"|'([^']*)')`))?.slice(1).find(v => v != null) ?? '';
const dex = src => {
  const m = src.match(/\bdexId\s*:\s*\[([^\]]*)\]/);
  const l = m ? m[1].split(',').map(x => Number(x.trim())).filter(Boolean) : [];
  return l.length === 1 ? l[0] : null; // alleen kaarten met één Pokémon
};
const kaartBestanden = function* (dir) {
  for (const serie of readdirSync(dir)) {
    const sd = join(dir, serie);
    if (!statSync(sd).isDirectory()) continue;
    for (const set of readdirSync(sd)) {
      const d = join(sd, set);
      if (!statSync(d).isDirectory()) continue;
      for (const f of readdirSync(d)) if (f.endsWith('.ts')) yield join(d, f);
    }
  }
};
// per dex-nummer per taal tellen welke naam het vaakst voorkomt (dat is meestal de kale naam)
const tel = {};
const plus = (taal, n, naam) => {
  naam = naam.trim();
  if (!naam) return;
  ((tel[taal] ??= {})[n] ??= {})[naam] = (tel[taal][n][naam] || 0) + 1;
};
for (const f of kaartBestanden(join(root, 'data'))) {
  const src = readFileSync(f, 'utf8'), n = dex(src);
  if (n) plus('en', n, veld(naamBlok(src), 'en'));
}
for (const f of kaartBestanden(join(root, 'data-asia'))) {
  const src = readFileSync(f, 'utf8'), n = dex(src);
  if (!n) continue;
  const b = naamBlok(src);
  for (const t of Object.keys(TALEN)) plus(t, n, veld(b, t));
}
// Kale naam kiezen: achtervoegsels (ex, GX, V, VMAX...) eraf, dan de naam die in de meeste kaartnamen voorkomt.
const kaal = n => { let v = n, oud; do { oud = v; v = v.replace(/[\s\u3000]*(ex|EX|GX|TAG TEAM|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|Lv\.X|δ|☆|◇|Prime|LEGEND|Radiant)$/u, '').trim(); } while (v !== oud); return v; };
const vaakst = o => {
  const namen = Object.entries(o || {});
  const kand = [...new Set(namen.map(([n]) => kaal(n)).filter(Boolean))];
  const score = b => namen.reduce((a, [n, c]) => a + (n.includes(b) ? c : 0), 0);
  return kand.map(b => [b, score(b)]).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0];
};
const uit = {};
for (const t of Object.keys(TALEN)) {
  const paren = {};
  for (const n of Object.keys(tel[t] || {})) {
    const en = vaakst(tel.en?.[n]), eigen = vaakst(tel[t][n]);
    if (en && eigen && eigen.length >= 2 && !/[<>]/.test(eigen) && !/^[\x20-\x7e]+$/.test(eigen)) paren[eigen] = en;
  }
  uit[t] = paren;
}
console.log(`// Pokémon-namen per taal met de Engelse naam, gemaakt met tools/namen-update.mjs uit tcgdex/cards-database (${new Date().toISOString().slice(0, 10)}).
export const NAMEN = ${JSON.stringify(uit)};`);
