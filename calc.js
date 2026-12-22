// PullDistrict: rekenfuncties zonder schermcode, zodat ze los te testen zijn.

export const rond = n => Math.round((Number(n) || 0) * 100) / 100;

// "12,50" of "1.234,50" of "12.5" -> 12.5 ; leeg of onzin -> null
export function num(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (v == null) return null;
  let s = String(v).trim().replace(/[€\s]/g, '');
  if (s === '') return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return isFinite(n) ? n : null;
}

const fmt = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
export const eur = n => (n == null || n === '' || isNaN(Number(n)) ? '' : fmt.format(Number(n)));

// getal -> tekst voor een invoerveld: 12.5 -> "12,50"
export const inv = n => (n == null ? '' : rond(n).toFixed(2).replace('.', ','));

// Verdeel een totaal exact over gewichten (in centen, grootste rest eerst).
export function verdeel(totaal, gewichten) {
  const n = gewichten.length;
  if (!n) return [];
  const tc = Math.round((Number(totaal) || 0) * 100);
  let w = gewichten.map(g => Math.max(0, Number(g) || 0));
  if (w.reduce((a, b) => a + b, 0) <= 0) w = w.map(() => 1);
  const som = w.reduce((a, b) => a + b, 0);
  const ruw = w.map(g => (tc * g) / som);
  const uit = ruw.map(Math.floor);
  let rest = tc - uit.reduce((a, b) => a + b, 0);
  const volgorde = ruw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0; k++, rest--) uit[volgorde[k % n][1]]++;
  return uit.map(c => c / 100);
}

// Verdeel een totaal over bonregels (met aantal) naar rato van marktwaarde.
// Regels met aantal > 1 worden gesplitst als de stuks niet op dezelfde prijs uitkomen.
export function verdeelOverRegels(totaal, regels) {
  const stuks = [];
  regels.forEach((r, ri) => {
    const a = Math.max(1, parseInt(r.aantal, 10) || 1);
    for (let k = 0; k < a; k++) stuks.push({ ri, w: num(r.marktwaarde) || 0 });
  });
  const prijzen = verdeel(totaal, stuks.map(s => s.w));
  const uit = [];
  regels.forEach((r, ri) => {
    const groepen = new Map();
    stuks.forEach((s, k) => { if (s.ri === ri) groepen.set(prijzen[k], (groepen.get(prijzen[k]) || 0) + 1); });
    for (const [prijs, aantal] of groepen) uit.push({ ...r, inkoopprijs: inv(prijs), aantal: String(aantal) });
  });
  return uit;
}

export const korActief = (datum, korVanaf) => !!korVanaf && !!datum && datum >= korVanaf;

export const btwUit = (bedragIncl, tarief) => rond(((Number(bedragIncl) || 0) * (Number(tarief) || 0)) / (100 + (Number(tarief) || 0)));

// Resultaat van één verkocht of geruild item.
// marge: btw = (verkoop - inkoop) x 21/121, bij verlies 0
// btw:   btw = verkoop x 21/121, kostprijs is inkoop zonder de teruggevraagde btw
// Onder de KOR (vanaf korVanaf) is er geen btw.
export function itemResultaat(it, inDatum, uitDatum, korVanaf) {
  const v = Number(it.verkoopprijs) || 0;
  const i = Number(it.inkoopprijs) || 0;
  const korUit = korActief(uitDatum, korVanaf);
  const korIn = korActief(inDatum, korVanaf);
  let btw = 0;
  let kost = i;
  if (it.btw_regime === 'btw') {
    if (!korIn) kost = i - (Number(it.inkoop_btw) || 0);
    if (!korUit) btw = (v * 21) / 121;
  } else if (!korUit) {
    btw = (Math.max(0, v - i) * 21) / 121;
  }
  btw = rond(btw);
  return { verkoop: rond(v), omzet: rond(v - btw), kostprijs: rond(kost), btw, winst: rond(v - btw - kost) };
}

// Kas- en banksaldo uit alle actieve transacties en kosten, plus een vaste correctie
// (geld dat buiten de app om is gestort of opgenomen, zodat de app gelijk loopt met de echte stand).
export function saldi(txs, kosten, correctie = {}) {
  const s = { kas: Number(correctie.kas) || 0, bunq: Number(correctie.bunq) || 0 };
  for (const t of txs) if (t.status === 'actief' && t.betaalwijze) s[t.betaalwijze] += Number(t.bedrag) || 0;
  for (const k of kosten) if (k.status === 'actief') s[k.betaalwijze] -= Number(k.bedrag) || 0;
  return { kas: rond(s.kas), bunq: rond(s.bunq) };
}

// Overzicht van één beursdag.
export function beursOverzicht(beurs, txs, items, kosten, korVanaf) {
  const tx = txs.filter(t => t.beurs_id === beurs.id && t.status === 'actief');
  const ids = new Map(tx.map(t => [t.id, t]));
  const o = {
    verkopen: 0, inkopen: 0, trades: 0,
    verkoopBedrag: 0, inkoopBedrag: 0,
    omzet: 0, kostprijs: 0, btw: 0, winst: 0, stuksUit: 0, stuksIn: 0,
    kosten: 0, kostenNetto: 0,
    kasIn: 0, kasUit: 0, bunqIn: 0, bunqUit: 0,
  };
  for (const t of tx) {
    const b = Number(t.bedrag) || 0;
    if (t.soort === 'verkoop') { o.verkopen++; o.verkoopBedrag += b; }
    if (t.soort === 'inkoop') { o.inkopen++; o.inkoopBedrag += -b; }
    if (t.soort === 'trade') o.trades++;
    if (t.betaalwijze === 'kas') { if (b >= 0) o.kasIn += b; else o.kasUit += -b; }
    if (t.betaalwijze === 'bunq') { if (b >= 0) o.bunqIn += b; else o.bunqUit += -b; }
  }
  for (const it of items) {
    if (it.status === 'vervallen') continue;
    if (ids.has(it.in_tx)) o.stuksIn++;
    const uit = ids.get(it.uit_tx);
    if (!uit || uit.soort === 'afboeking') continue;
    const inTx = txs.find(t => t.id === it.in_tx);
    const r = itemResultaat(it, inTx?.datum, uit.datum, korVanaf);
    o.stuksUit++; o.omzet += r.omzet; o.kostprijs += r.kostprijs; o.btw += r.btw; o.winst += r.winst;
  }
  for (const k of kosten) {
    if (k.beurs_id !== beurs.id || k.status !== 'actief') continue;
    const b = Number(k.bedrag) || 0;
    o.kosten += b;
    o.kostenNetto += korActief(k.datum, korVanaf) ? b : b - (Number(k.btw_bedrag) || 0);
    if (k.betaalwijze === 'kas') o.kasUit += b; else o.bunqUit += b;
  }
  for (const k of Object.keys(o)) o[k] = rond(o[k]);
  o.beginKas = rond(beurs.begin_kas);
  o.eindKasVerwacht = rond(o.beginKas + o.kasIn - o.kasUit);
  o.kasVerschil = beurs.eind_kas == null ? null : rond(Number(beurs.eind_kas) - o.eindKasVerwacht);
  o.resultaat = rond(o.winst - o.kostenNetto);
  return o;
}

// Zoekopdracht uit elkaar halen. Herkent een nummer ("125" of "125/197"), een setcode ("OBF")
// en een setnaam ("obsidian flames"). sets = lijst uit sets.js.
// "charizard OBF 125" -> { naam: "charizard", nummer: "125", sets: ["sv03"], zeker: true }
// "charizard 125/197" -> sets met 197 kaarten (zeker: false, dus ook gewoon op naam zoeken).
export const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export const kaalNr = s => String(s ?? '').replace(/^0+(?=\w)/, '').toLowerCase();
export function parseZoek(q, sets = []) {
  const delen = String(q || '').trim().split(/\s+/).filter(Boolean);
  let nummer = '', totaal = null;
  if (delen.length) {
    const l = delen[delen.length - 1];
    if (/^\d+(\/\d+)?$/.test(l) || (delen.length > 1 && /^[A-Za-z]{1,4}\d+(\/\w+)?$/.test(l))) {
      const [n, t] = delen.pop().split('/');
      nummer = n;
      if (/^\d+$/.test(t || '')) totaal = Number(t);
    }
  }
  let rest = ' ' + norm(delen.join(' ')) + ' ', gevonden = [], zeker = false;
  // setnaam, langste eerst. Een setnaam van 1 woord telt alleen als er nog een kaartnaam overblijft.
  const opNaam = sets.filter(s => !/^\d+$/.test(s.naam) && norm(s.naam).length >= 4)
    .sort((a, b) => b.naam.length - a.naam.length);
  for (const s of opNaam) {
    const n = ' ' + norm(s.naam) + ' ';
    if (!rest.includes(n)) continue;
    const over = rest.replace(n, ' ');
    if (!n.trim().includes(' ') && !over.trim()) continue;
    rest = over; gevonden = sets.filter(x => norm(x.naam) === norm(s.naam)); zeker = true;
    break;
  }
  // setcode: in hoofdletters getypt is zeker; kleine letters (3+ tekens) is misschien.
  if (!gevonden.length) {
    const woorden = rest.trim().split(/\s+/).filter(Boolean), orig = delen.slice();
    for (let i = 0; i < orig.length; i++) {
      const t = orig[i], T = t.toUpperCase();
      const hits = sets.filter(s => s.code && s.code.toUpperCase() === T);
      if (!hits.length) continue;
      // zeker: in hoofdletters getypt, of precies zoals de code gedrukt staat (Japans: SV2a)
      const hoofd = (t === T || hits.some(s => s.code === t)) && /[A-Z]/.test(t) && t.length >= 2;
      if (!hoofd && t.length < 3) continue;
      const anderen = woorden.filter(w => w !== norm(t));
      gevonden = hits;
      zeker = hoofd || anderen.length > 0;
      rest = ' ' + anderen.join(' ') + ' ';
      break;
    }
  }
  // via het totaal alleen Engelse sets: Japanse en Chinese kies je met de code of de setkiezer
  if (!gevonden.length && totaal) gevonden = sets.filter(s => s.aantal === totaal && (!s.taal || s.taal === 'EN'));
  const over = rest.trim().split(/\s+/).filter(Boolean);
  const naam = delen.filter(t => { const i = over.indexOf(norm(t)); if (i < 0) return false; over.splice(i, 1); return true; }).join(' ');
  return { naam, nummer, totaal, sets: gevonden.map(s => s.id), zeker };
}

// Kaarten uit een setlijst filteren op naam (alle woorden) en nummer.
export function filterKaarten(kaarten, naam, nummer) {
  const w = norm(naam).split(/\s+/).filter(Boolean), n = nummer ? kaalNr(nummer) : null;
  return kaarten.filter(c => {
    if (n && kaalNr(c.localId) !== n) return false;
    const t = norm(c.name + ' ' + (c.zoeknaam || ''));
    return w.every(x => t.includes(x));
  });
}

// Japanse of Chinese kaartnaam naar het Engels, met een tabel Pokémon-naam -> Engelse naam (namen.js).
// "リザードンex" -> { en: "Charizard ex", zoek: "Charizard ex" }. Lukt het niet helemaal (bijv. een
// trainerkaart of "リーリエのピッピex"), dan is en leeg en zoek een half vertaalde naam om op te zoeken.
const VOORVOEG_NAAM = [
  ['ロケット団の', "Team Rocket's "], ['ロケット団', 'Team Rocket '], ['メガ', 'Mega '], ['ヒスイ', 'Hisuian '], ['ガラル', 'Galarian '],
  ['アローラ', 'Alolan '], ['パルデア', 'Paldean '], ['かがやく', 'Radiant '], ['ダーク', 'Dark '], ['ひかる', 'Shining '],
  ['火箭隊的', "Team Rocket's "], ['超級', 'Mega '], ['洗翠', 'Hisuian '], ['伽勒爾', 'Galarian '], ['阿羅拉', 'Alolan '],
  ['帕底亞', 'Paldean '], ['光輝', 'Radiant '],
];
const CJK = /[\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
export function engelseNaam(naam, tabel = {}) {
  const orig = String(naam || '');
  if (!CJK.test(orig)) return { en: '', zoek: '' };
  let beste = '';
  for (const k in tabel) if (k.length > beste.length && orig.includes(k)) beste = k;
  if (!beste) return { en: '', zoek: '' };
  let uit = orig.replace(beste, ' ' + tabel[beste] + ' ');
  for (const [a, b] of VOORVOEG_NAAM) uit = uit.split(a).join(b);
  uit = uit.replace(/[\s\u3000・]+/g, ' ').trim().replace(/([A-Za-z])(ex|EX|GX|VMAX|VSTAR)$/, '$1 $2');
  return { en: CJK.test(uit) ? '' : uit, zoek: uit };
}

// Setnummer uit een kaart-id: "sv03.5-001" -> "sv03.5"
export const setIdVan = kaartId => { const s = String(kaartId ?? ''); const i = s.lastIndexOf('-'); return i > 0 ? s.slice(0, i) : s; };

// Exact passend nummer bovenaan, daarna nieuwste set eerst (datums uit sets.js).
export function rangschik(res, nummer, datum = {}) {
  const n = nummer ? kaalNr(nummer) : null;
  const d = c => datum[setIdVan(c.id)] || '';
  return [...res].sort((a, b) => (n ? (kaalNr(b.localId) === n) - (kaalNr(a.localId) === n) : 0) || d(b).localeCompare(d(a)));
}

// Kwartaal van een datum "2026-11-03" -> { jaar: 2026, q: 4 }
export const kwartaalVan = d => ({ jaar: Number(String(d).slice(0, 4)), q: Math.floor((Number(String(d).slice(5, 7)) - 1) / 3) + 1 });
const inKwartaal = (d, jaar, q) => { if (!d) return false; const k = kwartaalVan(d); return k.jaar === jaar && k.q === q; };

// Btw-aangifte per kwartaal.
// 1a: marge-items alleen de positieve marge per stuk (verlies niet verrekenen), btw-items de hele verkoop. Excl. btw.
// 5b: btw op kosten plus btw op inkopen met btw-factuur. Onder de KOR telt niets mee.
export function kwartaalBtw(jaar, q, txs, items, kosten, korVanaf) {
  const tx = new Map();
  for (const t of txs) tx.set(t.id, t);
  const o = {
    grondslag1a: 0, btw1a: 0, voorbelasting: 0, kostenBtw: 0, inkoopBtw: 0,
    margeStuks: 0, margeVerkoop: 0, margeInkoop: 0, verliesStuks: 0, verlies: 0,
    btwStuks: 0, btwVerkoop: 0, inkoopBtwStuks: 0, kostenAantal: 0,
  };
  for (const it of items) {
    if (it.status === 'vervallen') continue;
    const inTx = tx.get(it.in_tx);
    const uit = tx.get(it.uit_tx);
    if (inTx && inTx.status === 'actief' && it.btw_regime === 'btw' && inKwartaal(inTx.datum, jaar, q) && !korActief(inTx.datum, korVanaf)) {
      o.inkoopBtw += Number(it.inkoop_btw) || 0; o.inkoopBtwStuks++;
    }
    if (!uit || uit.status !== 'actief' || uit.soort === 'afboeking' || !inKwartaal(uit.datum, jaar, q) || korActief(uit.datum, korVanaf)) continue;
    const r = itemResultaat(it, inTx?.datum, uit.datum, korVanaf);
    const v = Number(it.verkoopprijs) || 0, i = Number(it.inkoopprijs) || 0;
    if (it.btw_regime === 'btw') { o.btwStuks++; o.btwVerkoop += v; o.grondslag1a += r.omzet; }
    else {
      o.margeStuks++; o.margeVerkoop += v; o.margeInkoop += i;
      if (v < i) { o.verliesStuks++; o.verlies += i - v; }
      o.grondslag1a += Math.max(0, v - i) - r.btw;
    }
    o.btw1a += r.btw;
  }
  for (const k of kosten) {
    if (k.status !== 'actief' || !inKwartaal(k.datum, jaar, q) || korActief(k.datum, korVanaf)) continue;
    const b = Number(k.btw_bedrag) || 0;
    if (b) { o.kostenBtw += b; o.kostenAantal++; }
  }
  for (const k of Object.keys(o)) o[k] = rond(o[k]);
  o.voorbelasting = rond(o.kostenBtw + o.inkoopBtw);
  o.saldo = rond(o.btw1a - o.voorbelasting);
  // Uiterlijk de laatste dag van de maand na het kwartaal.
  const eind = new Date(Date.UTC(jaar, q * 3 + 1, 0));
  o.deadline = eind.toISOString().slice(0, 10);
  return o;
}

// ---------- kilometers (fase 2c) ----------
export const km = n => `${new Intl.NumberFormat('nl-NL', { maximumFractionDigits: 1 }).format(Number(n) || 0)} km`;

// Totaal km per persoon (e-mail) in een jaar, alleen actieve ritten.
export function kmTotalen(ritten, jaar) {
  const uit = {};
  for (const r of ritten) {
    if (r.status !== 'actief' || !String(r.datum).startsWith(String(jaar))) continue;
    uit[r.wie] = rond((uit[r.wie] || 0) + Number(r.km));
  }
  return uit;
}

// Jaaroverzicht voor de aangifte inkomstenbelasting.
// Resultaat = marge op verkochte stuks - afboekingen - kosten (excl. teruggevraagde btw).
// Kilometers zijn eigen kosten van wie rijdt: ze gaan van het eigen deel af, niet van het gezamenlijke resultaat.
// km: { naam: aantal km } ; tarief in euro per km. Leden: lijst met namen voor de 50/50-verdeling.
export function jaarOverzicht(jaar, txs, items, kosten, korVanaf, leden = [], km = {}, tarief = 0) {
  const tx = new Map();
  for (const t of txs) tx.set(t.id, t);
  const j = String(jaar), eind = `${j}-12-31`;
  const isAct = t => t && t.status === 'actief';
  const o = {
    stuksUit: 0, verkoop: 0, omzet: 0, btw: 0, kostprijs: 0, marge: 0,
    afboekStuks: 0, afboekingen: 0, kosten: 0, voorraadStuks: 0, voorraad: 0,
  };
  const perCat = {};
  for (const it of items) {
    if (it.status === 'vervallen') continue;
    const inTx = tx.get(it.in_tx), uit = tx.get(it.uit_tx);
    const inDatum = isAct(inTx) ? String(inTx.datum) : null;
    const uitDatum = isAct(uit) ? String(uit.datum) : null;
    // kostprijs zonder teruggevraagde btw
    const kost = it.btw_regime === 'btw' && !korActief(inDatum, korVanaf) ? (Number(it.inkoopprijs) || 0) - (Number(it.inkoop_btw) || 0) : Number(it.inkoopprijs) || 0;
    if (inDatum && inDatum <= eind && !(uitDatum && uitDatum <= eind)) { o.voorraadStuks++; o.voorraad += kost; }
    if (!uitDatum || !uitDatum.startsWith(j)) continue;
    if (uit.soort === 'afboeking') { o.afboekStuks++; o.afboekingen += kost; continue; }
    const r = itemResultaat(it, inDatum, uitDatum, korVanaf);
    o.stuksUit++; o.verkoop += r.verkoop; o.omzet += r.omzet; o.btw += r.btw; o.kostprijs += r.kostprijs; o.marge += r.winst;
  }
  for (const k of kosten) {
    if (k.status !== 'actief' || !String(k.datum).startsWith(j)) continue;
    const b = Number(k.bedrag) || 0;
    const netto = korActief(k.datum, korVanaf) ? b : b - (Number(k.btw_bedrag) || 0);
    const c = k.categorie || 'Overig';
    perCat[c] = (perCat[c] || 0) + netto;
    o.kosten += netto;
  }
  for (const k of Object.keys(o)) o[k] = rond(o[k]);
  o.kostenPerCat = Object.entries(perCat).map(([cat, bedrag]) => ({ cat, bedrag: rond(bedrag) })).sort((a, b) => b.bedrag - a.bedrag);
  o.resultaat = rond(o.marge - o.afboekingen - o.kosten);
  const namen = leden.length ? leden : ['Tom', 'Tim'];
  const delen = verdeel(o.resultaat, namen.map(() => 1));
  o.vennoten = namen.map((naam, i) => {
    const kmN = Number(km[naam]) || 0, aftrek = rond(kmN * (Number(tarief) || 0));
    return { naam, deel: delen[i], km: kmN, kmAftrek: aftrek, winst: rond(delen[i] - aftrek) };
  });
  o.kmAftrek = rond(o.vennoten.reduce((a, v) => a + v.kmAftrek, 0));
  o.winstNaKm = rond(o.resultaat - o.kmAftrek);
  return o;
}

// --- export (fase 3a) ---

// Rijen -> CSV voor Excel NL: puntkomma, decimale komma, objecten als JSON.
export function csv(rijen) {
  const kol = [];
  for (const r of rijen) for (const k of Object.keys(r)) if (!kol.includes(k)) kol.push(k);
  const cel = v => {
    if (v == null) return '';
    let s = typeof v === 'number' ? String(v).replace('.', ',') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '﻿' + [kol.join(';'), ...rijen.map(r => kol.map(k => cel(r[k])).join(';'))].join('\r\n') + '\r\n';
}

let crcTabel;
function crc32(b) {
  if (!crcTabel) crcTabel = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = crcTabel[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// Simpele zip zonder compressie: [{ naam, tekst }] -> Uint8Array
export function zip(bestanden, d = new Date()) {
  const enc = new TextEncoder(), delen = [], centraal = [];
  const tijd = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const datum = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let pos = 0;
  for (const f of bestanden) {
    const naam = enc.encode(f.naam), data = enc.encode(f.tekst), crc = crc32(data);
    const kop = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, tijd, 2], [12, datum, 2], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, naam.length, 2], [28, 0, 2]]
      .forEach(([o, v, n]) => (n === 4 ? kop.setUint32(o, v, true) : kop.setUint16(o, v, true)));
    const cd = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, tijd, 2], [14, datum, 2], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, naam.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, pos, 4]]
      .forEach(([o, v, n]) => (n === 4 ? cd.setUint32(o, v, true) : cd.setUint16(o, v, true)));
    delen.push(new Uint8Array(kop.buffer), naam, data);
    centraal.push(new Uint8Array(cd.buffer), naam);
    pos += 30 + naam.length + data.length;
  }
  const cdLen = centraal.reduce((a, b) => a + b.length, 0);
  const eind = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, bestanden.length, 2], [10, bestanden.length, 2], [12, cdLen, 4], [16, pos, 4], [20, 0, 2]]
    .forEach(([o, v, n]) => (n === 4 ? eind.setUint32(o, v, true) : eind.setUint16(o, v, true)));
  const alle = [...delen, ...centraal, new Uint8Array(eind.buffer)];
  const uit = new Uint8Array(alle.reduce((a, b) => a + b.length, 0));
  let o = 0;
  for (const b of alle) { uit.set(b, o); o += b.length; }
  return uit;
}

// ---------- inzicht (fase 3d) ----------
// Dagen tussen twee datums "2026-01-01" en "2026-02-01" -> 31
export const dagenTussen = (a, b) => Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 86400000);

// Wat verkoopt goed. Alleen echte verkopen en trades met een actieve boeking, geen afboekingen.
// periode: jaar als "2026", of "alles". Geen marktprijzen van buiten: alles komt uit eigen inkoop en verkoop.
// Ligtijd = dagen tussen inkoop en verkoop. Winkeldochters = nog op voorraad en langer dan grens dagen binnen.
export function inzicht(periode, txs, items, beurzen, korVanaf, peil, grens = 90) {
  const tx = new Map();
  for (const t of txs) tx.set(t.id, t);
  const isAct = t => t && t.status === 'actief';
  const inPer = d => periode === 'alles' || String(d).startsWith(String(periode));
  const leeg = () => ({ stuks: 0, omzet: 0, kostprijs: 0, marge: 0, verlies: 0, dagen: 0, dagenN: 0 });
  const tel = (g, r, dagen) => {
    g.stuks++; g.omzet += r.omzet; g.kostprijs += r.kostprijs; g.marge += r.winst;
    if (r.winst < 0) g.verlies++;
    if (dagen != null) { g.dagen += dagen; g.dagenN++; }
  };
  const totaal = leeg(), perSoort = {}, perSet = {}, perBeurs = {}, ligDagen = [];
  const dochters = [];
  const voorraad = { '0-30': [0, 0], '31-90': [0, 0], '91-180': [0, 0], '180+': [0, 0] };
  for (const it of items) {
    if (it.status === 'vervallen') continue;
    const inTx = tx.get(it.in_tx), uit = tx.get(it.uit_tx);
    const inDatum = isAct(inTx) ? String(inTx.datum) : null;
    if (it.status === 'voorraad' && inDatum && !isAct(uit)) {
      const d = Math.max(0, dagenTussen(inDatum, peil));
      const b = d <= 30 ? '0-30' : d <= 90 ? '31-90' : d <= 180 ? '91-180' : '180+';
      voorraad[b][0]++; voorraad[b][1] += Number(it.inkoopprijs) || 0;
      if (d > grens) dochters.push({ id: it.id, dagen: d, sinds: inDatum });
      continue;
    }
    if (!isAct(uit) || uit.soort === 'afboeking' || !inPer(uit.datum)) continue;
    const r = itemResultaat(it, inDatum, uit.datum, korVanaf);
    const dagen = inDatum ? Math.max(0, dagenTussen(inDatum, uit.datum)) : null;
    if (dagen != null) ligDagen.push(dagen);
    const soort = it.soort || 'overig';
    const set = String(it.set_naam || '').trim() || '(geen set)';
    const beurs = uit.beurs_id || '';
    tel(totaal, r, dagen);
    tel(perSoort[soort] ||= leeg(), r, dagen);
    tel(perSet[set] ||= leeg(), r, dagen);
    tel(perBeurs[beurs] ||= leeg(), r, dagen);
  }
  const af = (sleutel, g) => ({
    sleutel, stuks: g.stuks, omzet: rond(g.omzet), kostprijs: rond(g.kostprijs), marge: rond(g.marge), verlies: g.verlies,
    pct: g.kostprijs > 0 ? Math.round((g.marge / g.kostprijs) * 100) : null,
    perStuk: g.stuks ? rond(g.marge / g.stuks) : 0,
    ligtijd: g.dagenN ? Math.round(g.dagen / g.dagenN) : null,
  });
  const lijst = o => Object.entries(o).map(([k, g]) => af(k, g)).sort((a, b) => b.marge - a.marge);
  // Beurzen: ook dagen zonder verkoop tellen mee als ze in de periode vallen en geweest zijn, plus beurskosten.
  const bz = new Map();
  for (const b of beurzen) bz.set(b.id, b);
  const beursLijst = lijst(perBeurs).map(x => ({ ...x, beurs: bz.get(x.sleutel) || null }));
  for (const b of beurzen) if (inPer(b.datum) && b.datum <= peil && !perBeurs[b.id]) beursLijst.push({ ...af(b.id, leeg()), beurs: b });
  ligDagen.sort((a, b) => a - b);
  return {
    totaal: af('totaal', totaal),
    perSoort: lijst(perSoort),
    perSet: lijst(perSet),
    perBeurs: beursLijst,
    ligtijdMediaan: ligDagen.length ? ligDagen[Math.floor((ligDagen.length - 1) / 2)] : null,
    voorraad: Object.entries(voorraad).map(([band, [stuks, w]]) => ({ band, stuks, inkoop: rond(w) })),
    dochters: dochters.sort((a, b) => b.dagen - a.dagen),
  };
}

// Voorraadtelling (fase 3b): wat ligt er, wat ontbreekt.
// Stuks die tijdens de telling verkocht of afgeboekt zijn tellen niet mee; nieuwe inkoop telt wel mee.
export function tellingStand(telling, items) {
  const ids = new Set(telling.item_ids || []);
  for (const i of items) if (i.status === 'voorraad') ids.add(i.id);
  const g = telling.gevonden || {}, per = new Map(items.map(i => [i.id, i]));
  const o = { regels: [], stuks: 0, gevonden: 0, ontbreekt: 0, waardeOntbreekt: 0, weg: 0 };
  for (const id of ids) {
    const i = per.get(id);
    if (!i) continue;
    if (i.status !== 'voorraad') { o.weg++; continue; }
    const ok = !!g[id];
    o.regels.push({ item: i, gevonden: ok });
    o.stuks++;
    if (ok) o.gevonden++; else { o.ontbreekt++; o.waardeOntbreekt += Number(i.inkoopprijs) || 0; }
  }
  o.waardeOntbreekt = rond(o.waardeOntbreekt);
  return o;
}

// ---------- kaartscanner ----------
// OCR-tekst van de onderrand van een kaart lezen: setcode en nummer, bijv. "G OBF EN 125/197".
// sets = lijst uit sets.js. Geeft null als er geen nummer in staat.
// OCR haalt letters en cijfers door elkaar, daarom twee vertaaltabellen.
const NAAR_CIJFER = { O: '0', D: '0', Q: '0', U: '0', I: '1', L: '1', T: '1', J: '1', S: '5', B: '8', Z: '2', G: '6', A: '4' };
const NAAR_LETTER = { 0: 'O', 1: 'I', 5: 'S', 8: 'B', 2: 'Z', 6: 'G' };
const VOORVOEG = ['TG', 'GG', 'RC', 'SV', 'SWSH', 'SM', 'XY', 'BW'];
const alsCijfers = s => s.split('').map(c => NAAR_CIJFER[c] || c).join('');
const codeVorm = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '').split('').map(c => NAAR_LETTER[c] || c).join('');

// Nummer uit een OCR-stuk halen. kant 'voor' = voor de schuine streep (achteraan zoeken), 'na' = erna (vooraan).
function scanNr(s, kant) {
  for (const v of VOORVOEG) {
    const i = kant === 'voor' ? s.lastIndexOf(v) : (s.startsWith(v) ? 0 : -1);
    if (i < 0) continue;
    const r = alsCijfers(s.slice(i + v.length, i + v.length + 3));
    if (/^\d{1,3}$/.test(r) && (kant === 'na' || i + v.length + r.length === s.length)) return v + r;
  }
  for (let n = Math.min(3, s.length); n >= 1; n--) {
    const r = alsCijfers(kant === 'voor' ? s.slice(-n) : s.slice(0, n));
    if (/^\d+$/.test(r)) return r;
  }
  return null;
}

export function leesOnderrand(tekst, sets = []) {
  const t = String(tekst || '').toUpperCase().replace(/[|\\]/g, '/');
  const tokens = t.split(/[^A-Z0-9/]+/).filter(Boolean);
  let nummer = '', totaal = null, totTekst = '', plek = -1;
  // nummer/totaal, eventueel met spaties rond de schuine streep
  for (const m of t.matchAll(/([A-Z0-9]{1,7})\s*\/\s*([A-Z0-9]{2,7})/g)) {
    const a = scanNr(m[1], 'voor'), b = scanNr(m[2], 'na');
    if (!a || !b) continue;
    const bn = Number(b.replace(/^[A-Z]+/, '')), an = Number(a.replace(/^[A-Z]+/, ''));
    if (!(bn >= 2 && bn <= 400 && an >= 1 && an <= 450)) continue;
    nummer = a; totaal = bn; totTekst = b; plek = m.index;
    break;
  }
  // setcode: een woord dat precies een bekende code is (OCR-verwisselingen meegerekend)
  const codes = new Map();
  for (const s of sets) {
    if (!s.code) continue;
    const k = codeVorm(s.code.split(':')[0]);
    if (!codes.has(k)) codes.set(k, []);
    codes.get(k).push(s);
  }
  let code = '', codeSets = [];
  const woorden = t.split(/[^A-Z0-9]+/).filter(w => w.length >= 2 && w.length <= 5 && w !== 'EN');
  for (const w of woorden) {
    const hits = codes.get(codeVorm(w));
    if (!hits) continue;
    const pastTotaal = totaal && hits.some(s => s.aantal === totaal);
    if (w.length <= 2 && !pastTotaal) continue; // korte codes alleen als het totaal ook klopt
    if (!code || pastTotaal) { code = hits[0].code.split(':')[0]; codeSets = hits; }
    if (pastTotaal) break;
  }
  // aan elkaar geplakt: "GOBFEN125/197" -> code direct voor EN
  if (!code && plek >= 0) {
    const voor = t.slice(Math.max(0, t.lastIndexOf('\n', plek) + 1), plek + 12).replace(/[^A-Z0-9]/g, '');
    const i = voor.lastIndexOf('EN');
    for (const n of [3, 2, 4]) {
      if (i < n) continue;
      const hits = codes.get(codeVorm(voor.slice(i - n, i)));
      if (hits && (n > 2 || hits.some(s => s.aantal === totaal))) { code = hits[0].code.split(':')[0]; codeSets = hits; break; }
    }
  }
  // promo zonder totaal: "SVP EN 085"
  if (!nummer && code) {
    const i = tokens.findIndex(w => codes.get(codeVorm(w))?.[0]?.code.split(':')[0] === code);
    for (const w of tokens.slice(i + 1, i + 3)) {
      if (w === 'EN') continue;
      const n = scanNr(w, 'na');
      if (n && /^\d{1,3}$/.test(n)) { nummer = n; break; }
    }
  }
  if (!nummer) return null;
  let kandidaten = codeSets;
  let viaTotaal = totaal ? sets.filter(s => s.aantal === totaal) : [];
  const vv = nummer.match(/^(TG|GG)/)?.[1];
  if (vv && viaTotaal.some(s => s.code?.endsWith(':' + vv))) viaTotaal = viaTotaal.filter(s => s.code?.endsWith(':' + vv));
  if (!kandidaten.length) kandidaten = viaTotaal;
  const zeker = !!code && !!totaal && codeSets.some(s => s.aantal === totaal);
  const label = [code, nummer + (totTekst ? '/' + totTekst : '')].filter(Boolean).join(' ');
  return { code, nummer, totaal, sets: kandidaten.map(s => s.id), zeker, label, plek };
}

// Hoe goed lijkt een kaartnaam op de OCR-tekst van de bovenrand (0 tot 1).
const bigrammen = s => { const o = []; for (let i = 0; i < s.length - 1; i++) o.push(s.slice(i, i + 2)); return o; };
function dice(a, b) {
  const x = bigrammen(a), y = bigrammen(b);
  if (!x.length || !y.length) return 0;
  const tel = new Map();
  for (const g of y) tel.set(g, (tel.get(g) || 0) + 1);
  let n = 0;
  for (const g of x) if (tel.get(g) > 0) { n++; tel.set(g, tel.get(g) - 1); }
  return (2 * n) / (x.length + y.length);
}
export function naamScore(naam, ocr) {
  const a = norm(naam).replace(/[^a-z0-9]/g, ''), b = norm(ocr).replace(/[^a-z0-9]/g, '');
  if (!a || !b) return 0;
  if (a.length >= 3 && b.includes(a)) return 1;
  let best = 0;
  for (let i = 0; i <= Math.max(0, b.length - a.length); i++) best = Math.max(best, dice(a, b.slice(i, i + a.length + 2)));
  return best;
}

// ---------- agenda van pulldistrict.nl ----------
const plat = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const echteDatum = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toJSON()?.slice(0, 10) === d;

// Beurzen van de site hebben een vast id (uuid versie 8) uit datum en plaats. Twee telefoons tegelijk maken zo nooit dubbele rijen.
export const vanSite = id => String(id)[14] === '8';
export async function beursId(b) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${b.datum}|${plat(b.plaats) || plat(b.naam)}`)));
  h[6] = (h[6] & 15) | 128; h[8] = (h[8] & 63) | 128;
  const x = [...h.slice(0, 16)].map(n => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// Zelfde beurs = zelfde datum en dezelfde plaats of naam.
// nieuw: staat nog niet in de app. verplaatst: zelfde naam en plaats, andere datum. weg: komende beurs die niet meer op de site staat.
export function vergelijkAgenda(site, app, vandaag, verborgen = []) {
  const vrij = new Set(app), over = [], terug = [];
  for (const r of Array.isArray(site) ? site : []) {
    const s = { naam: String(r?.naam ?? '').trim(), plaats: String(r?.plaats ?? '').trim(), datum: String(r?.datum ?? '').trim() };
    if (s.plaats === 'Nog invullen') s.plaats = '';
    if (!s.naam || !echteDatum(s.datum)) continue;
    const m = [...vrij].find(b => b.datum === s.datum && ((plat(s.plaats) && plat(b.plaats) === plat(s.plaats)) || plat(b.naam) === plat(s.naam)));
    if (!m) { over.push(s); continue; }
    vrij.delete(m);
    if (verborgen.includes(m.id)) terug.push(m.id);
  }
  const weg = new Set([...vrij].filter(b => vanSite(b.id) && b.datum >= vandaag && !verborgen.includes(b.id)));
  const nieuw = [], verplaatst = [];
  for (const s of over) {
    const m = s.datum >= vandaag && [...weg].find(b => plat(b.naam) === plat(s.naam) && plat(b.plaats) === plat(s.plaats));
    if (m) { weg.delete(m); verplaatst.push({ id: m.id, datum: s.datum }); } else nieuw.push(s);
  }
  return { nieuw, verplaatst, weg: [...weg].map(b => b.id), terug };
}
