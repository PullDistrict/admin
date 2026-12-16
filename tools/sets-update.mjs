// Maakt sets.js uit een checkout van github.com/tcgdex/cards-database (leest alleen, voert niets uit).
// Gebruik: node tools/sets-update.mjs /pad/naar/cards-database > sets.js
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(process.argv[2] || '.', 'data');
const blok = (src, key) => src.match(new RegExp(`\\b${key}\\s*:\\s*\\{([^}]*)\\}`))?.[1] || '';
const veld = (src, key) => src.match(new RegExp(`(?:^|[\\s{,])['"]?${key}['"]?\\s*:\\s*(?:"([^"]*)"|'([^']*)'|(\\d+))`))?.slice(1).find(v => v != null) ?? '';
const OVERSLAAN = ['Pokémon TCG Pocket'];
const sets = [];
for (const serieMap of readdirSync(root)) {
  const dir = join(root, serieMap);
  if (!statSync(dir).isDirectory() || OVERSLAAN.includes(serieMap)) continue;
  const serie = veld(blok(readFileSync(dir + '.ts', 'utf8'), 'name'), 'en') || serieMap;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.ts')) continue;
    const src = readFileSync(join(dir, f), 'utf8');
    const naam = veld(blok(src, 'name'), 'en');
    if (!naam) continue;
    sets.push([veld(src, 'id'), naam, serie, veld(blok(src, 'abbreviations'), 'official'),
      Number(veld(blok(src, 'cardCount'), 'official')) || null, veld(src, 'releaseDate'),
      Number(veld(blok(src, 'thirdParty'), 'cardmarket')) || null]);
  }
}
sets.sort((a, b) => b[5].localeCompare(a[5]) || a[1].localeCompare(b[1]));
console.log(`// Alle Engelse Pokémon TCG-sets, gemaakt met tools/sets-update.mjs uit tcgdex/cards-database (${new Date().toISOString().slice(0, 10)}).
// [id, naam, serie, code, aantal (officieel), releasedatum, cardmarket-id]. Nieuwste eerst.
export const SETS = [
${sets.map(s => JSON.stringify(s)).join(',\n')},
].map(([id, naam, serie, code, aantal, datum, cm]) => ({ id, naam, serie, code, aantal, datum, cm }));`);
