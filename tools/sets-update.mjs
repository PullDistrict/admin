// Maakt sets.js uit een checkout van github.com/tcgdex/cards-database (leest alleen, voert niets uit).
// Engelse sets uit data/, Japanse en Chinese uit data-asia/.
// Gebruik: node tools/sets-update.mjs /pad/naar/cards-database > sets.js
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] || '.';
const blok = (src, key) => src.match(new RegExp(`\\b${key}\\s*:\\s*\\{([^}]*)\\}`))?.[1] || '';
const veld = (src, key) => src.match(new RegExp(`(?:^|[\\s{,])['"]?${key}['"]?\\s*:\\s*(?:"([^"]*)"|'([^']*)'|(\\d+))`))?.slice(1).find(v => v != null) ?? '';
const OVERSLAAN = ['Pokémon TCG Pocket'];
// tcgdex-taal -> taalcode in de app
const AZIE = { ja: 'JP', 'zh-tw': 'TW', 'zh-cn': 'CN' };
const VOLGORDE = { EN: 0, JP: 1, TW: 2, CN: 3 };
const sets = [];

function* setBestanden(dir) {
  for (const serieMap of readdirSync(dir)) {
    const sd = join(dir, serieMap);
    if (!statSync(sd).isDirectory() || OVERSLAAN.includes(serieMap)) continue;
    const serieSrc = existsSync(sd + '.ts') ? readFileSync(sd + '.ts', 'utf8') : '';
    for (const f of readdirSync(sd)) if (f.endsWith('.ts')) yield { serieMap, serieSrc, src: readFileSync(join(sd, f), 'utf8') };
  }
}

for (const { serieMap, serieSrc, src } of setBestanden(join(root, 'data'))) {
  const naam = veld(blok(src, 'name'), 'en');
  if (!naam) continue;
  sets.push([veld(src, 'id'), naam, veld(blok(serieSrc, 'name'), 'en') || serieMap, veld(blok(src, 'abbreviations'), 'official'),
    Number(veld(blok(src, 'cardCount'), 'official')) || null, veld(src, 'releaseDate'),
    Number(veld(blok(src, 'thirdParty'), 'cardmarket')) || null, 'EN']);
}
if (existsSync(join(root, 'data-asia'))) {
  for (const { serieMap, src } of setBestanden(join(root, 'data-asia'))) {
    const id = veld(src, 'id'), namen = blok(src, 'name'), datums = blok(src, 'releaseDate');
    for (const [lang, taal] of Object.entries(AZIE)) {
      const naam = veld(namen, lang);
      if (!naam) continue;
      sets.push([`${lang}/${id}`, naam, `${taal} · ${serieMap}`, id,
        Number(veld(blok(src, 'cardCount'), 'official')) || null, (datums ? veld(datums, lang) : veld(src, 'releaseDate')) || '',
        Number(veld(blok(src, 'thirdParty'), 'cardmarket')) || null, taal]);
    }
  }
}
sets.sort((a, b) => VOLGORDE[a[7]] - VOLGORDE[b[7]] || b[5].localeCompare(a[5]) || a[1].localeCompare(b[1]));
console.log(`// Alle Pokémon TCG-sets (Engels, Japans, Chinees traditioneel TW en vereenvoudigd CN), gemaakt met tools/sets-update.mjs uit tcgdex/cards-database (${new Date().toISOString().slice(0, 10)}).
// [id, naam, serie, code, aantal (officieel), releasedatum, cardmarket-id, taal]. Per taal nieuwste eerst.
// Engelse id = tcgdex-id. Japanse en Chinese id = "taal/tcgdex-id", bijv. "ja/SV2a" (dezelfde code bestaat in meerdere talen).
export const SETS = [
${sets.map(s => JSON.stringify(s)).join(',\n')},
].map(([id, naam, serie, code, aantal, datum, cm, taal]) => ({ id, naam, serie, code, aantal, datum, cm, taal, lang: id.includes('/') ? id.split('/')[0] : 'en', api: id.includes('/') ? id.split('/')[1] : id }));`);
