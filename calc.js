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

// Kas- en banksaldo uit alle actieve transacties en kosten.
export function saldi(txs, kosten) {
  const s = { kas: 0, bunq: 0 };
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

// "charizard 125" -> { naam: "charizard", nummer: "125" } ; "125/197" -> nummer 125
export function parseZoek(q) {
  const delen = String(q || '').trim().split(/\s+/).filter(Boolean);
  let nummer = '';
  if (delen.length) {
    const l = delen[delen.length - 1];
    if (/^\d+(\/\d+)?$/.test(l) || (delen.length > 1 && /^[A-Za-z]{1,4}\d+(\/\w+)?$/.test(l))) {
      nummer = delen.pop().split('/')[0];
    }
  }
  return { naam: delen.join(' '), nummer };
}

// Zet zoekresultaten met een exact passend nummer bovenaan.
export function rangschik(res, nummer) {
  if (!nummer) return res;
  const kaal = s => String(s).replace(/^0+/, '').toLowerCase();
  const n = kaal(nummer);
  return [...res].sort((a, b) => (kaal(b.localId) === n) - (kaal(a.localId) === n));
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
