/* PullDistrict administratie, fase 1 */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import * as C from './calc.js';
import { SETS } from './sets.js';
import * as PDF from './pdf.js';

const VERSIE = '1.15';
const API = 'https://api.tcgdex.net/v2/en';
const AGENDA = 'https://pulldistrict.nl/beurzen.json';
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ---------- hulpjes ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vandaag = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date());
const datumNL = d => (d ? String(d).slice(0, 10).split('-').reverse().join('-') : '');
const ls = {
  get: (k, d = null) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* geen opslag */ } },
};

const BETAAL = [['kas', 'Kas'], ['bunq', 'bunq']];
const SOORTEN = [['single', 'Single'], ['sealed', 'Sealed'], ['graded', 'Graded'], ['overig', 'Overig']];
const SOORT_KORT = { single: 'S', sealed: 'SEAL', graded: 'SLAB', overig: '?' };
const CONDITIES = [['', 'n.v.t.'], 'MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'];
const TALEN = [['EN', 'EN'], ['JP', 'JP'], ['NL', 'NL'], ['DE', 'DE'], ['FR', 'FR'], ['IT', 'IT'], ['ES', 'ES'], ['KR', 'KR'], ['CN', 'CN (vereenv.)'], ['TW', 'TW (trad.)']];
const STATUS = { voorraad: 'op voorraad', verkocht: 'verkocht', geruild: 'geruild', afgeboekt: 'afgeboekt', vervallen: 'vervallen' };
const TXNAAM = { inkoop: 'Inkoop', verkoop: 'Verkoop', trade: 'Trade', afboeking: 'Afboeking' };
const CATS = ['Beurstafels', 'Bank (bunq)', 'Sleeves en verpakking', 'Drukwerk en print', 'Abonnementen en software', 'Reizen en parkeren', 'Inrichting stand', 'Grading', 'Overig'];
const TABS = [['voorraad', 'Voorraad'], ['inkoop', 'Inkoop'], ['trade', 'Trade'], ['kosten', 'Kosten'], ['meer', 'Meer']];
const MARK = `<svg class="mark" viewBox="0 0 600 600" fill="none" stroke-width="73.5" aria-hidden="true"><path d="M132 48 L300 184.5 L468 48" stroke="#F4F1EC"/><path d="M132 552 L300 415.5 L468 552" stroke="#F4F1EC"/><path d="M48 132 L184.5 300 L48 468" stroke="#C8873F"/><path d="M552 132 L415.5 300 L552 468" stroke="#C8873F"/></svg>`;

const legeRegel = () => ({ soort: 'single', naam: '', set_naam: '', set_code: '', nummer: '', taal: 'EN', conditie: 'NM', variant: '', grading: '', api_bron: '', api_id: '', afbeelding_url: '', marktwaarde: '', inkoopprijs: '', aantal: '1', btw_regime: 'marge', locatie: '', notitie: '', trend: null });
const nieuweBon = () => ({ tegenpartij: '', datum: '', totaal: '', regels: [] });
const nieuweRit = () => ({ datum: '', van: 'Loon op Zand', naar: '', km: '', retour: true, doel: '', wie: '', beurs: true });
const nieuweKost = () => ({ omschrijving: '', bedrag: '', btw_tarief: '0', categorie: CATS[0], datum: '', betaalwijze: 'bunq', beurs: true, leverancier: '' });

// ---------- toestand ----------
const S = {
  authKlaar: false, user: null, geladen: false, online: navigator.onLine, fout: null,
  leden: [], items: new Map(), tx: new Map(), kosten: new Map(), beurzen: new Map(), ritten: new Map(), tellingen: new Map(), docs: new Map(), inst: {},
  tab: 'voorraad', sub: null,
  zoek: '', fSoort: '', fSet: '', fStatus: 'voorraad', toon: 100,
  mandje: [],
  inkoop: nieuweBon(), trade: nieuweBon(), kf: nieuweKost(), rf: nieuweRit(), bf: { naam: '', datum: '', plaats: '', begin_kas: '' },
  login: { email: '', wachtwoord: '', fout: '' },
  betaalwijze: ls.get('pd_betaalwijze', 'kas'),
  beursKeuze: ls.get('pd_beurs', null),
  agenda: { op: 0, verplaatst: [], weg: [] },
  bon: null, bonUrls: new Map(),
  sheet: null, bezig: false, dirty: false, laatsteLaad: 0, sets: ls.get('pd_sets', null), zoekSet: null, setFilter: '', setTaal: '',
};
const MAPS = { items: S.items, transacties: S.tx, kosten: S.kosten, beurzen: S.beurzen, ritten: S.ritten, tellingen: S.tellingen, documenten: S.docs };

const pak = pad => pad.split('.').reduce((o, k) => o?.[k], S);
function zet(pad, v) {
  const ks = pad.split('.');
  const l = ks.pop();
  ks.reduce((o, k) => o[k], S)[l] = v;
}
const korVanaf = () => S.inst.kor_vanaf || null;
const kmTarief = jaar => Number(S.inst.km_tarief?.[jaar]) || 0;
const ikEmail = () => S.user?.email?.toLowerCase() || '';
const lidNaam = email => S.leden.find(l => l.email === email)?.naam || email || '';
const grens = () => Number(S.inst.inkoopverklaring_grens) || 500;
const actieveBeurs = () => (S.beursKeuze?.dag === vandaag() && S.beurzen.get(S.beursKeuze.id)) || null;
const kop = () => { const b = actieveBeurs(); return { datum: b?.datum || vandaag(), beurs_id: b?.id || null, betaalwijze: S.betaalwijze }; };
// Kas en bunq vult Tom zelf in (instellingen.saldo_correctie met handmatig: true). Oude stand: berekend plus correctie.
const handSaldo = () => { const c = S.inst.saldo_correctie || {}; return c.handmatig ? { kas: Number(c.kas) || 0, bunq: Number(c.bunq) || 0, datum: c.datum } : C.saldi(S.tx.values(), S.kosten.values(), c); };
const txDatum = id => S.tx.get(id)?.datum;
const cmUrl = naam => `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodeURIComponent(naam || '')}`;
// Sets: vaste lijst uit sets.js, aangevuld met sets die de API nieuwer kent.
const SETMAP = new Map(SETS.map(s => [s.id, s]));
const setInfo = id => SETMAP.get(id) || { id, naam: S.sets?.map?.[id] || id, code: '', aantal: null, datum: '', taal: 'EN', lang: 'en', api: id };
const setLabel = s => (s.code ? `${s.naam} (${s.code}${s.taal && s.taal !== 'EN' ? ' · ' + s.taal : ''})` : s.naam);
const apiVoor = lang => `https://api.tcgdex.net/v2/${lang || 'en'}`;
// Japanse/Chinese Pokémon-namen naar het Engels, pas geladen als je zo'n set opent.
let NAMEN = null;
const laadNamen = async () => (NAMEN ??= (await import('./namen.js')).NAMEN);
const alleSets = () => [...SETS, ...Object.entries(S.sets?.map || {}).filter(([id]) => !SETMAP.has(id)).map(([id, naam]) => ({ id, naam, code: '', aantal: null, datum: '9999', serie: 'Nieuw' }))];
const setDatums = () => Object.fromEntries(alleSets().map(s => [s.id, s.datum]));
const setNaam = kaartId => setInfo(C.setIdVan(kaartId)).naam;
const SETKAARTEN = new Map();

const verborgenBeurzen = () => S.inst.beurzen_verborgen || [];
const zichtbareBeurzen = () => [...S.beurzen.values()].filter(b => !verborgenBeurzen().includes(b.id));

function kiesBeursAuto() {
  if (actieveBeurs()) return;
  const nu = zichtbareBeurzen().find(b => b.datum === vandaag());
  S.beursKeuze = nu ? { id: nu.id, dag: vandaag() } : null;
  ls.set('pd_beurs', S.beursKeuze);
}

// ---------- meldingen ----------
let toastTimer;
function toast(tekst, fout) {
  const t = $('#toast');
  t.textContent = tekst;
  t.className = 'toon' + (fout ? ' fout' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ''), fout ? 5000 : 2200);
}

// ---------- data ----------
async function alles(tabel, order) {
  const uit = [];
  for (let van = 0; ; van += 1000) {
    const { data, error } = await sb.from(tabel).select('*').order(order).range(van, van + 999);
    if (error) throw new Error(error.message);
    uit.push(...data);
    if (data.length < 1000) break;
  }
  return uit;
}

async function laadAlles() {
  const [leden, items, tx, kosten, beurzen, inst, ritten, tellingen, docs] = await Promise.all([
    alles('leden', 'email'), alles('items', 'volgnr'), alles('transacties', 'volgnr'),
    alles('kosten', 'volgnr'), alles('beurzen', 'datum'), alles('instellingen', 'sleutel'),
    alles('ritten', 'volgnr').catch(() => []), // tabel bestaat pas na de SQL van fase 2c
    alles('tellingen', 'volgnr').catch(() => []), // tabel bestaat pas na de SQL van fase 3b
    alles('documenten', 'volgnr').catch(() => []), // tabel bestaat pas na de SQL van fase 3c
  ]);
  S.leden = leden;
  const vul = (m, rijen) => { m.clear(); rijen.forEach(r => m.set(r.id, r)); };
  vul(S.items, items); vul(S.tx, tx); vul(S.kosten, kosten); vul(S.beurzen, beurzen); vul(S.ritten, ritten); vul(S.tellingen, tellingen); vul(S.docs, docs);
  S.inst = Object.fromEntries(inst.map(r => [r.sleutel, r.waarde]));
  S.geladen = true;
  S.laatsteLaad = Date.now();
  S.mandje = S.mandje.filter(m => S.items.get(m.id)?.status === 'voorraad');
  kiesBeursAuto();
}

let kanaal;
function luister() {
  if (kanaal) sb.removeChannel(kanaal);
  let eerder = false;
  kanaal = sb.channel('pd-live')
    .on('postgres_changes', { event: '*', schema: 'public' }, p => {
      if (p.table === 'instellingen') { if (p.new?.sleutel) S.inst[p.new.sleutel] = p.new.waarde; return planRender(); }
      const m = MAPS[p.table];
      if (!m) return;
      if (p.eventType === 'DELETE') m.delete(p.old?.id); else if (p.new?.id) m.set(p.new.id, p.new);
      planRender();
    })
    .subscribe(status => {
      if (status === 'SUBSCRIBED') { if (eerder) herlaad(); eerder = true; }
    });
}

async function herlaad() {
  try { await laadAlles(); planRender(); syncBeurzen(); } catch (e) { console.error(e); }
}

const zetInst = (sleutel, waarde) => sb.from('instellingen').upsert({ sleutel, waarde }, { onConflict: 'sleutel' }).then(({ error }) => {
  if (error) throw new Error(error.message);
  S.inst[sleutel] = waarde;
});

// Agenda van pulldistrict.nl op de achtergrond ophalen, hooguit eens per 10 minuten. Lukt het niet, dan werkt de app gewoon door.
// Nieuwe beurzen komen erin; verplaatst of verdwenen wordt alleen gemeld, dat beslist Tom zelf.
async function syncBeurzen() {
  if (!S.leden.length || Date.now() - S.agenda.op < 600000) return;
  S.agenda.op = Date.now();
  try {
    const site = (await haal(`${AGENDA}?v=${Date.now()}`)).beurzen;
    if (!Array.isArray(site) || !site.length) return;
    const v = C.vergelijkAgenda(site, [...S.beurzen.values()], vandaag(), verborgenBeurzen());
    S.agenda.verplaatst = v.verplaatst; S.agenda.weg = v.weg;
    if (v.terug.length) await zetInst('beurzen_verborgen', verborgenBeurzen().filter(id => !v.terug.includes(id)));
    if (v.nieuw.length) {
      const rijen = new Map();
      for (const b of v.nieuw) { const id = await C.beursId(b); rijen.set(id, { id, naam: b.naam, datum: b.datum, plaats: b.plaats || null }); }
      const { data, error } = await sb.from('beurzen').upsert([...rijen.values()], { onConflict: 'id', ignoreDuplicates: true }).select();
      if (error) throw new Error(error.message);
      data.forEach(b => S.beurzen.set(b.id, b));
      if (data.length) toast(data.length === 1 ? `Nieuwe beurs van de site: ${data[0].naam}` : `${data.length} beurzen van de site toegevoegd`);
    }
    if (v.verplaatst.length || v.weg.length) toast('Agenda op de site is gewijzigd, kijk bij Beurzen', true);
    kiesBeursAuto();
    planRender();
  } catch (e) { console.error(e); S.agenda.op = 0; }
}

// Na een boeking: alleen de geraakte rijen ophalen.
async function ververs(txId, itemIds) {
  try {
    const [t, i] = await Promise.all([
      sb.from('transacties').select('*').eq('id', txId),
      itemIds
        ? (itemIds.length ? sb.from('items').select('*').in('id', itemIds) : Promise.resolve({ data: [] }))
        : sb.from('items').select('*').or(`in_tx.eq.${txId},uit_tx.eq.${txId}`),
    ]);
    if (t.error || i.error) throw new Error((t.error || i.error).message);
    t.data.forEach(r => S.tx.set(r.id, r));
    i.data.forEach(r => S.items.set(r.id, r));
  } catch (e) { console.error(e); herlaad(); }
}

async function metSlot(fn) {
  if (S.bezig) throw new Error('Even wachten, er loopt nog een boeking');
  S.bezig = true;
  document.body.classList.add('bezig');
  try { return await fn(); } finally { S.bezig = false; document.body.classList.remove('bezig'); }
}

function boek(fn, args, melding) {
  return metSlot(async () => {
    const eigen = fn === 'annuleer_transactie'
      ? [...S.items.values()].filter(i => i.in_tx === args.p_id || i.uit_tx === args.p_id).map(i => i.id)
      : null;
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    await ververs(eigen ? args.p_id : data, eigen);
    toast(melding);
    return data;
  });
}

function schrijf(tabel, rij, id, melding) {
  return metSlot(async () => {
    const q = id ? sb.from(tabel).update(rij).eq(tabel === 'instellingen' ? 'sleutel' : 'id', id) : sb.from(tabel).insert(rij);
    const { data, error } = await q.select();
    if (error) throw new Error(error.message);
    if (!data?.length) throw new Error('Opslaan is niet gelukt');
    if (tabel === 'instellingen') data.forEach(r => (S.inst[r.sleutel] = r.waarde));
    else data.forEach(r => MAPS[tabel].set(r.id, r));
    if (melding) toast(melding);
    return data[0];
  });
}

// ---------- kaarten-API ----------
async function haal(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('API ' + r.status);
  return r.json();
}
async function laadSets() {
  if (S.sets && Date.now() - S.sets.t < 864e5) return;
  try {
    const sets = await haal(`${API}/sets`);
    S.sets = { t: Date.now(), map: Object.fromEntries(sets.map(s => [s.id, s.name])) };
    ls.set('pd_sets', S.sets);
  } catch (e) { console.warn('sets', e); }
}
async function setKaarten(id) {
  if (!SETKAARTEN.has(id)) {
    const st = setInfo(id), lang = st.lang || 'en';
    const d = await haal(`${apiVoor(lang)}/sets/${encodeURIComponent(st.api || id)}`);
    let kaarten = d.cards || [];
    // Japans/Chinees: id met taal ervoor (zelfde code bestaat in meerdere talen) en een Engelse naam erbij.
    if (lang !== 'en') {
      const tabel = (await laadNamen().catch(() => ({})))[lang] || {};
      kaarten = kaarten.map(c => { const e = C.engelseNaam(c.name, tabel); return { ...c, api: c.id, lang, id: `${lang}/${c.id}`, naam_en: e.en, zoeknaam: e.zoek }; });
    }
    SETKAARTEN.set(id, kaarten);
  }
  return SETKAARTEN.get(id);
}
// Met een gekozen set: direct filteren als de kaarten van die set al geladen zijn.
function zoekInSet(sh) {
  const lijst = SETKAARTEN.get(sh.set);
  if (!lijst) return false;
  const { naam, nummer } = C.parseZoek(sh.q);
  sh.res = C.rangschik(C.filterKaarten(lijst, naam, nummer), nummer); sh.fout = null;
  return true;
}
async function zoekKaart() {
  const sh = S.sheet;
  if (sh.set) {
    sh.laden = !SETKAARTEN.has(sh.set); sh.fout = null; HER.zoekres();
    try { await setKaarten(sh.set); zoekInSet(sh); } catch (e) { console.warn(e); sh.fout = 'Deze set laden lukt nu niet. Probeer het zo nog eens.'; }
    sh.laden = false;
    if (S.sheet === sh) HER.zoekres();
    return;
  }
  await laadSets();
  const { naam, nummer, sets, zeker } = C.parseZoek(sh.q, alleSets());
  if (!naam && !nummer && !sets.length) return;
  sh.laden = true; sh.fout = null; HER.zoekres();
  try {
    let res = [];
    if (sets.length) {
      const lijsten = await Promise.all(sets.slice(0, 8).map(id => setKaarten(id).catch(() => [])));
      res = C.rangschik(C.filterKaarten(lijsten.flat(), naam, nummer), nummer, setDatums());
    }
    if ((!zeker || !res.length) && (naam || nummer)) {
      const p = new URLSearchParams();
      if (naam) p.set('name', naam);
      if (nummer) p.set('localId', nummer);
      let los = await haal(`${API}/cards?${p}&pagination:page=1&pagination:itemsPerPage=120`);
      if (!los.length && naam && nummer) {
        los = (await haal(`${API}/cards?name=${encodeURIComponent(naam)}`)).filter(c => C.kaalNr(c.localId) === C.kaalNr(nummer));
      }
      const al = new Set(res.map(c => c.id));
      res = [...res, ...C.rangschik(los.filter(c => !al.has(c.id)), nummer, setDatums())];
    }
    sh.res = res.slice(0, 120);
  } catch (e) {
    console.warn(e);
    sh.fout = 'Zoeken lukt nu niet. Voeg de kaart handmatig toe.';
  }
  sh.laden = false;
  if (S.sheet === sh) HER.zoekres();
}

// Na een scan: kaarten met dit nummer in de kandidaat-sets, beste naam bovenaan.
// Precies één kaart: meteen door naar het invulscherm.
async function zoekScan(doel, r) {
  open('zoek', { doel, q: r.label, res: null, set: null, setq: '', laden: true, scan: r });
  const sh = S.sheet;
  try {
    let res = [];
    if (r.sets.length) {
      const lijsten = await Promise.all(r.sets.slice(0, 12).map(id => setKaarten(id).catch(() => [])));
      res = C.filterKaarten(lijsten.flat(), '', r.nummer);
    }
    if (!res.length) res = await haal(`${API}/cards?localId=${encodeURIComponent(r.nummer)}&pagination:page=1&pagination:itemsPerPage=120`).catch(() => []);
    for (const c of res) c.score = r.naamTekst ? C.naamScore(c.name, r.naamTekst) : 0;
    const datum = setDatums();
    res.sort((a, b) => b.score - a.score || (datum[C.setIdVan(b.id)] || '').localeCompare(datum[C.setIdVan(a.id)] || ''));
    // Als de naam duidelijk past, alleen de kaarten met die naam houden.
    if (res.length > 1 && res[0].score >= 0.75) res = res.filter(c => c.score >= res[0].score - 0.15);
    sh.res = res;
  } catch (e) {
    console.warn(e);
    sh.fout = 'Zoeken lukt nu niet. Typ de naam erbij of voeg de kaart handmatig toe.';
  }
  sh.laden = false;
  if (S.sheet !== sh) return;
  if (sh.res?.length === 1) return A['kies-kaart']({ n: 0 });
  HER.zoekres();
}

// ---------- bouwstenen voor schermen ----------
const veld = (label, pad, o = {}) => `<label class="veld ${o.kl || ''}"><span>${label}</span><input data-m="${pad}" value="${esc(pak(pad) ?? '')}" ${o.type ? `type="${o.type}"` : ''} ${o.dec ? 'inputmode="decimal"' : ''} ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.attr || ''} autocomplete="off"></label>`;
const kies = (label, pad, opties, attr = '') => `<label class="veld"><span>${label}</span><select data-m="${pad}" ${attr}>${opties.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(pak(pad) ?? '') === String(v) ? 'selected' : ''}>${esc(t)}</option>`; }).join('')}</select></label>`;
const seg = (pad, opties) => `<div class="seg">${opties.map(([v, t]) => `<button type="button" data-a="zet" data-pad="${pad}" data-v="${v}" class="${pak(pad) === v ? 'aan' : ''}">${t}</button>`).join('')}</div>`;
const plaatje = (i, groot) => (i?.afbeelding_url
  ? `<img loading="lazy" src="${esc(groot ? i.afbeelding_url.replace('/low.', '/high.') : i.afbeelding_url)}" alt="">`
  : `<span class="noimg">${SOORT_KORT[i?.soort] || '?'}</span>`);
const itemSub = i => [i.set_naam, i.nummer && '#' + i.nummer, i.conditie, i.taal && i.taal !== 'EN' && i.taal, i.variant, i.grading, i.locatie].filter(Boolean).join(' · ');
const regelTot = r => (C.num(r.inkoopprijs) || 0) * Math.max(1, parseInt(r.aantal, 10) || 1);
const bonTotaal = bon => C.rond(bon.regels.reduce((a, r) => a + regelTot(r), 0));
const mandjeTotaal = () => C.rond(S.mandje.reduce((a, m) => a + (C.num(m.prijs) || 0), 0));

function regelsNaarItems(regels, prijsLabel) {
  return regels.map(r => {
    if (!r.naam.trim()) throw new Error('Een kaart heeft nog geen naam');
    const prijs = C.num(r.inkoopprijs);
    if (prijs == null || prijs < 0) throw new Error(`${prijsLabel} ontbreekt bij ${r.naam}`);
    const { trend, ...rest } = r;
    for (const k of Object.keys(rest)) if (typeof rest[k] === 'string' && rest[k].trim() === '') rest[k] = null;
    return {
      ...rest, naam: r.naam.trim(), inkoopprijs: prijs, marktwaarde: C.num(r.marktwaarde),
      aantal: Math.max(1, parseInt(r.aantal, 10) || 1),
      inkoop_btw: r.btw_regime === 'btw' ? C.btwUit(prijs, 21) : 0,
      grading: r.soort === 'graded' ? r.grading || null : null,
    };
  });
}

// ---------- schermen ----------
function render() {
  S.dirty = false;
  const app = $('#app');
  if (!S.authKlaar) { app.innerHTML = `<div class="laden">${MARK}<p>Laden</p></div>`; return; }
  if (!S.user) { app.innerHTML = vLogin(); return; }
  if (S.fout) { app.innerHTML = `<div class="laden"><p>${esc(S.fout)}</p><button class="knop" data-a="opnieuw">Opnieuw proberen</button><button class="knop tweede" data-a="uitloggen">Uitloggen</button></div>`; return; }
  if (!S.geladen) { app.innerHTML = `<div class="laden">${MARK}<p>Laden</p></div>`; return; }
  const b = actieveBeurs();
  app.innerHTML = `
    <header class="top">
      <div class="merk">${MARK}<span>PULLDISTRICT</span></div>
      <button class="chip ${b ? 'aan' : ''}" data-a="tab" data-tab="meer" data-sub="beurzen">${b ? esc(b.naam) : 'Geen beurs'}</button>
    </header>
    ${S.online ? '' : '<div class="melding">Geen verbinding. Boeken kan weer zodra je online bent.</div>'}
    <main>${VIEWS[S.tab]()}</main>
    ${S.mandje.length && S.tab === 'voorraad' ? vMandjeBalk() : ''}
    <nav class="nav">${TABS.map(([k, t]) => `<button data-a="tab" data-tab="${k}" class="${S.tab === k ? 'aan' : ''}">${t}${k === 'trade' && S.mandje.length ? `<i>${S.mandje.length}</i>` : ''}</button>`).join('')}</nav>`;
  herbereken();
}

function renderSheet() {
  const root = $('#sheet-root');
  if (!S.sheet) { root.innerHTML = ''; document.body.classList.remove('sheet-open'); return; }
  const oud = $('.sheet', root)?.scrollTop || 0;
  root.innerHTML = `<div class="sheet-bg" data-a="sluit-bg"><div class="sheet"><button class="sluit" data-a="sluit" aria-label="Sluiten">×</button>${SHEETS[S.sheet.type](S.sheet)}</div></div>`;
  document.body.classList.add('sheet-open');
  $('.sheet', root).scrollTop = oud;
  herbereken();
  initTeken();
}

let renderTimer;
function planRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    const a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) { S.dirty = true; return; }
    render();
  }, 120);
}

function vLogin() {
  return `<form class="login" data-f="login">
    <div class="merk groot">${MARK}<span>PULLDISTRICT</span><small>ADMINISTRATIE</small></div>
    <label class="veld"><span>E-mail</span><input data-m="login.email" type="email" value="${esc(S.login.email)}" autocomplete="username" autocapitalize="off" required></label>
    <label class="veld"><span>Wachtwoord</span><input data-m="login.wachtwoord" type="password" value="${esc(S.login.wachtwoord)}" autocomplete="current-password" required></label>
    ${S.login.fout ? `<p class="waarschuwing">${esc(S.login.fout)}</p>` : ''}
    <button class="knop">Inloggen</button>
  </form>`;
}

// --- Voorraad ---
// Handmatig ingevoerde kaarten hebben alleen een setnaam, geen setcode.
const inSet = (i, id) => { if (i.set_code) return i.set_code === id; const st = setInfo(id); return !!i.set_naam && i.set_naam === st.naam && (i.taal || 'EN') === (st.taal || 'EN'); };
// Setfilter: eerst de sets die je hebt (met aantal), daarna alle uitgebrachte sets per serie.
function vSetFilter() {
  const sets = alleSets(), opNaam = new Map(sets.slice().reverse().map(s => [s.naam, s.id])), n = new Map(), series = new Map();
  for (const i of S.items.values()) {
    if (i.status === 'vervallen' || (i.status === 'voorraad') !== (S.fStatus === 'voorraad')) continue;
    const id = i.set_code || opNaam.get(i.set_naam);
    if (id) n.set(id, (n.get(id) || 0) + 1);
  }
  const optie = (s, tel) => `<option value="${esc(s.id)}" ${S.fSet === s.id ? 'selected' : ''}>${esc(setLabel(s))}${tel ? ` · ${tel}` : ''}</option>`;
  for (const s of sets) if (!n.has(s.id)) series.set(s.serie || 'Overig', [...(series.get(s.serie || 'Overig') || []), s]);
  return `<select class="setfilter" data-m="fSet" data-her="lijst" aria-label="Filter op set"><option value="">Alle sets</option>
    ${n.size ? `<optgroup label="${S.fStatus === 'voorraad' ? 'In je voorraad' : 'Verkocht'}">${sets.filter(s => n.has(s.id)).map(s => optie(s, n.get(s.id))).join('')}</optgroup>` : ''}
    ${[...series].map(([serie, l]) => `<optgroup label="${esc(serie)}">${l.map(s => optie(s)).join('')}</optgroup>`).join('')}</select>`;
}
function gefilterd() {
  const woorden = S.zoek.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const uit = [];
  for (const i of S.items.values()) {
    if (i.status === 'vervallen') continue;
    if (S.fStatus === 'voorraad' ? i.status !== 'voorraad' : i.status === 'voorraad') continue;
    if (S.fSoort && i.soort !== S.fSoort) continue;
    if (S.fSet && !inSet(i, S.fSet)) continue;
    if (woorden.length) {
      const t = `${i.naam} ${i.set_naam || ''} ${SETMAP.get(i.set_code)?.code || ''} ${i.nummer || ''} ${i.locatie || ''} ${i.grading || ''} ${i.variant || ''} ${i.notitie || ''} #${i.volgnr}`.toLowerCase();
      if (!woorden.every(w => t.includes(w))) continue;
    }
    uit.push(i);
  }
  return uit.sort((a, b) => b.volgnr - a.volgnr);
}
function rij(i) {
  const rechts = i.status === 'voorraad'
    ? `<b>${C.eur(i.marktwaarde) || 'geen prijs'}</b><small>in ${C.eur(i.inkoopprijs)}</small>`
    : `<b>${C.eur(i.verkoopprijs)}</b><small>${STATUS[i.status]}</small>`;
  return `<button class="rij ${S.mandje.some(m => m.id === i.id) ? 'gekozen' : ''}" data-a="open" data-sheet="item" data-id="${i.id}">${plaatje(i)}<span class="rij-m"><b>${esc(i.naam)}</b><small>${esc(itemSub(i))}</small></span><span class="rij-r">${rechts}</span></button>`;
}
function vLijst() {
  const l = gefilterd();
  if (!l.length) return `<p class="leeg">${S.items.size ? (S.fSet && !S.zoek.trim() ? 'Geen kaarten van deze set.' : 'Niets gevonden.') : 'Nog geen voorraad. Begin bij Inkoop.'}</p>`;
  const som = (k) => l.reduce((a, i) => a + (Number(i[k]) || 0), 0);
  const kop = S.fStatus === 'voorraad'
    ? `${l.length} items · inkoop ${C.eur(som('inkoopprijs'))} · markt ${C.eur(som('marktwaarde'))}`
    : `${l.length} items · verkocht voor ${C.eur(som('verkoopprijs'))}`;
  return `<p class="som">${kop}</p>${l.slice(0, S.toon).map(rij).join('')}${l.length > S.toon ? `<button class="knop tweede" data-a="meer-tonen">Toon meer (${l.length - S.toon})</button>` : ''}`;
}
function vVoorraad() {
  return `
    <div class="zoekbalk"><input type="search" data-m="zoek" data-her="lijst" value="${esc(S.zoek)}" placeholder="Zoek op naam, set, nummer of notitie" autocomplete="off"></div>
    ${vSetFilter()}
    <div class="chips">
      ${[['', 'Alles'], ...SOORTEN].map(([v, t]) => `<button data-a="zet" data-pad="fSoort" data-v="${v}" class="chip ${S.fSoort === v ? 'aan' : ''}">${t}</button>`).join('')}
      <button data-a="zet" data-pad="fStatus" data-v="${S.fStatus === 'voorraad' ? 'weg' : 'voorraad'}" class="chip ${S.fStatus === 'weg' ? 'aan' : ''}">Verkocht</button>
    </div>
    <div id="lijst">${vLijst()}</div>`;
}
function vMandjeBalk() {
  return `<div class="mandje"><span><b>${S.mandje.length}</b> in mandje</span><span>
    <button class="knop klein" data-a="open" data-sheet="verkoop">Verkopen</button>
    <button class="knop klein tweede" data-a="tab" data-tab="trade">Trade</button>
    <button class="knop klein tweede" data-a="mandje-leeg">Leeg</button></span></div>`;
}
function mandjeRegel(m, n) {
  const i = S.items.get(m.id);
  if (!i) return '';
  return `<div class="regel">${plaatje(i)}<span class="rij-m"><b>${esc(i.naam)}</b><small>markt ${C.eur(i.marktwaarde) || '?'} · in ${C.eur(i.inkoopprijs)}</small></span><input class="prijs" inputmode="decimal" data-m="mandje.${n}.prijs" value="${esc(m.prijs ?? '')}" placeholder="prijs" autocomplete="off"><button class="x" data-a="mandje" data-id="${m.id}" aria-label="Verwijder">×</button></div>`;
}

// --- Inkoop en trade ---
function vBon(doel) {
  return S[doel].regels.map((r, n) => `<div class="regel"><button class="regel-k" data-a="regel" data-doel="${doel}" data-n="${n}">${plaatje(r)}<span class="rij-m"><b>${(parseInt(r.aantal, 10) || 1) > 1 ? esc(r.aantal) + '× ' : ''}${esc(r.naam)}</b><small>${esc([r.set_naam, r.nummer && '#' + r.nummer, r.conditie, r.btw_regime === 'btw' && 'btw-factuur'].filter(Boolean).join(' · '))}</small></span><span class="rij-r"><b>${C.num(r.inkoopprijs) == null ? 'prijs?' : C.eur(C.num(r.inkoopprijs))}</b><small>markt ${C.eur(C.num(r.marktwaarde)) || '?'}</small></span></button><button class="x" data-a="regel-del" data-doel="${doel}" data-n="${n}" aria-label="Verwijder">×</button></div>`).join('');
}
const bonKnoppen = doel => `<button class="knop scanknop" data-a="scan" data-doel="${doel}">Scan kaart met camera</button><div class="knoppen"><button class="knop tweede" data-a="open" data-sheet="zoek" data-doel="${doel}">+ Kaart zoeken</button><button class="knop tweede" data-a="regel" data-doel="${doel}">+ Handmatig</button></div>`;

function vInkoop() {
  const b = S.inkoop;
  if (!b.datum) b.datum = kop().datum;
  return `<h1>Inkoop</h1>
    <div class="kaart">
      ${veld('Verkoper (naam)', 'inkoop.tegenpartij', { ph: `verplicht vanaf ${C.eur(grens())}` })}
      <div class="rij2">${veld('Datum', 'inkoop.datum', { type: 'date' })}<div class="veld"><span>Betaald uit</span>${seg('betaalwijze', BETAAL)}</div></div>
    </div>
    ${vBon('inkoop') || '<p class="leeg">Nog geen kaarten op deze bon.</p>'}
    ${bonKnoppen('inkoop')}
    ${b.regels.length ? `
      <div class="kaart">
        <div class="rij2 onder">${veld('Totaalprijs collectie', 'inkoop.totaal', { dec: 1, ph: 'bijv. 250' })}<button class="knop tweede" data-a="verdeel-bon" data-doel="inkoop">Verdeel</button></div>
        <p class="hint">Verdeelt het bedrag over de kaarten naar rato van marktwaarde.</p>
      </div>
      <p class="totaal">Totaal <b data-calc="inkoopTotaal"></b></p>
      <p class="waarschuwing" data-calc="inkoopGrens"></p>
      <button class="knop" data-a="boek-inkoop">Inkoop boeken</button>` : ''}`;
}

function vTrade() {
  return `<h1>Trade</h1>
    <h3>Eruit</h3>
    ${S.mandje.length ? S.mandje.map(mandjeRegel).join('') : '<p class="leeg">Zet kaarten uit de voorraad in het mandje.</p>'}
    <div class="knoppen"><button class="knop tweede" data-a="tab" data-tab="voorraad">+ Kiezen in voorraad</button></div>
    <h3>Erin</h3>
    ${vBon('trade') || '<p class="leeg">Nog niets.</p>'}
    ${bonKnoppen('trade')}
    <div class="kaart">
      <p class="totaal">Eruit <b data-calc="tradeUit"></b></p>
      <p class="totaal">Erin <b data-calc="tradeIn"></b></p>
      <p class="totaal accent" data-calc="tradeSaldo"></p>
      <button class="knop tweede" data-a="gelijk">Gelijk oversteken</button>
      <p class="hint">Gelijk oversteken zet de inruilwaarde gelijk aan wat eruit gaat, verdeeld naar marktwaarde.</p>
      <div class="veld"><span>Bijbetaling via</span>${seg('betaalwijze', BETAAL)}</div>
      ${veld('Naam klant', 'trade.tegenpartij', { ph: `verplicht vanaf ${C.eur(grens())} erin` })}
    </div>
    <button class="knop" data-a="boek-trade">Trade boeken</button>`;
}

// --- Kosten ---
function vKosten() {
  const f = S.kf, b = actieveBeurs();
  if (!f.datum) f.datum = kop().datum;
  const lijst = [...S.kosten.values()].filter(k => k.status === 'actief').sort((a, z) => (z.datum > a.datum ? 1 : z.datum < a.datum ? -1 : z.volgnr - a.volgnr));
  const jaar = vandaag().slice(0, 4);
  const ditJaar = lijst.filter(k => k.datum.startsWith(jaar));
  return `<h1>Kosten</h1>
    <div class="kaart">
      ${veld('Omschrijving', 'kf.omschrijving', { ph: 'bijv. tafel CardView Waalre' })}
      <div class="rij2">${veld('Bedrag incl. btw', 'kf.bedrag', { dec: 1 })}${kies('Btw op de bon', 'kf.btw_tarief', [['0', 'Geen btw'], ['21', '21%'], ['9', '9%']])}</div>
      <div class="rij2">${kies('Categorie', 'kf.categorie', CATS)}${veld('Datum', 'kf.datum', { type: 'date' })}</div>
      <div class="veld"><span>Betaald uit</span>${seg('kf.betaalwijze', BETAAL)}</div>
      ${b ? `<label class="vink"><input type="checkbox" data-m="kf.beurs" ${f.beurs ? 'checked' : ''}> Hoort bij ${esc(b.naam)}</label>` : ''}
      ${bonKiezer()}
      <p class="hint" data-calc="kostenBtw"></p>
      <button class="knop" data-a="boek-kosten">Kosten opslaan</button>
    </div>
    <p class="som">${jaar}: ${C.eur(ditJaar.reduce((a, k) => a + Number(k.bedrag), 0))} in ${ditJaar.length} posten</p>
    ${lijst.slice(0, 150).map(kostRij).join('') || '<p class="leeg">Nog geen kosten.</p>'}`;
}
// --- Bonnen (fase 2d) ---
const BON_MAX = 200 * 1024, PDF_MAX = 2 * 1024 * 1024;
const bonInput = doel => `<input type="file" accept="image/*,application/pdf" data-bon="${doel}" hidden>`;
function bonKiezer() {
  const b = S.bon;
  if (!b) return `<label class="knop tweede bonknop">${bonInput('kf')}📷 Foto van bon of factuur</label>`;
  return `<div class="bonvoorbeeld">${b.type === 'application/pdf' ? `<span class="bonpdf">PDF</span>` : `<img src="${b.url}" alt="Bon">`}
    <span class="rij-m"><b>${b.type === 'application/pdf' ? esc(b.naam) : 'Foto van bon of factuur'}</b><small>${Math.round(b.blob.size / 1024)} KB</small></span>
    <button class="x" data-a="bon-weg" aria-label="Bon weghalen">×</button></div>`;
}
function laadImg(file) {
  return new Promise((ok, nee) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); nee(new Error('Deze foto kan niet worden gelezen')); };
    img.src = url;
  });
}
const naarBlob = (c, q) => new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
// Verkleint een foto tot een JPEG van hooguit ca 200 KB.
async function verklein(file) {
  const img = await laadImg(file);
  let schaal = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  for (let poging = 0; poging < 8; poging++) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * schaal));
    c.height = Math.max(1, Math.round(img.naturalHeight * schaal));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.72, 0.62, 0.52]) {
      const blob = await naarBlob(c, q);
      if (blob && blob.size <= BON_MAX) return blob;
    }
    schaal *= 0.8;
  }
  throw new Error('Foto kon niet klein genoeg worden gemaakt');
}
async function maakBon(file) {
  if (file.type === 'application/pdf') {
    if (file.size > PDF_MAX) throw new Error('PDF is groter dan 2 MB');
    return { blob: file, type: 'application/pdf', naam: file.name || 'bon.pdf' };
  }
  if (file.type && !file.type.startsWith('image/')) throw new Error('Kies een foto of PDF');
  return { blob: await verklein(file), type: 'image/jpeg', naam: 'bon.jpg' };
}
async function uploadBon(bon, datum) {
  const pad = `${String(datum || vandaag()).slice(0, 4)}/${crypto.randomUUID()}.${bon.type === 'application/pdf' ? 'pdf' : 'jpg'}`;
  const { error } = await sb.storage.from('bonnen').upload(pad, bon.blob, { contentType: bon.type, upsert: false });
  if (error) throw new Error('Bon uploaden mislukt: ' + error.message);
  return pad;
}
function zetBon(bon) {
  if (S.bon?.url) URL.revokeObjectURL(S.bon.url);
  S.bon = bon ? { ...bon, url: bon.type === 'application/pdf' ? null : URL.createObjectURL(bon.blob) } : null;
}
async function bonUrl(pad) {
  const oud = S.bonUrls.get(pad);
  if (oud && oud.tot > Date.now()) return oud.url;
  const { data, error } = await sb.storage.from('bonnen').createSignedUrl(pad, 3600);
  if (error) throw new Error('Bon ophalen mislukt: ' + error.message);
  S.bonUrls.set(pad, { url: data.signedUrl, tot: Date.now() + 3300 * 1000 });
  return data.signedUrl;
}
function bonBlok(k) {
  const pad = k.bon_pad;
  const knop = k.status === 'actief' ? `<label class="knop tweede bonknop">${bonInput('kost')}📷 ${pad ? 'Andere bon of factuur' : 'Bon of factuur toevoegen'}</label>` : '';
  if (!pad) return `<h3>Bon of factuur</h3><p class="hint">Nog geen bon of factuur bij deze post.</p>${knop}`;
  const c = S.bonUrls.get(pad);
  if (!c || c.tot <= Date.now()) {
    bonUrl(pad).then(() => { if (S.sheet?.type === 'kost') renderSheet(); }).catch(meldFout);
    return `<h3>Bon of factuur</h3><p class="hint">Bon laden...</p>${knop}`;
  }
  const inhoud = pad.endsWith('.pdf')
    ? `<a class="knop tweede" href="${esc(c.url)}" target="_blank" rel="noopener">PDF openen</a>`
    : `<a href="${esc(c.url)}" target="_blank" rel="noopener"><img class="bonfoto" src="${esc(c.url)}" alt="Bon"></a>`;
  return `<h3>Bon of factuur</h3>${inhoud}${knop}`;
}
async function bonGekozen(input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const bon = await maakBon(file);
  if (input.dataset.bon === 'kf') { zetBon(bon); render(); return; }
  const k = S.kosten.get(S.sheet?.id);
  if (!k) return;
  await metSlot(async () => { k._pad = await uploadBon(bon, k.datum); });
  const pad = k._pad; delete k._pad;
  await schrijf('kosten', { bon_pad: pad }, k.id, 'Bon opgeslagen');
  renderSheet(); render();
}

// --- Documenten (fase 3c) ---
// Inkoopverklaring met handtekening: pdf in private bucket `documenten`, gegevens in tabel documenten (alleen insert).
// Verkoopbon: wordt steeds opnieuw gemaakt uit de transactie, niet bewaard.
const itemOmschr = i => [i.naam, i.set_naam, i.nummer && '#' + i.nummer, i.conditie, i.taal && i.taal !== 'EN' && i.taal, i.variant, i.grading].filter(Boolean).join(' · ');
const txItems = (t, kant) => [...S.items.values()].filter(i => i[kant] === t.id);
const docsVan = t => [...S.docs.values()].filter(d => d.tx_id === t.id).sort((a, b) => a.volgnr - b.volgnr);
const bedrijf = () => ({ naam: 'PullDistrict VOF', ...(S.inst.bedrijf || {}) });
function verklaringOntbreekt() {
  const erin = new Map();
  for (const i of S.items.values()) if (i.in_tx) erin.set(i.in_tx, (erin.get(i.in_tx) || 0) + Number(i.inkoopprijs || 0));
  const heeft = new Set([...S.docs.values()].map(d => d.tx_id));
  return [...S.tx.values()].filter(t => t.status === 'actief' && (t.soort === 'inkoop' || t.soort === 'trade') && (erin.get(t.id) || 0) >= grens() && !heeft.has(t.id))
    .sort((a, b) => a.volgnr - b.volgnr);
}
async function docUrl(pad) {
  const k = 'doc:' + pad, oud = S.bonUrls.get(k);
  if (oud && oud.tot > Date.now()) return oud.url;
  const { data, error } = await sb.storage.from('documenten').createSignedUrl(pad, 3600);
  if (error) throw new Error('Document ophalen mislukt: ' + error.message);
  S.bonUrls.set(k, { url: data.signedUrl, tot: Date.now() + 3300 * 1000 });
  return data.signedUrl;
}
function docRij(d) {
  const c = S.bonUrls.get('doc:' + d.pad);
  const tekst = `<span class="rij-m"><b>Inkoopverklaring</b><small>${esc(d.naam)} · ${datumNL(d.datum)} · getekend</small></span><span class="rij-r"><b>${C.eur(d.bedrag)}</b><small>${c && c.tot > Date.now() ? 'openen ›' : 'laden'}</small></span>`;
  if (!c || c.tot <= Date.now()) {
    docUrl(d.pad).then(() => { if (S.sheet?.type === 'tx') renderSheet(); }).catch(meldFout);
    return `<div class="rij">${tekst}</div>`;
  }
  return `<a class="rij" href="${esc(c.url)}" target="_blank" rel="noopener">${tekst}</a>`;
}
function docBlok(t, erin, eruit) {
  const docs = docsVan(t), inkoop = (t.soort === 'inkoop' || t.soort === 'trade') && erin.length, verkoop = (t.soort === 'verkoop' || t.soort === 'trade') && eruit.length;
  if (!inkoop && !verkoop) return '';
  const erinTot = erin.reduce((a, i) => a + Number(i.inkoopprijs || 0), 0);
  return `<h3>Documenten</h3>
    ${docs.map(docRij).join('')}
    ${inkoop && !docs.length && erinTot >= grens() && t.status === 'actief' ? `<p class="waarschuwing">Inkoopverklaring ontbreekt. Verplicht vanaf ${C.eur(grens())}.</p>` : ''}
    ${inkoop && t.status === 'actief' ? `<button class="knop ${docs.length ? 'tweede' : ''}" data-a="verklaring" data-id="${t.id}">${docs.length ? 'Nieuwe inkoopverklaring' : 'Inkoopverklaring maken'}</button>` : ''}
    ${verkoop && t.status === 'actief' ? `<button class="knop tweede" data-a="verkoopbon" data-id="${t.id}">Verkoopbon voor de klant</button>` : ''}`;
}

function openVerklaring(txId) {
  const t = S.tx.get(txId);
  if (!t) throw new Error('Transactie niet gevonden');
  const vorige = docsVan(t).pop();
  open('verklaring', {
    id: txId, lijnen: [], gelezen: false,
    v: { naam: vorige?.naam || t.tegenpartij || '', adres: vorige?.adres || '', postcode_plaats: vorige?.postcode_plaats || '', email: vorige?.email || '', plaats: vorige?.plaats || S.beurzen.get(t.beurs_id)?.plaats || '' },
  });
}
function shVerklaring(sh) {
  const t = S.tx.get(sh.id);
  if (!t) return '<p class="leeg">Transactie niet gevonden.</p>';
  const erin = txItems(t, 'in_tx'), tot = C.rond(erin.reduce((a, i) => a + Number(i.inkoopprijs || 0), 0));
  const b = bedrijf();
  return `<h2>Inkoopverklaring</h2>
    <p class="som">#${t.volgnr} ${TXNAAM[t.soort]} · ${datumNL(t.datum)} · ${erin.length} stuks · ${C.eur(tot)}</p>
    ${b.adres ? '' : '<p class="waarschuwing">Het bedrijfsadres ontbreekt nog. Vul het in bij Meer > Instellingen, het moet op de verklaring staan.</p>'}
    <div class="kaart">
      ${veld('Naam verkoper', 'sheet.v.naam', { attr: 'autocapitalize="words"' })}
      ${veld('Adres', 'sheet.v.adres', { ph: 'straat en huisnummer' })}
      ${veld('Postcode en plaats', 'sheet.v.postcode_plaats')}
      <div class="rij2">${veld('E-mail (optioneel)', 'sheet.v.email', { type: 'email' })}${veld('Plaats inkoop', 'sheet.v.plaats', { ph: 'bijv. Waalwijk' })}</div>
    </div>
    <h3>Verklaring verkoper</h3>
    <p class="hint">De verkoper verklaart dat hij de kaarten als particulier heeft verkocht, zonder btw. Dat hij eigenaar is en de kaarten vrij zijn van rechten van derden. En dat hij ${t.soort === 'trade' ? 'de ruil en eventuele bijbetaling' : 'het bedrag van ' + C.eur(tot)} heeft ontvangen.</p>
    <label class="vink"><input type="checkbox" data-m="sheet.gelezen" ${sh.gelezen ? 'checked' : ''}> Verkoper heeft de verklaring gelezen</label>
    <h3>Handtekening verkoper</h3>
    <canvas id="teken" class="teken" aria-label="Teken hier met je vinger"></canvas>
    <div class="teken-onder"><small>Teken met je vinger in het vak</small><button class="knop klein tweede" data-a="teken-wis">Opnieuw</button></div>
    <button class="knop" data-a="verklaring-ok">Ondertekenen en opslaan</button>
    <p class="hint">De pdf wordt bewaard en is daarna niet meer te wijzigen. Fout gemaakt? Maak een nieuwe verklaring.</p>`;
}

// Handtekening: lijnen als punten 0..1, zodat ze bij elke schermgrootte opnieuw te tekenen zijn.
function tekenLijnen(ctx, w, h, lijnen, dik) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = dik;
  for (const l of lijnen) {
    ctx.beginPath();
    l.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
    if (l.length === 1) ctx.lineTo(l[0][0] * w + 0.1, l[0][1] * h);
    ctx.stroke();
  }
}
function tekenOpnieuw() {
  const c = $('#teken'), sh = S.sheet;
  if (!c || !sh) return;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#17181A';
  tekenLijnen(ctx, c.width, c.height, sh.lijnen, 2.5 * (window.devicePixelRatio || 1));
}
function initTeken() {
  const c = $('#teken');
  if (!c) return;
  const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
  tekenOpnieuw();
  let lijn = null;
  const punt = e => { const b = c.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))]; };
  c.addEventListener('pointerdown', e => { e.preventDefault(); c.setPointerCapture(e.pointerId); lijn = [punt(e)]; S.sheet.lijnen.push(lijn); tekenOpnieuw(); });
  c.addEventListener('pointermove', e => { if (!lijn) return; e.preventDefault(); lijn.push(punt(e)); tekenOpnieuw(); });
  const stop = () => { lijn = null; };
  c.addEventListener('pointerup', stop); c.addEventListener('pointercancel', stop);
}
async function handtekeningJpeg(lijnen) {
  const w = 900, h = 300, c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.strokeStyle = '#17181A';
  tekenLijnen(ctx, w, h, lijnen, 5);
  const blob = await naarBlob(c, 0.85);
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), w, h };
}
const nuNL = () => new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', dateStyle: 'short', timeStyle: 'short' }).format(new Date());
const regelVan = (i, k) => ({ omschrijving: itemOmschr(i), aantal: 1, prijs: Number(i[k]) || 0 });

async function verklaringOpslaan() {
  const sh = S.sheet, t = S.tx.get(sh.id), v = sh.v, leeg = s => String(s ?? '').trim();
  if (!t) throw new Error('Transactie niet gevonden');
  if (!leeg(v.naam)) throw new Error('Vul de naam van de verkoper in');
  if (!leeg(v.adres) || !leeg(v.postcode_plaats)) throw new Error('Vul het adres van de verkoper in');
  if (!sh.gelezen) throw new Error('Vink aan dat de verkoper de verklaring heeft gelezen');
  if (!sh.lijnen.some(l => l.length > 2)) throw new Error('Laat de verkoper eerst tekenen');
  const erin = txItems(t, 'in_tx');
  const bedrag = C.rond(erin.reduce((a, i) => a + Number(i.inkoopprijs || 0), 0));
  const datum = t.datum, getekend = nuNL();
  const bytes = PDF.inkoopverklaring({
    bedrijf: bedrijf(), nummer: `Transactie #${t.volgnr}`, datum, plaats: leeg(v.plaats),
    verkoper: { naam: leeg(v.naam), adres: leeg(v.adres), postcode_plaats: leeg(v.postcode_plaats), email: leeg(v.email) },
    regels: erin.map(i => regelVan(i, 'inkoopprijs')), trade: t.soort === 'trade', betaalwijze: t.betaalwijze,
    bijbetaling: t.soort === 'trade' ? Math.max(0, -Number(t.bedrag || 0)) : 0,
    handtekening: await handtekeningJpeg(sh.lijnen), getekend_op: getekend, namens: lidNaam(ikEmail()),
  });
  const pad = `${String(datum).slice(0, 4)}/${crypto.randomUUID()}.pdf`;
  await metSlot(async () => {
    const { error } = await sb.storage.from('documenten').upload(pad, new Blob([bytes], { type: 'application/pdf' }), { contentType: 'application/pdf', upsert: false });
    if (error) throw new Error(/bucket/i.test(error.message) ? 'De opslag voor documenten bestaat nog niet. Draai eerst de SQL van fase 3c.' : 'Uploaden mislukt: ' + error.message);
  });
  try {
    await schrijf('documenten', {
      soort: 'inkoopverklaring', tx_id: t.id, datum, naam: leeg(v.naam), adres: leeg(v.adres), postcode_plaats: leeg(v.postcode_plaats),
      email: leeg(v.email) || null, plaats: leeg(v.plaats) || null, bedrag, pad, gemaakt_door: ikEmail(),
    }, null, 'Inkoopverklaring opgeslagen');
  } catch (e) {
    throw new Error(/documenten/.test(e.message) ? 'De tabel documenten bestaat nog niet. Draai eerst de SQL van fase 3c.' : e.message);
  }
  toonPdf(bytes, `inkoopverklaring-${t.volgnr}-${datum}.pdf`, 'Inkoopverklaring opgeslagen', t.id);
}

function maakVerkoopbon(txId) {
  const t = S.tx.get(txId);
  if (!t) throw new Error('Transactie niet gevonden');
  const eruit = txItems(t, 'uit_tx'), erin = t.soort === 'trade' ? txItems(t, 'in_tx') : [];
  const bytes = PDF.verkoopbon({
    bedrijf: bedrijf(), nummer: `Transactie #${t.volgnr}`, datum: t.datum, klant: t.tegenpartij || '', beurs: S.beurzen.get(t.beurs_id)?.naam || '',
    verkocht: eruit.map(i => regelVan(i, 'verkoopprijs')), ingeruild: erin.map(i => regelVan(i, 'inkoopprijs')),
    ontvangen: Number(t.bedrag || 0), betaalwijze: t.betaalwijze, kor: C.korActief(t.datum, korVanaf()),
  });
  toonPdf(bytes, `verkoopbon-${t.volgnr}-${t.datum}.pdf`, 'Verkoopbon', t.id);
}
function toonPdf(bytes, naam, titel, txId) {
  if (S.sheet?.type === 'pdf' && S.sheet.url) URL.revokeObjectURL(S.sheet.url);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  open('pdf', { blob, naam, titel, id: txId, url: URL.createObjectURL(blob) });
}
function shPdf(sh) {
  return `<h2>${esc(sh.titel)}</h2>
    <p class="som">${esc(sh.naam)} · ${Math.max(1, Math.round(sh.blob.size / 1024))} KB</p>
    <button class="knop" data-a="pdf-delen">Delen of opslaan</button>
    <a class="knop tweede" href="${esc(sh.url)}" target="_blank" rel="noopener" download="${esc(sh.naam)}">PDF openen</a>
    <button class="knop tweede" data-a="pdf-terug" data-id="${sh.id}">Naar de transactie</button>
    <p class="hint">Met Delen kun je hem mailen, appen of in Bestanden zetten.</p>`;
}
async function deelPdf(sh) {
  const file = new File([sh.blob], sh.naam, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: sh.naam }); } catch (e) { if (e.name !== 'AbortError') throw e; }
    return;
  }
  const a = document.createElement('a');
  a.href = sh.url; a.download = sh.naam;
  document.body.append(a); a.click(); a.remove();
}

const kostRij = k =>`<button class="rij" data-a="open" data-sheet="kost" data-id="${k.id}"><span class="rij-m"><b>${esc(k.omschrijving)}</b><small>${datumNL(k.datum)} · ${esc(k.categorie)} · ${k.betaalwijze}${k.bon_pad ? ' · 🧾 bon' : ''}</small></span><span class="rij-r"><b>${C.eur(k.bedrag)}</b><small>${Number(k.btw_tarief) ? 'btw ' + C.eur(k.btw_bedrag) : 'geen btw'}</small></span></button>`;

// --- Meer ---
const txRij = t => `<button class="rij ${t.status === 'geannuleerd' ? 'door' : ''}" data-a="open" data-sheet="tx" data-id="${t.id}"><span class="rij-m"><b>#${t.volgnr} ${TXNAAM[t.soort]}${t.tegenpartij ? ' · ' + esc(t.tegenpartij) : ''}</b><small>${datumNL(t.datum)}${t.betaalwijze ? ' · ' + t.betaalwijze : ''}${t.status === 'geannuleerd' ? ' · geannuleerd' : ''}</small></span><span class="rij-r"><b class="${Number(t.bedrag) < 0 ? 'min' : ''}">${C.eur(t.bedrag)}</b></span></button>`;
const terug = titel => `<button class="terug" data-a="tab" data-tab="meer">‹ Meer</button><h1>${titel}</h1>`;
const stat = (label, waarde, kl = '') => `<div class="stat ${kl}"><span>${label}</span><b>${waarde}</b></div>`;

function vMeer() {
  if (S.sub === 'beurzen') return vBeurzen();
  if (S.sub?.startsWith('beurs:')) return vBeurs(S.sub.slice(6));
  if (S.sub === 'transacties') return vTransacties();
  if (S.sub === 'instellingen') return vInstellingen();
  if (S.sub === 'btw') return vBtw();
  if (S.sub === 'jaar') return vJaar();
  if (S.sub === 'kilometers') return vKilometers();
  if (S.sub === 'inzicht') return vInzicht();
  if (S.sub?.startsWith('telling')) return vTelling();
  if (S.sub === 'sets') return vSets();
  const s = handSaldo();
  const voorraad = [...S.items.values()].filter(i => i.status === 'voorraad');
  const ik = S.leden.find(l => l.email === S.user.email?.toLowerCase());
  return `<h1>Meer</h1>
    <div class="stats">
      ${stat('Kas', C.eur(s.kas))}${stat('bunq', C.eur(s.bunq))}
      ${stat('Voorraad', voorraad.length + ' items')}${stat('Inkoopwaarde', C.eur(voorraad.reduce((a, i) => a + Number(i.inkoopprijs), 0)))}
    </div>
    <p class="hint">${s.datum ? `Kas en bunq zelf ingevuld op ${datumNL(s.datum)}. Inkoop, verkoop en kosten veranderen dit niet.` : 'Vul kas en bunq zelf in. Inkoop, verkoop en kosten veranderen dit niet.'}</p>
    ${S.kasEdit ? `<div class="kaart">
      <div class="rij2">${veld('Kas', 'kasEdit.kas', { dec: 1, ph: '0,00' })}${veld('bunq', 'kasEdit.bunq', { dec: 1, ph: '0,00' })}</div>
      <p class="hint">Winst en btw veranderen niet.</p>
      <button class="knop" data-a="boek-saldo">Opslaan</button>
    </div>` : `<button class="knop tweede" data-a="saldo-edit">Kas en bunq invullen</button>`}
    <div class="menu">
      <button data-a="tab" data-tab="meer" data-sub="beurzen">Beurzen en beursoverzicht${agendaMeldingen().length ? ' (let op)' : ''}<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="transacties">Transacties<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="btw">Btw-kwartaal<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="jaar">Jaaroverzicht<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="kilometers">Kilometers<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="inzicht">Inzicht: wat verkoopt goed<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="telling">Voorraadtelling${openTelling() ? ' (loopt)' : ''}<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="sets">Alle sets<i>›</i></button>
      <button data-a="tab" data-tab="meer" data-sub="instellingen">Instellingen<i>›</i></button>
      <button data-a="uitloggen">Uitloggen${ik ? ' (' + esc(ik.naam) + ')' : ''}<i>›</i></button>
    </div>
    <div class="kaart">
      <button class="knop tweede" data-a="exporteer">Alles exporteren</button>
      <p class="hint">Backup van alle gegevens als zip met CSV-bestanden (opent in Excel). ${ls.get('pd_export') ? 'Laatste export: ' + datumNL(ls.get('pd_export')) + '.' : 'Nog niet geëxporteerd op dit apparaat.'} Bonfoto's zitten er niet in, die staan in Supabase.</p>
    </div>
    <p class="hint">Versie ${VERSIE}</p>`;
}

// Backup: haalt alles vers op uit Supabase (niet uit het geheugen van de app).
async function exporteer() {
  const tabellen = [['items', 'volgnr'], ['transacties', 'volgnr'], ['kosten', 'volgnr'], ['ritten', 'volgnr'], ['beurzen', 'datum'], ['instellingen', 'sleutel'], ['leden', 'email'], ['tellingen', 'volgnr'], ['documenten', 'volgnr']];
  const bestanden = await Promise.all(tabellen.map(async ([t, o]) => ({ naam: t + '.csv', tekst: C.csv(await alles(t, o).catch(e => { if (t === 'tellingen' || t === 'documenten') return []; throw e; })) })));
  const dag = vandaag();
  const naam = `pulldistrict-backup-${dag}.zip`;
  const blob = new Blob([C.zip(bestanden)], { type: 'application/zip' });
  const file = new File([blob], naam, { type: 'application/zip' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: naam }); }
    catch (e) { if (e.name === 'AbortError') return false; throw e; }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = naam;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  ls.set('pd_export', dag);
  return true;
}

const agendaMeldingen = () => [...S.agenda.verplaatst, ...S.agenda.weg.map(id => ({ id }))]
  .map(m => ({ ...m, b: S.beurzen.get(m.id) })).filter(m => m.b && m.b.datum !== m.datum && !verborgenBeurzen().includes(m.id));

function vBeurzen() {
  const f = S.bf;
  if (!f.datum) f.datum = vandaag();
  const act = actieveBeurs(), nu = vandaag();
  const lijst = zichtbareBeurzen().sort((a, b) => (a.datum < b.datum ? -1 : 1));
  const komend = lijst.filter(b => b.datum >= nu), geweest = lijst.filter(b => b.datum < nu).reverse();
  const rij = b => `<button class="rij" data-a="tab" data-tab="meer" data-sub="beurs:${b.id}"><span class="rij-m"><b>${esc(b.naam)}</b><small>${datumNL(b.datum)}${b.plaats ? ' · ' + esc(b.plaats) : ''}</small></span><span class="rij-r">${act?.id === b.id ? '<b class="koper">actief</b>' : ''}</span></button>`;
  return `${terug('Beurzen')}
    <p class="hint">Beurzen van pulldistrict.nl komen er vanzelf in. Op de dag zelf staat de beurs automatisch actief.</p>
    ${agendaMeldingen().map(({ b, datum }) => `<div class="kaart">
      <p class="waarschuwing">${esc(b.naam)} (${datumNL(b.datum)}) ${datum ? `staat op de site nu op ${datumNL(datum)}` : 'staat niet meer op de site'}</p>
      ${datum ? `<button class="knop" data-a="beurs-datum" data-id="${b.id}">Nieuwe datum overnemen</button>` : `<button class="knop tweede" data-a="beurs-verberg" data-id="${b.id}">Verbergen in de app</button>`}
    </div>`).join('')}
    ${lijst.length ? '' : '<p class="leeg">Nog geen beurzen.</p>'}
    ${komend.length ? `<h3>Komend (${komend.length})</h3>${komend.map(rij).join('')}` : ''}
    ${geweest.length ? `<h3>Geweest (${geweest.length})</h3>${geweest.map(rij).join('')}` : ''}
    <h3>Nieuwe beursdag</h3>
    <div class="kaart">
      ${veld('Naam', 'bf.naam', { ph: 'bijv. CardView XL' })}
      <div class="rij2">${veld('Datum', 'bf.datum', { type: 'date' })}${veld('Plaats', 'bf.plaats')}</div>
      ${veld('Wisselgeld bij start (kas)', 'bf.begin_kas', { dec: 1, ph: '0,00' })}
      <button class="knop" data-a="boek-beurs">Beursdag toevoegen</button>
    </div>`;
}

function vBeurs(id) {
  const b = S.beurzen.get(id);
  if (!b) return `${terug('Beurs')}<p class="leeg">Niet gevonden.</p>`;
  const o = C.beursOverzicht(b, [...S.tx.values()], [...S.items.values()], [...S.kosten.values()], korVanaf());
  const act = actieveBeurs()?.id === id;
  const tx = [...S.tx.values()].filter(t => t.beurs_id === id).sort((a, z) => z.volgnr - a.volgnr);
  const kosten = [...S.kosten.values()].filter(k => k.beurs_id === id && k.status === 'actief');
  const ritten = [...S.ritten.values()].filter(r => r.beurs_id === id && r.status === 'actief');
  if (S.beursEdit?.id !== id) S.beursEdit = { id, eind_kas: b.eind_kas == null ? '' : C.inv(b.eind_kas) };
  return `<button class="terug" data-a="tab" data-tab="meer" data-sub="beurzen">‹ Beurzen</button>
    <h1>${esc(b.naam)}</h1>
    <p class="som">${datumNL(b.datum)}${b.plaats ? ' · ' + esc(b.plaats) : ''}</p>
    <button class="knop ${act ? 'tweede' : ''}" data-a="beurs-actief" data-id="${id}">${act ? 'Actief. Tik om te stoppen' : 'Maak actief voor vandaag'}</button>
    <h3>Resultaat</h3>
    <div class="stats">
      ${stat('Verkopen', o.verkopen)}${stat('Trades', o.trades)}${stat('Inkopen', o.inkopen)}${stat('Stuks eruit', o.stuksUit)}
      ${stat('Omzet excl. btw', C.eur(o.omzet))}${stat('Kostprijs', C.eur(o.kostprijs))}
      ${stat('Btw af te dragen', C.eur(o.btw))}${stat('Marge', C.eur(o.winst))}
      ${stat('Kosten beurs', C.eur(o.kostenNetto))}${stat('Resultaat dag', C.eur(o.resultaat), 'accent')}
    </div>
    <h3>Kasboek</h3>
    <div class="stats">
      ${stat('Begin kas', C.eur(o.beginKas))}${stat('Kas erbij', C.eur(o.kasIn))}
      ${stat('Kas eraf', C.eur(o.kasUit))}${stat('Kas verwacht', C.eur(o.eindKasVerwacht), 'accent')}
      ${stat('bunq ontvangen', C.eur(o.bunqIn))}${stat('bunq betaald', C.eur(o.bunqUit))}
    </div>
    <div class="kaart">
      <div class="rij2 onder">${veld('Kas geteld na afloop', 'beursEdit.eind_kas', { dec: 1 })}<button class="knop tweede" data-a="beurs-kas" data-id="${id}">Opslaan</button></div>
      ${o.kasVerschil == null ? '' : `<p class="${o.kasVerschil === 0 ? 'hint' : 'waarschuwing'}">${o.kasVerschil === 0 ? 'Kas klopt.' : `Kasverschil ${C.eur(o.kasVerschil)}`}</p>`}
    </div>
    <h3>Transacties (${tx.length})</h3>
    ${tx.map(txRij).join('') || '<p class="leeg">Nog geen transacties op deze beurs.</p>'}
    ${kosten.length ? `<h3>Kosten</h3>${kosten.map(kostRij).join('')}` : ''}
    ${ritten.length ? `<h3>Ritten</h3>${ritten.map(ritRij).join('')}` : ''}`;
}

// Alleen wie met zijn eigen auto rijdt registreert km. Benzine zit in het km-tarief.
const ritRij = r => `<button class="rij" data-a="open" data-sheet="rit" data-id="${r.id}"><span class="rij-m"><b>${esc(r.van)} → ${esc(r.naar)}</b><small>${datumNL(r.datum)} · ${esc(lidNaam(r.wie))}${r.doel ? ' · ' + esc(r.doel) : ''}</small></span><span class="rij-r"><b>${C.km(r.km)}</b><small>${C.eur(C.rond(r.km * kmTarief(String(r.datum).slice(0, 4))))}</small></span></button>`;

// --- Alle sets ---
function vSetLijst() {
  const w = C.norm(S.setFilter);
  const telling = {};
  for (const i of S.items.values()) if (i.status === 'voorraad' && i.set_naam) telling[i.set_naam] = (telling[i.set_naam] || 0) + 1;
  const lijst = alleSets().filter(st => (!S.setTaal || (st.taal || 'EN') === S.setTaal) && (!w || [st.naam, st.code, st.serie, st.id].some(x => C.norm(x).includes(w))));
  let serie = null;
  return lijst.map(st => {
    const kop = st.serie !== serie ? `<h3 class="sectie">${esc(st.serie || '')}</h3>` : '';
    serie = st.serie;
    return `${kop}<button class="rij" data-a="set-open" data-id="${esc(st.id)}"><span class="rij-m"><b>${esc(st.naam)}</b><small>${[st.code, st.aantal && st.aantal + ' kaarten', datumNL(st.datum !== '9999' ? st.datum : '')].filter(Boolean).map(esc).join(' · ')}</small></span><span class="rij-r">${telling[st.naam] ? `<small>${telling[st.naam]} op voorraad</small>` : ''}</span></button>`;
  }).join('') || '<p class="leeg">Geen set gevonden.</p>';
}
function vSets() {
  return `${terug('Alle sets')}
    <div class="zoekbalk"><input type="search" data-m="setFilter" data-her="setlijst" value="${esc(S.setFilter)}" placeholder="Zoek op setnaam, code of serie" autocomplete="off"></div>
    ${seg('setTaal', [['', 'Alle'], ['EN', 'EN'], ['JP', 'JP'], ['TW', 'TW'], ['CN', 'CN']])}
    <p class="hint">Tik op een set om de kaarten te zien en ze bij de inkoop te zetten. De gekozen set blijft staan voor de volgende kaart.</p>
    ${S.setTaal && S.setTaal !== 'EN' ? '<p class="hint">Japans en Chinees: zoek in de set op nummer of Engelse Pokémon-naam. Niet elke set heeft kaarten of plaatjes in de bron; dan voeg je de kaart handmatig toe.</p>' : ''}
    <div id="setlijst">${vSetLijst()}</div>`;
}

function vKilometers() {
  const f = S.rf, b = actieveBeurs();
  if (!f.datum) f.datum = kop().datum;
  if (!f.wie) f.wie = ikEmail();
  if (!f.naar && b?.plaats) f.naar = b.plaats;
  const jaar = vandaag().slice(0, 4), tarief = kmTarief(jaar);
  const lijst = [...S.ritten.values()].filter(r => r.status === 'actief').sort((a, z) => (z.datum > a.datum ? 1 : z.datum < a.datum ? -1 : z.volgnr - a.volgnr));
  const tot = C.kmTotalen(lijst, jaar);
  const wie = [...new Set([...S.leden.map(l => l.email), ...Object.keys(tot)])];
  return `${terug('Kilometers')}
    <div class="stats">${wie.map(e => stat(esc(lidNaam(e)) + ' ' + jaar, `${C.km(tot[e] || 0)} · ${C.eur(C.rond((tot[e] || 0) * tarief))}`)).join('')}</div>
    <p class="hint">${tarief ? `Tarief ${jaar}: ${C.eur(tarief)} per km. Alleen wie met zijn eigen auto rijdt. Benzine niet als kosten invoeren, die zit in dit tarief.` : `Nog geen km-tarief voor ${jaar}. Stel het in bij Instellingen.`}</p>
    <div class="kaart">
      <div class="rij2">${veld('Datum', 'rf.datum', { type: 'date' })}${kies('Wie reed', 'rf.wie', S.leden.map(l => [l.email, l.naam]))}</div>
      <div class="rij2">${veld('Van', 'rf.van')}${veld('Naar', 'rf.naar', { ph: 'plaats of adres' })}</div>
      <div class="rij2">${veld('Km enkele reis', 'rf.km', { dec: 1 })}${veld('Doel', 'rf.doel', { ph: b ? b.naam : 'bijv. beurs, inkoop' })}</div>
      <label class="vink"><input type="checkbox" data-m="rf.retour" ${f.retour ? 'checked' : ''}> Heen en terug (km x2)</label>
      ${b ? `<label class="vink"><input type="checkbox" data-m="rf.beurs" ${f.beurs ? 'checked' : ''}> Hoort bij ${esc(b.naam)}</label>` : ''}
      <p class="hint" data-calc="ritBedrag"></p>
      <button class="knop" data-a="boek-rit">Rit opslaan</button>
    </div>
    ${lijst.slice(0, 200).map(ritRij).join('') || '<p class="leeg">Nog geen ritten.</p>'}`;
}

// --- Voorraadtelling (fase 3b) ---
const openTelling = () => [...S.tellingen.values()].find(t => t.status === 'open') || null;
const geenLocatie = '(geen locatie)';
const telRij = (r, open) => `<button class="rij ${r.gevonden ? 'ok' : open ? '' : 'mist'}" ${open ? `data-a="tvink" data-id="${r.item.id}"` : ''}>${open ? `<span class="vak">${r.gevonden ? '✓' : ''}</span>` : ''}${plaatje(r.item)}<span class="rij-m"><b>${esc(r.item.naam)}</b><small>${esc(itemSub(r.item))} · #${r.item.volgnr}</small></span><span class="rij-r"><b>${C.eur(r.item.inkoopprijs)}</b><small>${open ? '' : r.gevonden ? 'aanwezig' : 'ontbrak'}</small></span></button>`;

function vTelling() {
  if (S.sub.startsWith('telling:')) return vTellingKlaar(S.tellingen.get(S.sub.slice(8)));
  const t = openTelling();
  const eerder = [...S.tellingen.values()].filter(x => x.status === 'afgerond').sort((a, z) => z.volgnr - a.volgnr);
  const lijstEerder = eerder.length ? `<h3>Eerdere tellingen</h3>${eerder.map(x => `<button class="rij" data-a="tab" data-tab="meer" data-sub="telling:${x.id}"><span class="rij-m"><b>Telling ${datumNL(x.datum)}</b><small>${esc(lidNaam(x.afgerond_door))} · ${(x.resultaat || []).length} stuks</small></span><span class="rij-r"><b>${(x.resultaat || []).filter(r => !r.gevonden).length} weg</b></span></button>`).join('')}` : '';
  if (!t) {
    const n = [...S.items.values()].filter(i => i.status === 'voorraad').length;
    return `${terug('Voorraadtelling')}
      <p class="hint">Loop de voorraad per locatie af en vink aan wat er echt ligt. Wat ontbreekt boek je aan het eind in één keer af, met reden. De telling blijft bewaard als bewijs voor de voorraad op 31-12.</p>
      <p class="hint">Doe de telling als alle kaarten en inkopen in de app staan. Tom en Tim kunnen tegelijk tellen, op twee telefoons.</p>
      <button class="knop" data-a="telling-start">Telling starten (${n} stuks)</button>
      ${lijstEerder}`;
  }
  const o = C.tellingStand(t, [...S.items.values()]);
  const woorden = (S.tZoek || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const groepen = new Map();
  for (const r of o.regels) {
    const i = r.item;
    if (S.tMist && r.gevonden) continue;
    if (woorden.length && !woorden.every(w => `${i.naam} ${i.set_naam || ''} ${i.nummer || ''} ${i.locatie || ''} #${i.volgnr}`.toLowerCase().includes(w))) continue;
    const k = (i.locatie || '').trim() || geenLocatie;
    if (!groepen.has(k)) groepen.set(k, []);
    groepen.get(k).push(r);
  }
  const telPer = new Map();
  for (const r of o.regels) { const k = (r.item.locatie || '').trim() || geenLocatie; const c = telPer.get(k) || [0, 0]; c[1]++; if (r.gevonden) c[0]++; telPer.set(k, c); }
  const sleutels = [...groepen.keys()].sort((a, z) => (a === geenLocatie) - (z === geenLocatie) || a.localeCompare(z, 'nl'));
  return `${terug('Voorraadtelling')}
    <p class="som">Gestart ${datumNL(t.datum)} door ${esc(lidNaam(t.gestart_door))}</p>
    <div class="stats">${stat('Geteld', `${o.gevonden} / ${o.stuks}`, o.ontbreekt ? '' : 'accent')}${stat('Nog niet gevonden', `${o.ontbreekt} · ${C.eur(o.waardeOntbreekt)}`)}</div>
    ${o.weg ? `<p class="hint">${o.weg} stuks zijn tijdens de telling verkocht of afgeboekt en tellen niet mee.</p>` : ''}
    <div class="zoekbalk"><input type="search" data-m="tZoek" data-her="telling" value="${esc(S.tZoek || '')}" placeholder="Zoek op naam, set, nummer of locatie" autocomplete="off"></div>
    <div class="chips"><button data-a="zet" data-pad="tMist" data-v="${S.tMist ? '' : '1'}" class="chip ${S.tMist ? 'aan' : ''}">Alleen niet gevonden</button></div>
    <div id="telling">${sleutels.map(k => {
      const [g, n] = telPer.get(k);
      return `<div class="tel-kop"><h3 class="${g === n ? 'klaar' : ''}">${esc(k)} · ${g}/${n}</h3>${g < n ? `<button class="knop klein tweede" data-a="tvink-loc" data-loc="${esc(k)}">Alles aanwezig</button>` : ''}</div>${groepen.get(k).map(r => telRij(r, true)).join('')}`;
    }).join('') || '<p class="leeg">Niets gevonden.</p>'}</div>
    <button class="knop gevaar" data-a="telling-stop">Telling stoppen zonder afboeken</button>
    <div class="tel-balk"><span><b>${o.gevonden}/${o.stuks}</b> geteld</span><button class="knop klein" data-a="open" data-sheet="tafrond">Afronden</button></div>
    ${lijstEerder}`;
}

function vTellingKlaar(t) {
  if (!t) return `${terug('Voorraadtelling')}<p class="leeg">Telling niet gevonden.</p>`;
  const rs = t.resultaat || [], mist = rs.filter(r => !r.gevonden), som = l => C.rond(l.reduce((a, r) => a + (Number(r.inkoopprijs) || 0), 0));
  const tx = S.tx.get(t.afboek_tx);
  const alsRij = r => telRij({ item: { ...(S.items.get(r.id) || {}), ...r }, gevonden: r.gevonden }, false);
  return `<button class="terug" data-a="tab" data-tab="meer" data-sub="telling">‹ Voorraadtelling</button><h1>Telling ${datumNL(t.datum)}</h1>
    <p class="som">Afgerond ${datumNL(t.afgerond_op)} door ${esc(lidNaam(t.afgerond_door))}</p>
    <div class="stats">${stat('Aanwezig', `${rs.length - mist.length} · ${C.eur(som(rs.filter(r => r.gevonden)))}`)}${stat('Ontbrak', `${mist.length} · ${C.eur(som(mist))}`)}</div>
    ${mist.length ? `<p class="hint">Afgeboekt met reden: ${esc(t.reden || '')}${tx ? ` (transactie #${tx.volgnr})` : ''}</p>` : ''}
    <button class="knop tweede" data-a="telling-csv" data-id="${t.id}">Download als CSV</button>
    ${mist.length ? `<h3>Ontbrak</h3>${mist.map(alsRij).join('')}` : ''}
    <h3>Aanwezig</h3>${rs.filter(r => r.gevonden).map(alsRij).join('') || '<p class="leeg">Geen.</p>'}`;
}

function vBtw() {
  if (!S.btwJaar) {
    // standaard het vorige kwartaal: dat is het kwartaal waarvoor je aangifte doet
    const k = C.kwartaalVan(vandaag());
    S.btwJaar = String(k.q === 1 ? k.jaar - 1 : k.jaar); S.btwQ = String(k.q === 1 ? 4 : k.q - 1);
  }
  const jaren = new Set([String(C.kwartaalVan(vandaag()).jaar), S.btwJaar]);
  for (const t of S.tx.values()) if (t.datum) jaren.add(String(t.datum).slice(0, 4));
  const jaar = Number(S.btwJaar), q = Number(S.btwQ);
  const o = C.kwartaalBtw(jaar, q, [...S.tx.values()], [...S.items.values()], [...S.kosten.values()], korVanaf());
  const kor = korVanaf();
  return `${terug('Btw-kwartaal')}
    ${seg('btwJaar', [...jaren].sort().map(j => [j, j]))}
    ${seg('btwQ', [['1', 'Q1'], ['2', 'Q2'], ['3', 'Q3'], ['4', 'Q4']])}
    <p class="som">Aangifte uiterlijk ${datumNL(o.deadline)}</p>
    ${kor ? `<p class="waarschuwing">KOR actief vanaf ${datumNL(kor)}. Vanaf die datum telt niets meer mee.</p>` : ''}
    <h3>Rubriek 1a, leveringen 21%</h3>
    <div class="stats">
      ${stat('Omzet (grondslag)', C.eur(o.grondslag1a))}${stat('Btw', C.eur(o.btw1a))}
    </div>
    <h3>Rubriek 5b, voorbelasting</h3>
    <div class="stats">
      ${stat('Btw op kosten', C.eur(o.kostenBtw))}${stat('Btw op inkoop', C.eur(o.inkoopBtw))}
      ${stat('Totaal 5b', C.eur(o.voorbelasting))}
    </div>
    <h3>Saldo</h3>
    <div class="stats">
      ${stat(o.saldo >= 0 ? 'Te betalen' : 'Terug te krijgen', C.eur(Math.abs(o.saldo)), 'accent')}
    </div>
    <h3>Uitsplitsing</h3>
    <div class="kaart">
      <p class="hint">Marge-items: ${o.margeStuks} stuks, verkocht voor ${C.eur(o.margeVerkoop)}, ingekocht voor ${C.eur(o.margeInkoop)}. Alleen de marge per stuk telt, zonder btw.</p>
      ${o.verliesStuks ? `<p class="hint">${o.verliesStuks} stuks met verlies (${C.eur(o.verlies)}). Verlies mag je niet verrekenen, die tellen als 0.</p>` : ''}
      <p class="hint">Items met btw-factuur: ${o.btwStuks} stuks verkocht voor ${C.eur(o.btwVerkoop)}. Hier telt de hele verkoop, zonder btw.</p>
      <p class="hint">Voorbelasting: ${o.kostenAantal} kostenposten met btw, ${o.inkoopBtwStuks} items ingekocht met btw-factuur.</p>
      <p class="hint">Trades tellen als verkoop. Afboekingen en geannuleerde boekingen tellen niet mee. In de aangifte vul je hele euro's in.</p>
    </div>`;
}

function vJaar() {
  if (!S.jaarKeuze) S.jaarKeuze = vandaag().slice(0, 4);
  const jaren = new Set([vandaag().slice(0, 4), S.jaarKeuze]);
  for (const t of S.tx.values()) if (t.datum) jaren.add(String(t.datum).slice(0, 4));
  const namen = S.leden.map(l => l.naam).filter(Boolean);
  // km per ledennaam uit de tabel ritten (fase 2c)
  const km = {}, tarief = kmTarief(S.jaarKeuze);
  for (const [email, n] of Object.entries(C.kmTotalen(S.ritten.values(), S.jaarKeuze))) km[lidNaam(email)] = n;
  const o = C.jaarOverzicht(S.jaarKeuze, [...S.tx.values()], [...S.items.values()], [...S.kosten.values()], korVanaf(), namen, km, tarief);
  const kmKlaar = tarief > 0;
  return `${terug('Jaaroverzicht')}
    ${seg('jaarKeuze', [...jaren].sort().map(j => [j, j]))}
    <h3>Verkopen</h3>
    <div class="stats">
      ${stat('Stuks verkocht', o.stuksUit)}${stat('Omzet excl. btw', C.eur(o.omzet))}
      ${stat('Kostprijs', C.eur(o.kostprijs))}${stat('Marge', C.eur(o.marge))}
    </div>
    <h3>Kosten</h3>
    <div class="kaart">
      ${o.kostenPerCat.map(c => `<p class="hint">${esc(c.cat)}: <b>${C.eur(c.bedrag)}</b></p>`).join('') || '<p class="hint">Geen kosten dit jaar.</p>'}
      ${o.afboekStuks ? `<p class="hint">Afboekingen (${o.afboekStuks} stuks, kapot of kwijt): <b>${C.eur(o.afboekingen)}</b></p>` : ''}
    </div>
    <div class="stats">
      ${stat('Kosten totaal', C.eur(o.kosten))}${stat('Afboekingen', C.eur(o.afboekingen))}
    </div>
    <h3>Resultaat</h3>
    <div class="stats">
      ${stat('Resultaat VOF', C.eur(o.resultaat), 'accent')}${stat('Km-aftrek', kmKlaar ? C.eur(o.kmAftrek) : 'volgt')}
    </div>
    <h3>Per vennoot (50/50)</h3>
    <div class="stats">
      ${o.vennoten.map(v => stat(esc(v.naam), C.eur(v.winst), 'accent')).join('')}
    </div>
    <div class="kaart">
      ${o.vennoten.map(v => `<p class="hint">${esc(v.naam)}: helft ${C.eur(v.deel)}${kmKlaar ? `, min ${v.km} km x ${C.eur(tarief)} = ${C.eur(v.kmAftrek)}` : ''}</p>`).join('')}
      <p class="hint">${kmKlaar ? 'Kilometers gaan van het deel af van wie gereden heeft.' : 'Kilometers komen erbij zodra de kilometerregistratie klaar is. Die gaan dan af van het deel van wie gereden heeft.'}</p>
    </div>
    <h3>Voorraad op 31-12-${esc(S.jaarKeuze)}</h3>
    <div class="stats">
      ${stat('Stuks', o.voorraadStuks)}${stat('Inkoopwaarde', C.eur(o.voorraad), 'accent')}
    </div>
    <p class="hint">Alles wat voor of op 31-12 binnenkwam en toen nog niet verkocht, geruild of afgeboekt was. Bij items met btw-factuur zonder de teruggevraagde btw.</p>
    <p class="hint">Bedragen zijn zonder btw die je terugvraagt of afdraagt. Benzine zit in de km-aftrek. Geannuleerde boekingen tellen niet mee.</p>`;
}

// Fase 3d: wat verkoopt goed. Alleen eigen inkoop- en verkoopprijzen, geen prijzen van TCGdex.
const pct = x => (x.pct == null ? '' : ` · ${x.pct}%`);
const lig = d => (d == null ? '?' : d === 1 ? '1 dag' : d + ' dagen');
const inzRij = (titel, x, extra = '') => `<div class="rij"><span class="rij-m"><b>${titel}</b><small>${x.stuks} st · omzet ${C.eur(x.omzet)} · ligt ${lig(x.ligtijd)}${x.verlies ? ` · ${x.verlies} met verlies` : ''}${extra}</small></span><span class="rij-r"><b class="${x.marge < 0 ? 'min' : ''}">${C.eur(x.marge)}</b><small>${C.eur(x.perStuk)}/st${pct(x)}</small></span></div>`;

function vInzicht() {
  if (!S.inzPer) S.inzPer = vandaag().slice(0, 4);
  if (!S.inzSets) S.inzSets = 'top';
  if (!S.inzGrens) S.inzGrens = '90';
  const jaren = new Set([vandaag().slice(0, 4)]);
  for (const t of S.tx.values()) if (t.datum) jaren.add(String(t.datum).slice(0, 4));
  const txs = [...S.tx.values()], items = [...S.items.values()], kosten = [...S.kosten.values()], beurzen = zichtbareBeurzen();
  const o = C.inzicht(S.inzPer, txs, items, beurzen, korVanaf(), vandaag(), Number(S.inzGrens));
  const soortNaam = k => SOORTEN.find(s => s[0] === k)?.[1] || k;
  // beurzen: marge min de kosten van die dag (tafel, parkeren), gesorteerd op wat er overblijft
  const bl = o.perBeurs.map(x => {
    if (!x.beurs) return { ...x, naam: 'Buiten beurzen', sub: 'online, thuis, zonder beurs', kosten: 0, rest: x.marge };
    const k = C.beursOverzicht(x.beurs, txs, items, kosten, korVanaf()).kostenNetto;
    return { ...x, naam: x.beurs.naam, sub: datumNL(x.beurs.datum), kosten: k, rest: C.rond(x.marge - k) };
  }).sort((a, b) => b.rest - a.rest);
  const sets = S.inzSets === 'top' ? o.perSet.slice(0, 10) : o.perSet;
  const dochters = o.dochters.map(d => ({ ...d, i: S.items.get(d.id) })).filter(d => d.i);
  const vastIn = dochters.reduce((a, d) => a + (Number(d.i.inkoopprijs) || 0), 0);
  return `${terug('Inzicht')}
    ${seg('inzPer', [...[...jaren].sort().map(j => [j, j]), ['alles', 'Alles']])}
    <h3>Verkocht${S.inzPer === 'alles' ? '' : ' in ' + esc(S.inzPer)}</h3>
    <div class="stats">
      ${stat('Stuks', o.totaal.stuks)}${stat('Marge', C.eur(o.totaal.marge), 'accent')}
      ${stat('Marge op inkoop', o.totaal.pct == null ? '?' : o.totaal.pct + '%')}${stat('Ligtijd (mediaan)', lig(o.ligtijdMediaan))}
    </div>
    <p class="hint">Marge is verkoop min btw min inkoop, per stuk. Trades tellen als verkoop. Ligtijd is van inkoop tot verkoop.</p>
    <h3>Per soort</h3>
    ${o.perSoort.map(x => inzRij(esc(soortNaam(x.sleutel)), x)).join('') || '<p class="leeg">Nog niets verkocht.</p>'}
    <h3>Per set (${o.perSet.length})</h3>
    ${o.perSet.length > 10 ? seg('inzSets', [['top', 'Top 10'], ['alles', 'Alle sets']]) : ''}
    ${sets.map(x => inzRij(esc(x.sleutel), x)).join('') || '<p class="leeg">Nog niets verkocht.</p>'}
    ${S.inzSets === 'top' && o.perSet.length > 10 ? `<p class="hint">Slechtste set: ${esc(o.perSet.at(-1).sleutel)} (${C.eur(o.perSet.at(-1).marge)}).</p>` : ''}
    <h3>Per beurs</h3>
    ${bl.map(x => `<div class="rij"><span class="rij-m"><b>${esc(x.naam)}</b><small>${esc(x.sub)} · ${x.stuks} st · marge ${C.eur(x.marge)}${x.kosten ? ' · kosten ' + C.eur(x.kosten) : ''}</small></span><span class="rij-r"><b class="${x.rest < 0 ? 'min' : ''}">${C.eur(x.rest)}</b><small>${x.stuks ? C.eur(x.perStuk) + '/st' : 'niets verkocht'}</small></span></div>`).join('') || '<p class="leeg">Nog geen beurzen.</p>'}
    <p class="hint">Bovenaan de beurs die na tafel en andere beurskosten het meeste overhoudt. Kilometers tellen hier niet mee.</p>
    <h3>Voorraad, hoe lang binnen</h3>
    <div class="stats">${o.voorraad.map(v => stat(v.band + ' dagen', `${v.stuks} st · ${C.eur(v.inkoop)}`, v.band === '180+' && v.stuks ? 'accent' : '')).join('')}</div>
    <h3>Winkeldochters (${dochters.length})</h3>
    ${seg('inzGrens', [['60', '> 60 d'], ['90', '> 90 d'], ['180', '> 180 d']])}
    ${dochters.length ? `<p class="som">${dochters.length} items · inkoop ${C.eur(vastIn)} staat stil</p>` : ''}
    ${dochters.slice(0, 100).map(d => `<button class="rij" data-a="open" data-sheet="item" data-id="${d.id}">${plaatje(d.i)}<span class="rij-m"><b>${esc(d.i.naam)}</b><small>${esc(itemSub(d.i)) || esc(soortNaam(d.i.soort))} · sinds ${datumNL(d.sinds)}</small></span><span class="rij-r"><b>${d.dagen} d</b><small>in ${C.eur(d.i.inkoopprijs)}</small></span></button>`).join('') || `<p class="leeg">Niets ligt langer dan ${esc(S.inzGrens)} dagen.</p>`}
    ${dochters.length > 100 ? `<p class="hint">En nog ${dochters.length - 100} meer.</p>` : ''}`;
}

function vTransacties() {
  const lijst = [...S.tx.values()].sort((a, b) => b.volgnr - a.volgnr);
  const mist = verklaringOntbreekt();
  return `${terug('Transacties')}${mist.length ? `<p class="waarschuwing">${mist.length === 1 ? '1 inkoop' : mist.length + ' inkopen'} vanaf ${C.eur(grens())} zonder inkoopverklaring: ${mist.map(t => '#' + t.volgnr).join(', ')}</p>` : ''}${lijst.slice(0, 200).map(txRij).join('') || '<p class="leeg">Nog geen transacties.</p>'}`;
}

function vInstellingen() {
  const jaar = vandaag().slice(0, 4);
  const b = S.inst.bedrijf || {};
  if (!S.instEdit) S.instEdit = { kor: korVanaf() || '', kmJaar: jaar, kmTarief: kmTarief(jaar) ? C.inv(kmTarief(jaar)) : '', adres: b.adres || '', postcode_plaats: b.postcode_plaats || '', email: b.email || '' };
  return `${terug('Instellingen')}
    <div class="kaart">
      ${veld('KOR actief vanaf', 'instEdit.kor', { type: 'date' })}
      <p class="hint">Leeg laten zolang je btw-aangifte doet. Vanaf deze datum rekent de app geen btw meer.</p>
      <button class="knop" data-a="boek-kor">Opslaan</button>
    </div>
    <div class="kaart">
      <div class="rij2">${veld('Km-tarief jaar', 'instEdit.kmJaar', { attr: 'inputmode="numeric" maxlength="4"' })}${veld('Euro per km', 'instEdit.kmTarief', { dec: 1, ph: '0,25' })}</div>
      <p class="hint">${Object.entries(S.inst.km_tarief || {}).sort().map(([j, t]) => `${j}: ${C.eur(t)}`).join(' · ') || 'Nog geen tarieven.'}</p>
      <button class="knop" data-a="boek-kmtarief">Tarief opslaan</button>
    </div>
    <div class="kaart">
      <p><b>${esc(b.naam || '')}</b></p>
      <p class="hint">KVK ${esc(b.kvk || '')} · btw-id ${esc(b.btw_id || '')}</p>
      <p class="hint">Inkoopverklaring verplicht vanaf ${C.eur(grens())} · margemethode: ${esc(S.inst.marge_methode || '')}</p>
    </div>
    <div class="kaart">
      <p><b>Op documenten</b></p>
      ${veld('Adres', 'instEdit.adres', { ph: 'straat en huisnummer' })}
      ${veld('Postcode en plaats', 'instEdit.postcode_plaats')}
      ${veld('E-mail', 'instEdit.email', { type: 'email', ph: 'info@pulldistrict.nl' })}
      <p class="hint">Komt bovenaan de inkoopverklaring en de verkoopbon. Een inkoopverklaring moet naam en adres van het bedrijf bevatten.</p>
      <button class="knop" data-a="boek-bedrijf">Opslaan</button>
    </div>`;
}

const VIEWS = { voorraad: vVoorraad, inkoop: vInkoop, trade: vTrade, kosten: vKosten, meer: vMeer };

// ---------- sheets ----------
function shItem(sh) {
  const i = S.items.get(sh.id);
  if (!i) return '<p class="leeg">Item niet gevonden.</p>';
  const inTx = S.tx.get(i.in_tx), uitTx = S.tx.get(i.uit_tx);
  const kopje = `
    ${i.afbeelding_url ? `<div class="groot-img">${plaatje(i, 1)}</div>` : ''}
    <h2>${esc(i.naam)}</h2>
    <p class="som">${esc(itemSub(i)) || SOORTEN.find(s => s[0] === i.soort)[1]} · #${i.volgnr}</p>
    <div class="stats">
      ${stat('Marktwaarde', C.eur(i.marktwaarde) || '?')}${stat('Inkoop', C.eur(i.inkoopprijs))}
      ${stat('Ingekocht', inTx ? datumNL(inTx.datum) + (inTx.soort === 'trade' ? ' (trade)' : '') : '?')}${stat('Btw', i.btw_regime === 'btw' ? 'btw-factuur' : 'marge')}
    </div>
    ${i.notitie ? `<p class="hint">${esc(i.notitie)}</p>` : ''}`;
  if (i.status !== 'voorraad') {
    const r = C.itemResultaat(i, inTx?.datum, uitTx?.datum, korVanaf());
    return `${kopje}
      <div class="stats">
        ${stat(STATUS[i.status], uitTx ? datumNL(uitTx.datum) : '')}${stat('Verkoopprijs', C.eur(i.verkoopprijs))}
        ${i.status === 'afgeboekt' ? '' : stat('Btw', C.eur(r.btw)) + stat('Marge na btw', C.eur(r.winst), 'accent')}
      </div>
      ${uitTx ? `<button class="knop tweede" data-a="open" data-sheet="tx" data-id="${uitTx.id}">Bekijk transactie #${uitTx.volgnr}</button>` : ''}`;
  }
  const inM = S.mandje.some(m => m.id === i.id);
  return `${kopje}
    <div class="kaart">
      ${veld('Verkoopprijs', 'sheet.prijs', { dec: 1, kl: 'groot' })}
      ${seg('betaalwijze', BETAAL)}
      <p class="hint" data-calc="itemMarge"></p>
      <button class="knop" data-a="verkoop1">Verkocht</button>
    </div>
    <div class="knoppen">
      <button class="knop tweede" data-a="mandje" data-id="${i.id}">${inM ? 'Uit mandje' : 'In mandje'}</button>
      <a class="knop tweede" href="${cmUrl(i.naam)}" target="_blank" rel="noopener">Cardmarket</a>
      <button class="knop tweede" data-a="open" data-sheet="bewerk" data-id="${i.id}">Bewerken</button>
      <button class="knop tweede" data-a="open" data-sheet="afboek" data-id="${i.id}">Afboeken</button>
    </div>`;
}

function shVerkoop(sh) {
  if (!S.mandje.length) return '<h2>Verkoop</h2><p class="leeg">Het mandje is leeg.</p>';
  return `<h2>Verkoop</h2>
    ${S.mandje.map(mandjeRegel).join('')}
    <div class="rij2 onder">${veld('Totaalprijs verdelen', 'sheet.totaal', { dec: 1, ph: 'bijv. 50' })}<button class="knop tweede" data-a="verdeel-mandje">Verdeel</button></div>
    <p class="totaal">Totaal <b data-calc="mandjeTotaal"></b></p>
    ${seg('betaalwijze', BETAAL)}
    <button class="knop" data-a="verkoop-mandje">Verkocht</button>`;
}

function shRegel(sh) {
  const p = 'sheet.r', r = sh.r, trade = sh.doel === 'trade';
  return `<h2>${sh.n == null ? 'Kaart toevoegen' : 'Kaart bewerken'}</h2>
    ${r.afbeelding_url ? `<div class="groot-img klein">${plaatje(r)}</div>` : ''}
    ${veld('Naam', p + '.naam')}
    <div class="rij2">${veld('Set', p + '.set_naam')}${veld('Nummer', p + '.nummer')}</div>
    <div class="rij2">${kies('Soort', p + '.soort', SOORTEN, 'data-her="sheet"')}${kies('Conditie', p + '.conditie', CONDITIES)}</div>
    <div class="rij2">${kies('Taal', p + '.taal', TALEN)}${veld('Variant', p + '.variant', { ph: 'holo, reverse' })}</div>
    ${r.soort === 'graded' ? veld('Grading', p + '.grading', { ph: 'bijv. PSA 10' }) : ''}
    <div class="rij2 onder">${veld('Marktwaarde (laagste NM uit NL)', p + '.marktwaarde', { dec: 1 })}<button class="knop tweede" data-a="cardmarket">Cardmarket</button></div>
    ${r.trend ? `<button class="hint link" data-a="trend">Trendprijs volgens API: ${C.eur(r.trend)}. Tik om over te nemen.</button>` : ''}
    <div class="rij2">${veld(trade ? 'Inruilwaarde per stuk' : 'Inkoopprijs per stuk', p + '.inkoopprijs', { dec: 1 })}${veld('Aantal', p + '.aantal', { attr: 'inputmode="numeric"' })}</div>
    ${trade ? '' : `<div class="veld"><span>Btw bij inkoop</span>${seg(p + '.btw_regime', [['marge', 'Geen btw (marge)'], ['btw', 'Btw-factuur']])}</div>`}
    <div class="rij2">${veld('Locatie', p + '.locatie', { ph: 'case, map' })}${veld('Notitie', p + '.notitie')}</div>
    <div class="knoppen"><button class="knop" data-a="regel-ok">Opslaan</button><button class="knop tweede" data-a="regel-ok" data-volgende="1">Opslaan en volgende</button></div>`;
}

function vZoekRes(sh) {
  if (sh.laden) return `<p class="leeg">${sh.scan ? `Kaarten zoeken voor ${esc(sh.scan.label)}` : 'Zoeken'}</p>`;
  if (sh.fout) return `<p class="leeg">${esc(sh.fout)}</p>`;
  if (!sh.res) return sh.set ? '' : '<p class="hint">Typ een naam, een nummer of allebei, eventueel met setcode of setnaam. Voorbeelden: charizard 125, charizard OBF 125, pikachu 58/102. Of kies hierboven een set.</p>';
  if (sh.set && !SETKAARTEN.get(sh.set)?.length) return '<p class="leeg">Van deze set heeft de kaartenbron nog geen kaarten. Tik op Handmatig toevoegen: set en taal staan dan al goed, je vult naam en nummer in.</p>';
  if (!sh.res.length) return `<p class="leeg">${sh.set ? 'Niet gevonden in deze set.' : 'Geen kaarten gevonden.'}</p>`;
  return `${sh.set ? `<p class="som">${sh.res.length} kaarten</p>` : ''}${sh.scan && sh.res.length > 1 ? '<p class="hint">Meerdere kaarten passen. Tik de goede aan.</p>' : ''}<div class="grid">${sh.res.map((c, n) => { const st = setInfo(C.setIdVan(c.id)); return `<button data-a="kies-kaart" data-n="${n}" class="${sh.scan && n === 0 && sh.res.length > 1 && c.score >= 0.6 ? 'beste' : ''}">${c.image ? `<img loading="lazy" src="${esc(c.image)}/low.webp" alt="">` : '<span class="noimg">?</span>'}<b>${esc(c.naam_en || c.name)}</b><small>${esc(st.code || st.naam)} #${esc(c.localId)}${st.aantal ? '/' + st.aantal : ''}${st.taal && st.taal !== 'EN' ? ' · ' + st.taal : ''}</small>${c.naam_en ? `<small>${esc(c.name)}</small>` : ''}${st.code ? `<small>${esc(st.naam)}</small>` : ''}</button>`; }).join('')}</div>`;
}
function setKiezer(sh) {
  if (sh.set) return `<div class="setkeuze"><button class="chip aan" data-a="zoek-set-weg">Set: ${esc(setLabel(setInfo(sh.set)))} ×</button></div>`;
  return `<label class="veld setkeuze"><span>Set (optioneel)</span><input list="setopties" data-m="sheet.setq" data-her="setkies" value="${esc(sh.setq || '')}" placeholder="naam of code, bijv. OBF" autocomplete="off"></label>
    <datalist id="setopties">${alleSets().map(st => `<option value="${esc(setLabel(st))}">${esc(st.serie || '')} · ${esc(String(st.datum || '').slice(0, 4))}</option>`).join('')}</datalist>`;
}
function shZoek(sh) {
  return `<h2>Kaart zoeken</h2>
    ${sh.scan ? `<p class="scan-gelezen">Gescand: ${esc(sh.scan.label)}${sh.scan.naamTekst ? ` · ${esc(sh.scan.naamTekst.slice(0, 40))}` : ''}</p><button class="knop tweede scanknop" data-a="scan" data-doel="${sh.doel}">Opnieuw scannen</button>` : `<button class="knop tweede scanknop" data-a="scan" data-doel="${sh.doel}">Scan kaart met camera</button>`}
    ${setKiezer(sh)}
    <form data-f="zoek" class="rij2 onder"><input type="search" data-m="sheet.q" ${sh.set ? 'data-her="zoeklive"' : ''} value="${esc(sh.q)}" placeholder="${sh.set ? 'nummer of naam' : 'naam en/of nummer'}" autocomplete="off" enterkeyhint="search"><button class="knop">Zoek</button></form>
    <div id="zoekres">${vZoekRes(sh)}</div>
    <button class="knop tweede" data-a="regel" data-doel="${sh.doel}">Niet gevonden? Handmatig toevoegen</button>`;
}

function shBewerk(sh) {
  const p = 'sheet.r';
  return `<h2>Bewerken</h2>
    ${veld('Naam', p + '.naam')}
    <div class="rij2">${veld('Set', p + '.set_naam')}${veld('Nummer', p + '.nummer')}</div>
    <div class="rij2">${kies('Soort', p + '.soort', SOORTEN)}${kies('Conditie', p + '.conditie', CONDITIES)}</div>
    <div class="rij2">${kies('Taal', p + '.taal', TALEN)}${veld('Variant', p + '.variant')}</div>
    ${veld('Grading', p + '.grading')}
    <div class="rij2">${veld('Marktwaarde', p + '.marktwaarde', { dec: 1 })}${veld('Inkoopprijs', p + '.inkoopprijs', { dec: 1 })}</div>
    <div class="veld"><span>Btw bij inkoop</span>${seg(p + '.btw_regime', [['marge', 'Geen btw (marge)'], ['btw', 'Btw-factuur']])}</div>
    <div class="rij2">${veld('Locatie', p + '.locatie')}${veld('Notitie', p + '.notitie')}</div>
    <p class="hint">Een gewijzigde inkoopprijs past de bon van de inkoop niet aan. Elke wijziging komt in het logboek.</p>
    <button class="knop" data-a="bewerk-ok">Opslaan</button>`;
}

function shAfboek(sh) {
  const i = S.items.get(sh.id);
  return `<h2>Afboeken</h2><p class="som">${esc(i?.naam || '')}</p>
    ${veld('Reden', 'sheet.reden', { ph: 'kwijt, beschadigd' })}
    <p class="hint">Het item gaat uit de voorraad zonder opbrengst. De inkoopprijs telt dan als verlies.</p>
    <button class="knop" data-a="afboek-ok">Afboeken</button>`;
}

function shTafrond(sh) {
  const t = openTelling();
  if (!t) return '<p class="leeg">Er loopt geen telling.</p>';
  const o = C.tellingStand(t, [...S.items.values()]), mist = o.regels.filter(r => !r.gevonden);
  return `<h2>Telling afronden</h2>
    <p class="som">${o.gevonden} van ${o.stuks} stuks gevonden</p>
    ${mist.length ? `<p class="waarschuwing">${mist.length} stuks niet gevonden, inkoopwaarde ${C.eur(o.waardeOntbreekt)}. Die worden afgeboekt en tellen als verlies.</p>
    ${mist.slice(0, 40).map(r => `<p class="hint">#${r.item.volgnr} ${esc(r.item.naam)}${r.item.locatie ? ' · ' + esc(r.item.locatie) : ''} · ${C.eur(r.item.inkoopprijs)}</p>`).join('')}
    ${mist.length > 40 ? `<p class="hint">en nog ${mist.length - 40}</p>` : ''}
    ${veld('Reden', 'sheet.reden', { ph: 'kwijt bij voorraadtelling' })}` : '<p class="hint">Alles is gevonden. Er wordt niets afgeboekt.</p>'}
    <label class="vink"><input type="checkbox" data-m="sheet.zeker" ${sh.zeker ? 'checked' : ''}> Ik heb de telling gecontroleerd</label>
    <button class="knop" data-a="telling-af">${mist.length ? `${mist.length} afboeken en afronden` : 'Afronden'}</button>
    <p class="hint">Afboeken kun je daarna nog terugdraaien via Transacties (annuleren). De telling zelf blijft bewaard.</p>`;
}

function shTx(sh) {
  const t = S.tx.get(sh.id);
  if (!t) return '<p class="leeg">Transactie niet gevonden.</p>';
  const erin = [...S.items.values()].filter(i => i.in_tx === t.id), eruit = [...S.items.values()].filter(i => i.uit_tx === t.id);
  const beurs = S.beurzen.get(t.beurs_id);
  const door = S.leden.find(l => l.email === t.door)?.naam || t.door || '';
  const lijst = (titel, l, k) => (l.length ? `<h3>${titel} (${l.length})</h3>${l.map(i => `<div class="regel">${plaatje(i)}<span class="rij-m"><b>${esc(i.naam)}</b><small>${esc(itemSub(i))}</small></span><span class="rij-r"><b>${C.eur(i[k])}</b></span></div>`).join('')}` : '');
  return `<h2>#${t.volgnr} ${TXNAAM[t.soort]}</h2>
    <p class="som">${datumNL(t.datum)}${beurs ? ' · ' + esc(beurs.naam) : ''}${door ? ' · door ' + esc(door) : ''}</p>
    <div class="stats">
      ${stat(Number(t.bedrag) < 0 ? 'Betaald' : 'Ontvangen', C.eur(Math.abs(t.bedrag)))}${stat('Via', t.betaalwijze || 'geen geld')}
      ${t.tegenpartij ? stat('Tegenpartij', esc(t.tegenpartij)) : ''}${stat('Status', t.status)}
    </div>
    ${t.notitie ? `<p class="hint">${esc(t.notitie)}</p>` : ''}
    ${t.status === 'geannuleerd' ? `<p class="waarschuwing">Geannuleerd: ${esc(t.geannuleerd_reden || '')}</p>` : ''}
    ${lijst('Eruit', eruit, 'verkoopprijs')}${lijst('Erin', erin, 'inkoopprijs')}
    ${docBlok(t, erin, eruit)}
    ${t.status === 'actief' ? `<h3>Annuleren</h3>${veld('Reden', 'sheet.reden', { ph: 'bijv. verkeerde prijs' })}<button class="knop gevaar" data-a="annuleer">Transactie annuleren</button><p class="hint">De transactie blijft zichtbaar als geannuleerd. Verkochte kaarten komen terug in de voorraad.</p>` : ''}`;
}

function shKost(sh) {
  const k = S.kosten.get(sh.id);
  if (!k) return '<p class="leeg">Niet gevonden.</p>';
  const beurs = S.beurzen.get(k.beurs_id);
  return `<h2>${esc(k.omschrijving)}</h2>
    <p class="som">#${k.volgnr} · ${datumNL(k.datum)} · ${esc(k.categorie)}${beurs ? ' · ' + esc(beurs.naam) : ''}</p>
    <div class="stats">${stat('Bedrag incl.', C.eur(k.bedrag))}${stat('Waarvan btw', C.eur(k.btw_bedrag))}${stat('Betaald uit', k.betaalwijze)}${stat('Status', k.status)}</div>
    ${bonBlok(k)}
    ${k.status === 'actief' ? '<button class="knop gevaar" data-a="kost-annuleer">Kostenpost annuleren</button>' : ''}`;
}

function shRit(sh) {
  const r = S.ritten.get(sh.id);
  if (!r) return '<p class="leeg">Niet gevonden.</p>';
  const beurs = S.beurzen.get(r.beurs_id);
  return `<h2>${esc(r.van)} → ${esc(r.naar)}</h2>
    <p class="som">#${r.volgnr} · ${datumNL(r.datum)}${beurs ? ' · ' + esc(beurs.naam) : ''}${r.doel ? ' · ' + esc(r.doel) : ''}</p>
    <div class="stats">${stat('Km', C.km(r.km))}${stat('Bedrag', C.eur(C.rond(r.km * kmTarief(String(r.datum).slice(0, 4)))))}${stat('Gereden door', esc(lidNaam(r.wie)))}${stat('Status', r.status)}</div>
    ${r.status === 'actief' ? '<button class="knop gevaar" data-a="rit-annuleer">Rit annuleren</button>' : ''}`;
}

const SHEETS = { verklaring: shVerklaring, pdf: shPdf, tafrond: shTafrond, rit: shRit, item: shItem, verkoop: shVerkoop, regel: shRegel, zoek: shZoek, bewerk: shBewerk, afboek: shAfboek, tx: shTx, kost: shKost };

// ---------- live berekeningen ----------
const CALC = {
  mandjeTotaal: () => C.eur(mandjeTotaal()),
  inkoopTotaal: () => C.eur(bonTotaal(S.inkoop)),
  inkoopGrens: () => (bonTotaal(S.inkoop) >= grens() ? `Vanaf ${C.eur(grens())} is een inkoopverklaring verplicht. Na het boeken vul je adres in en laat je de verkoper tekenen.` : ''),
  tradeUit: () => C.eur(mandjeTotaal()),
  tradeIn: () => C.eur(bonTotaal(S.trade)),
  tradeSaldo: () => {
    const s = C.rond(mandjeTotaal() - bonTotaal(S.trade));
    return s === 0 ? 'Gelijk oversteken, geen bijbetaling' : s > 0 ? `Klant betaalt bij: ${C.eur(s)}` : `Wij betalen bij: ${C.eur(-s)}`;
  },
  ritBedrag: () => {
    const k = C.num(S.rf.km);
    if (k == null || k <= 0) return '';
    const tot = S.rf.retour ? k * 2 : k, t = kmTarief(String(S.rf.datum || vandaag()).slice(0, 4));
    return `${C.km(tot)}${t ? ' = ' + C.eur(C.rond(tot * t)) : ''}`;
  },
  kostenBtw: () => {
    const b = C.num(S.kf.bedrag), t = Number(S.kf.btw_tarief);
    if (b == null || !t) return '';
    const kor = C.korActief(S.kf.datum, korVanaf());
    return `Btw ${C.eur(C.btwUit(b, t))}. ${kor ? 'Onder de KOR niet terug te vragen.' : 'Telt mee in rubriek 5b.'}`;
  },
  itemMarge: () => {
    const i = S.items.get(S.sheet?.id), v = C.num(S.sheet?.prijs);
    if (!i || v == null) return '';
    const r = C.itemResultaat({ ...i, verkoopprijs: v }, txDatum(i.in_tx), kop().datum, korVanaf());
    return `Marge ${C.eur(r.winst)} na ${C.eur(r.btw)} btw`;
  },
};
function herbereken() {
  document.querySelectorAll('[data-calc]').forEach(el => { el.textContent = CALC[el.dataset.calc]?.() ?? ''; });
}
const HER = {
  lijst: () => { S.toon = 100; const l = $('#lijst'); if (l) l.innerHTML = vLijst(); },
  zoekres: () => { const z = $('#zoekres'); if (z && S.sheet?.type === 'zoek') z.innerHTML = vZoekRes(S.sheet); },
  zoeklive: () => { const sh = S.sheet; if (sh?.type === 'zoek' && sh.set && zoekInSet(sh)) HER.zoekres(); },
  setkies: () => {
    const sh = S.sheet, w = C.norm(sh?.setq);
    const st = w && alleSets().find(x => C.norm(setLabel(x)) === w || C.norm(x.naam) === w || (w.length >= 3 && C.norm(x.code) === w));
    if (st) kiesSet(st.id);
  },
  sheet: () => renderSheet(),
  telling: () => { const el = $('#telling'); if (!el) return; const tmp = document.createElement('div'); tmp.innerHTML = vTelling(); el.replaceWith(tmp.querySelector('#telling')); },
  setlijst: () => { const l = $('#setlijst'); if (l) l.innerHTML = vSetLijst(); },
};

// ---------- acties ----------
function open(type, data = {}) { S.sheet = { type, ...data }; renderSheet(); }
// Gekozen set blijft staan voor de volgende kaart (handig bij een hele set invoeren).
function openZoek(doel) {
  open('zoek', { doel, q: '', res: null, set: S.zoekSet || null, setq: '' });
  if (S.zoekSet) { if (!zoekInSet(S.sheet)) zoekKaart(); else HER.zoekres(); }
  $('#sheet-root input[type=search]')?.focus();
}
function kiesSet(id) {
  S.zoekSet = id;
  const sh = S.sheet;
  if (sh?.type !== 'zoek') return;
  sh.set = id; sh.setq = ''; sh.q = ''; sh.res = null;
  renderSheet(); zoekKaart();
  $('#sheet-root input[type=search]')?.focus();
}
function sluit() { S.sheet = null; renderSheet(); render(); }

const A = {
  tab({ tab, sub }) { S.tab = tab; S.sub = sub || null; S.sheet = null; renderSheet(); render(); window.scrollTo(0, 0); },
  zet({ pad, v }) {
    zet(pad, v);
    if (pad === 'betaalwijze') ls.set('pd_betaalwijze', v);
    if (pad === 'fSoort' || pad === 'fStatus') S.toon = 100;
    render(); renderSheet();
  },
  'meer-tonen'() { S.toon += 200; $('#lijst').innerHTML = vLijst(); },
  sluit,
  'sluit-bg'(_, el, e) { if (e.target === el) sluit(); },
  open(d) {
    const { sheet, a, ...data } = d;
    if (sheet === 'item') { const i = S.items.get(d.id); data.prijs = i?.marktwaarde != null ? C.inv(i.marktwaarde) : ''; }
    if (sheet === 'verkoop') data.totaal = '';
    if (sheet === 'zoek') { S.scanModus = false; return openZoek(data.doel); }
    if (sheet === 'bewerk') { const i = S.items.get(d.id); data.r = { ...i, marktwaarde: C.inv(i.marktwaarde), inkoopprijs: C.inv(i.inkoopprijs) }; for (const k of Object.keys(data.r)) if (data.r[k] == null) data.r[k] = ''; }
    if (sheet === 'afboek' || sheet === 'tx') data.reden = '';
    if (sheet === 'tafrond') Object.assign(data, { reden: `Niet gevonden bij voorraadtelling ${datumNL(openTelling()?.datum)}`, zeker: false });
    open(sheet, data);
  },

  // mandje
  mandje({ id }) {
    const n = S.mandje.findIndex(m => m.id === id);
    if (n >= 0) S.mandje.splice(n, 1);
    else { const i = S.items.get(id); S.mandje.push({ id, prijs: i?.marktwaarde != null ? C.inv(i.marktwaarde) : '' }); }
    if (S.sheet?.type === 'item') return sluit();
    render(); renderSheet();
  },
  'mandje-leeg'() { S.mandje = []; render(); },
  'verdeel-mandje'() {
    const tot = C.num(S.sheet.totaal);
    if (tot == null || tot < 0) throw new Error('Vul een totaalprijs in');
    const delen = C.verdeel(tot, S.mandje.map(m => { const i = S.items.get(m.id); return Number(i?.marktwaarde) || Number(i?.inkoopprijs) || 0; }));
    S.mandje.forEach((m, n) => (m.prijs = C.inv(delen[n])));
    renderSheet();
  },
  async verkoop1() {
    const sh = S.sheet, prijs = C.num(sh.prijs);
    if (prijs == null || prijs < 0) throw new Error('Vul een verkoopprijs in');
    await boek('boek_verkoop', { p_kop: kop(), p_items: [{ id: sh.id, verkoopprijs: prijs }] }, 'Verkocht');
    S.mandje = S.mandje.filter(m => m.id !== sh.id);
    sluit();
  },
  async 'verkoop-mandje'() {
    const items = mandjeItems();
    await boek('boek_verkoop', { p_kop: kop(), p_items: items }, `${items.length} verkocht`);
    S.mandje = [];
    sluit();
  },

  // bonregels (inkoop en trade)
  regel({ doel, n }) {
    const r = n == null ? legeRegel() : { ...S[doel].regels[n] };
    // Handmatig vanuit een gekozen set: set, code en taal alvast invullen.
    const set = n == null && S.sheet?.type === 'zoek' && S.sheet.set ? setInfo(S.sheet.set) : null;
    if (set) Object.assign(r, { set_naam: set.naam, set_code: set.id, taal: set.taal || 'EN', nummer: S.sheet.q && /^\w+$/.test(S.sheet.q.trim()) ? S.sheet.q.trim() + (set.aantal ? '/' + set.aantal : '') : '' });
    open('regel', { doel, n: n == null ? null : Number(n), r });
  },
  'regel-del'({ doel, n }) { S[doel].regels.splice(Number(n), 1); render(); },
  'regel-ok'({ volgende }) {
    const sh = S.sheet, r = sh.r;
    if (!r.naam.trim()) throw new Error('Vul een naam in');
    if (C.num(r.inkoopprijs) == null) throw new Error(sh.doel === 'trade' ? 'Vul de inruilwaarde in' : 'Vul de inkoopprijs in');
    if (sh.n == null) S[sh.doel].regels.push(r); else S[sh.doel].regels[sh.n] = r;
    if (volgende) { render(); if (S.scanModus) A.scan({ doel: sh.doel }).catch(meldFout); else openZoek(sh.doel); } else sluit();
  },
  trend() { S.sheet.r.marktwaarde = C.inv(S.sheet.r.trend); renderSheet(); },
  cardmarket() { window.open(cmUrl(S.sheet.r.naam), '_blank', 'noopener'); },
  'zoek-set-weg'() { S.zoekSet = null; const sh = S.sheet; sh.set = null; sh.res = null; renderSheet(); $('#sheet-root input[type=search]')?.focus(); },
  'set-open'({ id }) { S.zoekSet = id; openZoek('inkoop'); },
  async scan({ doel }) {
    const { scanKaart } = await import('./scan.js');
    S.sheet = null; renderSheet();
    const r = await scanKaart(alleSets());
    if (!r) { S.scanModus = false; return; }
    if (r.handmatig) { S.scanModus = false; return openZoek(doel); }
    S.scanModus = true;
    await zoekScan(doel, r);
  },
  async 'kies-kaart'({ n }) {
    const sh = S.sheet, c = sh.res[Number(n)];
    let d = {};
    try { d = await haal(`${apiVoor(c.lang)}/cards/${encodeURIComponent(c.api || c.id)}`); } catch (e) { console.warn(e); }
    const st = setInfo(c.lang ? C.setIdVan(c.id) : d.set?.id || C.setIdVan(c.id)), off = st.aantal || d.set?.cardCount?.official;
    open('regel', {
      doel: sh.doel, n: null,
      r: { ...legeRegel(), naam: c.naam_en || c.name, taal: st.taal || 'EN', set_naam: SETMAP.has(st.id) ? st.naam : d.set?.name || st.naam, set_code: c.lang ? st.id : d.set?.id || '', nummer: String(c.localId) + (off ? '/' + off : ''), api_bron: 'tcgdex', api_id: c.id, afbeelding_url: c.image ? c.image + '/low.webp' : '', trend: d.pricing?.cardmarket?.trend ?? null },
    });
  },
  'verdeel-bon'({ doel }) {
    const bon = S[doel], tot = C.num(bon.totaal);
    if (tot == null || tot < 0) throw new Error('Vul een totaalprijs in');
    if (bon.regels.some(r => !C.num(r.marktwaarde))) toast('Tip: zonder marktwaarde krijgt een kaart 0 toegewezen', true);
    bon.regels = C.verdeelOverRegels(tot, bon.regels);
    render();
  },
  async 'boek-inkoop'() {
    const b = S.inkoop, items = regelsNaarItems(b.regels, 'Inkoopprijs');
    if (bonTotaal(b) >= grens() && !b.tegenpartij.trim()) throw new Error(`Vanaf ${C.eur(grens())} is de naam van de verkoper verplicht`);
    const tot = bonTotaal(b);
    const txId = await boek('boek_inkoop', { p_kop: { ...kop(), datum: b.datum || kop().datum, tegenpartij: b.tegenpartij }, p_items: items }, 'Inkoop geboekt');
    S.inkoop = nieuweBon();
    render(); window.scrollTo(0, 0);
    if (tot >= grens() && S.tx.has(txId)) openVerklaring(txId);
  },
  gelijk() {
    if (!S.trade.regels.length) throw new Error('Voeg eerst toe wat erin komt');
    S.trade.regels = C.verdeelOverRegels(mandjeTotaal(), S.trade.regels);
    render();
  },
  async 'boek-trade'() {
    const t = S.trade;
    if (!S.mandje.length) throw new Error('Kies eerst wat eruit gaat');
    if (!t.regels.length) throw new Error('Voeg toe wat erin komt');
    const uit = mandjeItems(), erin = regelsNaarItems(t.regels, 'Inruilwaarde');
    if (bonTotaal(t) >= grens() && !t.tegenpartij.trim()) throw new Error(`Vanaf ${C.eur(grens())} is de naam van de klant verplicht`);
    const tot = bonTotaal(t);
    const txId = await boek('boek_trade', { p_kop: { ...kop(), tegenpartij: t.tegenpartij }, p_uit: uit, p_in: erin }, 'Trade geboekt');
    S.mandje = []; S.trade = nieuweBon();
    render(); window.scrollTo(0, 0);
    if (tot >= grens() && S.tx.has(txId)) openVerklaring(txId);
  },

  // items
  async 'bewerk-ok'() {
    const { id, r } = S.sheet;
    const prijs = C.num(r.inkoopprijs);
    if (!r.naam.trim()) throw new Error('Vul een naam in');
    if (prijs == null || prijs < 0) throw new Error('Vul de inkoopprijs in');
    const leeg = v => (String(v ?? '').trim() === '' ? null : String(v).trim());
    await schrijf('items', {
      naam: r.naam.trim(), set_naam: leeg(r.set_naam), nummer: leeg(r.nummer), soort: r.soort, conditie: leeg(r.conditie), taal: r.taal || 'EN',
      variant: leeg(r.variant), grading: leeg(r.grading), marktwaarde: C.num(r.marktwaarde), inkoopprijs: prijs,
      btw_regime: r.btw_regime, inkoop_btw: r.btw_regime === 'btw' ? C.btwUit(prijs, 21) : 0, locatie: leeg(r.locatie), notitie: leeg(r.notitie),
    }, id, 'Opgeslagen');
    open('item', { id, prijs: C.num(r.marktwaarde) != null ? C.inv(C.num(r.marktwaarde)) : '' });
    render();
  },
  // voorraadtelling
  async 'telling-start'() {
    if (openTelling()) throw new Error('Er loopt al een telling');
    const ids = [...S.items.values()].filter(i => i.status === 'voorraad').map(i => i.id);
    await schrijf('tellingen', { datum: vandaag(), gestart_door: ikEmail(), item_ids: ids, gevonden: {} }, null, 'Telling gestart');
    render();
  },
  tvink({ id }) { return vinkTelling([id], !openTelling()?.gevonden?.[id]); },
  'tvink-loc'({ loc }) {
    const t = openTelling();
    const ids = C.tellingStand(t, [...S.items.values()]).regels.filter(r => !r.gevonden && (((r.item.locatie || '').trim() || geenLocatie) === loc)).map(r => r.item.id);
    return vinkTelling(ids, true);
  },
  async 'telling-stop'() {
    const t = openTelling();
    if (!t) return;
    if (!confirmTekst(t)) return;
    await schrijf('tellingen', { status: 'geannuleerd' }, t.id, 'Telling gestopt');
    render();
  },
  async 'telling-af'() {
    const sh = S.sheet, t = openTelling();
    if (!t) throw new Error('Er loopt geen telling');
    if (!sh.zeker) throw new Error('Vink eerst aan dat je de telling hebt gecontroleerd');
    const o = C.tellingStand(t, [...S.items.values()]);
    const mist = o.regels.filter(r => !r.gevonden).map(r => r.item.id);
    if (mist.length && !sh.reden.trim()) throw new Error('Geef een reden op');
    const resultaat = o.regels.map(({ item: i, gevonden }) => ({ id: i.id, volgnr: i.volgnr, naam: i.naam, soort: i.soort, set_naam: i.set_naam, nummer: i.nummer, conditie: i.conditie, taal: i.taal, locatie: i.locatie, inkoopprijs: Number(i.inkoopprijs), gevonden }));
    let txId = null;
    if (mist.length) txId = await boek('boek_afboeking', { p_kop: { datum: vandaag(), notitie: sh.reden.trim() }, p_ids: mist }, `${mist.length} afgeboekt`);
    await schrijf('tellingen', { status: 'afgerond', resultaat, reden: mist.length ? sh.reden.trim() : null, afboek_tx: txId, afgerond_door: ikEmail(), afgerond_op: new Date().toISOString() }, t.id, 'Telling afgerond en bewaard');
    S.mandje = S.mandje.filter(m => !mist.includes(m.id));
    S.sheet = null; renderSheet();
    A.tab({ tab: 'meer', sub: 'telling:' + t.id });
  },
  'telling-csv'({ id }) {
    const t = S.tellingen.get(id), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const kop = ['volgnr', 'naam', 'soort', 'set', 'nummer', 'conditie', 'taal', 'locatie', 'inkoopprijs', 'aanwezig'];
    const rijen = (t.resultaat || []).map(r => [r.volgnr, r.naam, r.soort, r.set_naam, r.nummer, r.conditie, r.taal, r.locatie, C.inv(r.inkoopprijs), r.gevonden ? 'ja' : 'nee'].map(q).join(';'));
    const blob = new Blob(['﻿' + [kop.join(';'), ...rijen].join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `voorraadtelling-${t.datum}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },

  async 'afboek-ok'() {
    const { id, reden } = S.sheet;
    if (!reden.trim()) throw new Error('Geef een reden op');
    await boek('boek_afboeking', { p_kop: { datum: vandaag(), notitie: reden }, p_ids: [id] }, 'Afgeboekt');
    S.mandje = S.mandje.filter(m => m.id !== id);
    sluit();
  },
  async annuleer() {
    const { id, reden } = S.sheet;
    if (!reden.trim()) throw new Error('Geef een reden op');
    await boek('annuleer_transactie', { p_id: id, p_reden: reden }, 'Transactie geannuleerd');
    sluit();
  },

  // kosten
  async 'boek-kosten'() {
    const f = S.kf, bedrag = C.num(f.bedrag), b = actieveBeurs();
    if (!f.omschrijving.trim()) throw new Error('Vul een omschrijving in');
    if (bedrag == null || bedrag <= 0) throw new Error('Vul het bedrag in');
    let bon_pad = null;
    if (S.bon) await metSlot(async () => { bon_pad = await uploadBon(S.bon, f.datum || vandaag()); });
    await schrijf('kosten', {
      omschrijving: f.omschrijving.trim(), categorie: f.categorie, bedrag, btw_tarief: Number(f.btw_tarief),
      btw_bedrag: C.btwUit(bedrag, f.btw_tarief), betaalwijze: f.betaalwijze, datum: f.datum || vandaag(),
      beurs_id: b && f.beurs ? b.id : null, ...(bon_pad ? { bon_pad } : {}),
    }, null, 'Kosten opgeslagen');
    zetBon(null);
    S.kf = { ...nieuweKost(), categorie: f.categorie, betaalwijze: f.betaalwijze };
    render();
  },
  'bon-weg'() { zetBon(null); render(); },
  async 'kost-annuleer'() { await schrijf('kosten', { status: 'geannuleerd' }, S.sheet.id, 'Kostenpost geannuleerd'); sluit(); },

  // ritten
  async 'boek-rit'() {
    const f = S.rf, k = C.num(f.km), b = actieveBeurs();
    if (!f.van.trim() || !f.naar.trim()) throw new Error('Vul van en naar in');
    if (k == null || k <= 0) throw new Error('Vul het aantal km in');
    if (!f.wie) throw new Error('Kies wie er reed');
    await schrijf('ritten', {
      datum: f.datum || vandaag(), van: f.van.trim(), naar: f.naar.trim(), km: C.rond(f.retour ? k * 2 : k),
      doel: f.doel.trim() || (b && f.beurs ? b.naam : null), wie: f.wie, beurs_id: b && f.beurs ? b.id : null,
    }, null, 'Rit opgeslagen');
    S.rf = { ...nieuweRit(), van: f.van, wie: f.wie, retour: f.retour };
    render();
  },
  async 'rit-annuleer'() { await schrijf('ritten', { status: 'geannuleerd' }, S.sheet.id, 'Rit geannuleerd'); sluit(); },
  async 'boek-kmtarief'() {
    const j = String(S.instEdit.kmJaar).trim(), t = C.num(S.instEdit.kmTarief);
    if (!/^\d{4}$/.test(j)) throw new Error('Vul een jaartal in');
    if (t == null || t < 0 || t > 5) throw new Error('Vul een tarief in, bijv. 0,25');
    await schrijf('instellingen', { waarde: { ...(S.inst.km_tarief || {}), [j]: t } }, 'km_tarief', 'Tarief opgeslagen');
    render();
  },

  // beurzen
  async 'boek-beurs'() {
    const f = S.bf;
    if (!f.naam.trim()) throw new Error('Vul een naam in');
    const b = await schrijf('beurzen', { naam: f.naam.trim(), datum: f.datum || vandaag(), plaats: f.plaats.trim() || null, begin_kas: C.num(f.begin_kas) || 0 }, null, 'Beursdag toegevoegd');
    S.bf = { naam: '', datum: '', plaats: '', begin_kas: '' };
    kiesBeursAuto();
    A.tab({ tab: 'meer', sub: 'beurs:' + b.id });
  },
  async 'beurs-datum'({ id }) {
    const m = S.agenda.verplaatst.find(x => x.id === id);
    if (!m) return;
    await schrijf('beurzen', { datum: m.datum }, id, 'Datum aangepast');
    render();
  },
  async 'beurs-verberg'({ id }) {
    await metSlot(() => zetInst('beurzen_verborgen', [...new Set([...verborgenBeurzen(), id])]));
    toast('Beurs verborgen');
    render();
  },
  'beurs-actief'({ id }) {
    S.beursKeuze = actieveBeurs()?.id === id ? null : { id, dag: vandaag() };
    ls.set('pd_beurs', S.beursKeuze);
    S.inkoop.datum = ''; S.kf.datum = '';
    render();
  },
  async 'beurs-kas'({ id }) {
    const v = C.num(S.beursEdit.eind_kas);
    await schrijf('beurzen', { eind_kas: v }, id, 'Kas opgeslagen');
    S.beursEdit = null;
    render();
  },
  'saldo-edit'() {
    const s = handSaldo();
    S.kasEdit = { kas: C.inv(s.kas), bunq: C.inv(s.bunq) };
    render();
  },
  async 'boek-saldo'() {
    const kas = C.num(S.kasEdit.kas), bunq = C.num(S.kasEdit.bunq);
    if (kas == null || bunq == null) throw new Error('Vul kas en bunq in');
    await schrijf('instellingen', { waarde: { handmatig: true, kas: C.rond(kas), bunq: C.rond(bunq), datum: vandaag() } }, 'saldo_correctie', 'Kas en bunq opgeslagen');
    S.kasEdit = null;
    render();
  },
  async 'boek-bedrijf'() {
    const e = S.instEdit, leeg = v => String(v ?? '').trim();
    await schrijf('instellingen', { waarde: { ...(S.inst.bedrijf || {}), adres: leeg(e.adres), postcode_plaats: leeg(e.postcode_plaats), email: leeg(e.email) } }, 'bedrijf', 'Opgeslagen');
    render();
  },
  // documenten (fase 3c)
  verklaring({ id }) { openVerklaring(id); },
  'teken-wis'() { S.sheet.lijnen = []; tekenOpnieuw(); },
  async 'verklaring-ok'() { await verklaringOpslaan(); },
  verkoopbon({ id }) { maakVerkoopbon(id); },
  async 'pdf-delen'() { await deelPdf(S.sheet); },
  'pdf-terug'({ id }) { open('tx', { id, reden: '' }); },
  async 'boek-kor'() {
    await schrijf('instellingen', { waarde: S.instEdit.kor || null }, 'kor_vanaf', 'Opgeslagen');
    S.instEdit = null;
    render();
  },

  async exporteer() {
    if (await metSlot(exporteer)) toast('Export klaar');
    render();
  },

  // sessie
  async uitloggen() { await sb.auth.signOut(); },
  async opnieuw() { S.fout = null; render(); await start(); },
};

function mandjeItems() {
  return S.mandje.map(m => {
    const prijs = C.num(m.prijs), i = S.items.get(m.id);
    if (prijs == null || prijs < 0) throw new Error(`Prijs ontbreekt bij ${i?.naam || 'een kaart'}`);
    return { id: m.id, verkoopprijs: prijs };
  });
}

// Vinken gaat direct (zonder slot), zodat je snel kunt tikken. De database voegt samen, dus twee telefoons tegelijk gaat goed.
async function vinkTelling(ids, aan) {
  const t = openTelling();
  if (!t || !ids.length) return;
  const oud = { ...(t.gevonden || {}) }, nieuw = { ...oud };
  ids.forEach(id => { if (aan) nieuw[id] = true; else delete nieuw[id]; });
  t.gevonden = nieuw;
  render();
  const { error } = await sb.rpc('telling_vink', { p_id: t.id, p_items: ids, p_aan: aan });
  if (error) { t.gevonden = oud; render(); throw new Error('Vinken niet opgeslagen: ' + error.message); }
}
const confirmTekst = t => window.confirm(`Telling van ${datumNL(t.datum)} stoppen? Er wordt niets afgeboekt.`);

// ---------- gebeurtenissen ----------
function meldFout(err) {
  console.warn(err?.message || err);
  toast(err?.message || String(err), true);
}
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.tagName === 'A') return;
  const f = A[el.dataset.a];
  if (!f) return;
  if (el.dataset.a !== 'sluit-bg') e.preventDefault();
  try { await f(el.dataset, el, e); } catch (err) { meldFout(err); }
});
document.addEventListener('input', e => {
  const t = e.target, pad = t.dataset?.m;
  if (!pad) return;
  zet(pad, t.type === 'checkbox' ? t.checked : t.value);
  if (t.dataset.her) HER[t.dataset.her]?.();
  herbereken();
});
document.addEventListener('change', async e => {
  if (!e.target.dataset?.bon) return;
  try { await bonGekozen(e.target); } catch (err) { meldFout(err); }
});
document.addEventListener('focusout', () => {
  if (S.dirty) setTimeout(() => { if (S.dirty) planRender(); }, 60);
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const soort = e.target.dataset.f;
  try {
    if (soort === 'zoek') { document.activeElement?.blur(); await zoekKaart(); }
    if (soort === 'login') {
      S.login.fout = '';
      const { error } = await sb.auth.signInWithPassword({ email: S.login.email.trim(), password: S.login.wachtwoord });
      if (error) { S.login.fout = 'Inloggen is niet gelukt. Controleer e-mail en wachtwoord.'; render(); }
    }
  } catch (err) { meldFout(err); }
});
document.addEventListener('error', e => { if (e.target?.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);
window.addEventListener('online', () => { S.online = true; herlaad(); render(); });
window.addEventListener('offline', () => { S.online = false; render(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.user && S.geladen && Date.now() - S.laatsteLaad > 30000) herlaad();
});

// ---------- start ----------
async function start() {
  try {
    await laadAlles();
    if (!S.leden.length) {
      S.fout = 'Dit account heeft geen toegang tot de administratie.';
      return render();
    }
    luister();
    render();
    syncBeurzen();
  } catch (e) {
    console.error(e);
    S.fout = 'Laden is niet gelukt: ' + (e.message || e);
    render();
  }
}

sb.auth.onAuthStateChange((gebeurtenis, sessie) => {
  setTimeout(() => {
    const wie = sessie?.user || null;
    const eerste = !S.authKlaar;
    S.authKlaar = true;
    if (!eerste && (wie?.id || null) === (S.user?.id || null)) return;
    S.user = wie;
    S.geladen = false; S.fout = null; S.sheet = null;
    S.login.wachtwoord = '';
    renderSheet(); render();
    if (wie) start();
    else if (kanaal) { sb.removeChannel(kanaal); kanaal = null; }
  }, 0);
});

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
