// PullDistrict: pdf-documenten zonder library (fase 3c).
// Alleen A4, Helvetica (WinAnsi), lijnen, vlakken en JPEG-plaatjes. Geen schermcode, los te testen.

import { eur, rond } from './calc.js';

const MM = 72 / 25.4, A4 = [595.28, 841.89];
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELVB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
const WIN = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };

// Tekst naar WinAnsi-tekens (charcode < 256); onbekend wordt ?
export function winAnsi(s) {
  let uit = '';
  for (const ch of String(s ?? '').normalize('NFC')) {
    const c = ch.codePointAt(0);
    if (WIN[ch]) uit += String.fromCharCode(WIN[ch]);
    else if (c === 9 || c === 10) uit += ' ';
    else if ((c >= 32 && c < 127) || (c >= 0xA0 && c <= 0xFF)) uit += ch;
    else uit += '?';
  }
  return uit;
}

export function breedte(s, size, bold) {
  const tab = bold ? HELVB : HELV;
  let w = 0;
  for (const ch of winAnsi(s)) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c < 127 ? tab[c - 32] : c === 0xA0 ? 278 : 556;
  }
  return (w * size) / 1000;
}

// Breekt tekst af op woorden tot hooguit maxMm breed.
export function breek(s, maxMm, size, bold) {
  const max = maxMm * MM, regels = [];
  for (const alinea of String(s ?? '').split('\n')) {
    let r = '';
    for (const woord of alinea.split(/\s+/).filter(Boolean)) {
      const t = r ? r + ' ' + woord : woord;
      if (breedte(t, size, bold) <= max || !r) r = t;
      else { regels.push(r); r = woord; }
    }
    regels.push(r);
  }
  return regels;
}

const n2 = v => (Math.round(v * 100) / 100).toString();
const kleur = hex => { const h = hex.replace('#', ''); return [0, 2, 4].map(i => n2(parseInt(h.slice(i, i + 2), 16) / 255)).join(' '); };
const pdfTekst = s => winAnsi(s).replace(/[\\()]/g, m => '\\' + m);

// Tekenen in mm vanaf linksboven. bytes() geeft de pdf als Uint8Array.
export function maakPdf() {
  const paginas = [[]], beelden = [];
  let ops = paginas[0];
  const X = mm => n2(mm * MM), Y = mm => n2(A4[1] - mm * MM);
  const api = {
    tekst(x, y, s, o = {}) {
      const size = o.size || 10, bold = !!o.bold;
      let xx = x;
      if (o.rechts) xx = x - breedte(s, size, bold) / MM;
      if (o.midden) xx = x - breedte(s, size, bold) / MM / 2;
      ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${kleur(o.kleur || '#17181A')} rg ${X(xx)} ${Y(y)} Td (${pdfTekst(s)}) Tj ET`);
      return api;
    },
    // meerdere regels, geeft de y onder de laatste regel terug
    alinea(x, y, s, breedMm, o = {}) {
      const size = o.size || 10, lh = (o.lh || 1.35) * size / MM;
      breek(s, breedMm, size, o.bold).forEach((r, i) => api.tekst(x, y + i * lh, r, o));
      return y + breek(s, breedMm, size, o.bold).length * lh;
    },
    lijn(x1, y1, x2, y2, o = {}) {
      ops.push(`${kleur(o.kleur || '#17181A')} RG ${n2((o.dik || 0.3) * MM)} w ${o.cap ?? 0} J ${X(x1)} ${Y(y1)} m ${X(x2)} ${Y(y2)} l S`);
      return api;
    },
    pad(punten, o = {}) {
      const [p0, ...rest] = punten;
      ops.push(`${kleur(o.kleur || '#17181A')} RG ${n2((o.dik || 0.3) * MM)} w 0 J 0 j ${X(p0[0])} ${Y(p0[1])} m ${rest.map(p => `${X(p[0])} ${Y(p[1])} l`).join(' ')} S`);
      return api;
    },
    vlak(x, y, w, h, hex) {
      ops.push(`${kleur(hex)} rg ${X(x)} ${Y(y + h)} ${n2(w * MM)} ${n2(h * MM)} re f`);
      return api;
    },
    // jpeg: Uint8Array met een JPEG (RGB), w/h in pixels
    beeld(jpeg, w, h, x, y, bw, bh) {
      const naam = 'Im' + (beelden.length + 1);
      beelden.push({ naam, jpeg, w, h });
      ops.push(`q ${n2(bw * MM)} 0 0 ${n2(bh * MM)} ${X(x)} ${Y(y + bh)} cm /${naam} Do Q`);
      return api;
    },
    pagina() { ops = []; paginas.push(ops); return api; },
    get aantal() { return paginas.length; },
    bytes() {
      const delen = [], offs = [];
      let lengte = 0;
      const enc = s => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xFF; return b; };
      const voeg = b => { delen.push(b); lengte += b.length; };
      const obj = (n, kop, stroom) => {
        offs[n] = lengte;
        if (stroom == null) return voeg(enc(`${n} 0 obj\n${kop}\nendobj\n`));
        voeg(enc(`${n} 0 obj\n${kop.replace('>>', `/Length ${stroom.length} >>`)}\nstream\n`));
        voeg(stroom);
        voeg(enc('\nendstream\nendobj\n'));
      };
      voeg(enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
      const imgNr = beelden.map((_, i) => 5 + i);
      const eerstePagina = 5 + beelden.length;
      const pagNrs = paginas.map((_, i) => eerstePagina + i * 2);
      obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
      obj(2, `<< /Type /Pages /Kids [${pagNrs.map(n => n + ' 0 R').join(' ')}] /Count ${paginas.length} >>`);
      obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      beelden.forEach((b, i) => obj(imgNr[i], `<< /Type /XObject /Subtype /Image /Width ${b.w} /Height ${b.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>`, b.jpeg));
      const xo = beelden.length ? `/XObject << ${beelden.map((b, i) => `/${b.naam} ${imgNr[i]} 0 R`).join(' ')} >>` : '';
      paginas.forEach((p, i) => {
        obj(pagNrs[i], `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4[0]} ${A4[1]}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> ${xo} >> /Contents ${pagNrs[i] + 1} 0 R >>`);
        obj(pagNrs[i] + 1, '<< >>', enc(p.join('\n')));
      });
      const totaal = pagNrs[pagNrs.length - 1] + 2;
      const xref = lengte;
      let x = `xref\n0 ${totaal}\n0000000000 65535 f \n`;
      for (let n = 1; n < totaal; n++) x += String(offs[n]).padStart(10, '0') + ' 00000 n \n';
      voeg(enc(`${x}trailer\n<< /Size ${totaal} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
      const uit = new Uint8Array(lengte);
      let pos = 0;
      for (const d of delen) { uit.set(d, pos); pos += d.length; }
      return uit;
    },
  };
  return api;
}

// ---------- documenten ----------
const KOPER = '#C8873F', DONKER = '#17181A', DIM = '#6B675F', LIJN = '#D9D4CB';
const L = 18, R = 192, B = R - L;

function beeldmerk(p, x, y, s) {
  // het chevron-logo, s = breedte in mm
  const k = s / 600, P = (px, py) => [x + px * k, y + py * k], d = 73.5 * k;
  p.pad([P(132, 48), P(300, 184.5), P(468, 48)], { dik: d, kleur: DONKER });
  p.pad([P(132, 552), P(300, 415.5), P(468, 552)], { dik: d, kleur: DONKER });
  p.pad([P(48, 132), P(184.5, 300), P(48, 468)], { dik: d, kleur: KOPER });
  p.pad([P(552, 132), P(415.5, 300), P(552, 468)], { dik: d, kleur: KOPER });
}

function kop(p, titel, nummer, bedrijf) {
  beeldmerk(p, L, 14, 13);
  p.tekst(L + 17, 20.5, 'PULLDISTRICT', { size: 17, bold: true });
  p.tekst(L + 17, 25.5, 'SINGLES & SEALED', { size: 7, kleur: KOPER, bold: true });
  const b = bedrijf || {};
  const regels = [b.naam || 'PullDistrict VOF', b.adres, b.postcode_plaats, b.kvk && 'KVK ' + b.kvk, b.btw_id && 'Btw-id ' + b.btw_id, b.email].filter(Boolean);
  regels.forEach((r, i) => p.tekst(R, 15 + i * 4.2, r, { size: 8.5, rechts: true, kleur: i ? DIM : DONKER, bold: !i }));
  const y = Math.max(40, 19 + regels.length * 4.2);
  p.lijn(L, y, R, y, { dik: 0.6, kleur: KOPER });
  p.tekst(L, y + 12, titel, { size: 19, bold: true });
  if (nummer) p.tekst(R, y + 12, nummer, { size: 9, rechts: true, kleur: DIM });
  return y + 20;
}

function blokGegevens(p, y, paren) {
  // [label, waarde] in twee kolommen
  let yy = y;
  paren.filter(([, w]) => w).forEach(([lbl, w]) => {
    p.tekst(L, yy, lbl, { size: 8, bold: true, kleur: DIM });
    yy = p.alinea(L + 38, yy, w, B - 38, { size: 10 }) + 1.2;
  });
  return yy;
}

// regels: [{ omschrijving, aantal, prijs }] (prijs per stuk); geeft y onder de tabel
function tabel(p, y, titel, regels, kolom = 'Bedrag') {
  const tot = rond(regels.reduce((a, r) => a + r.prijs * r.aantal, 0));
  p.tekst(L, y, titel.toUpperCase(), { size: 7.5, bold: true, kleur: KOPER });
  y += 3;
  p.vlak(L, y, B, 7, '#F4F1EC');
  p.tekst(L + 2, y + 4.8, 'Omschrijving', { size: 8, bold: true });
  p.tekst(140, y + 4.8, 'Aantal', { size: 8, bold: true, rechts: true });
  p.tekst(165, y + 4.8, 'Per stuk', { size: 8, bold: true, rechts: true });
  p.tekst(R - 2, y + 4.8, kolom, { size: 8, bold: true, rechts: true });
  y += 7;
  for (const r of regels) {
    if (y > 250) { p.pagina(); y = 20; }
    const rg = breek(r.omschrijving, 108, 9);
    rg.forEach((t, i) => p.tekst(L + 2, y + 5 + i * 4.2, t, { size: 9 }));
    p.tekst(140, y + 5, String(r.aantal), { size: 9, rechts: true });
    p.tekst(165, y + 5, eur(r.prijs), { size: 9, rechts: true });
    p.tekst(R - 2, y + 5, eur(rond(r.prijs * r.aantal)), { size: 9, rechts: true });
    y += 3 + rg.length * 4.2;
    p.lijn(L, y, R, y, { dik: 0.2, kleur: LIJN });
  }
  y += 6;
  p.tekst(165, y, 'Totaal', { size: 10, bold: true, rechts: true });
  p.tekst(R - 2, y, eur(tot), { size: 10, bold: true, rechts: true });
  return y + 8;
}

const datumNL = d => (d ? String(d).slice(0, 10).split('-').reverse().join('-') : '');
const BETAAL = { kas: 'contant', bunq: 'per bank (bunq)' };

// Gelijke regels (zelfde omschrijving en prijs) samenvoegen.
export function groepeer(regels) {
  const m = new Map();
  for (const r of regels) {
    const k = r.omschrijving + '|' + rond(r.prijs);
    if (m.has(k)) m.get(k).aantal += r.aantal || 1;
    else m.set(k, { omschrijving: r.omschrijving, prijs: rond(r.prijs), aantal: r.aantal || 1 });
  }
  return [...m.values()];
}

/* Inkoopverklaring (margeregeling).
   d = { bedrijf, nummer, datum, plaats, verkoper: { naam, adres, postcode_plaats, email }, regels, betaalwijze, bijbetaling,
         trade: bool, handtekening: { jpeg, w, h } | null, getekend_op } */
export function inkoopverklaring(d) {
  const p = maakPdf();
  let y = kop(p, 'Inkoopverklaring', d.nummer, d.bedrijf);
  const v = d.verkoper || {};
  y = blokGegevens(p, y, [
    ['Verkoper', v.naam], ['Adres', [v.adres, v.postcode_plaats].filter(Boolean).join(', ')], ['E-mail', v.email],
    ['Datum levering', datumNL(d.datum)], ['Plaats', d.plaats],
  ]) + 5;
  const regels = groepeer(d.regels);
  y = tabel(p, y, d.trade ? 'Geleverd door verkoper (inruil)' : 'Geleverde goederen', regels, d.trade ? 'Waarde' : 'Bedrag');
  const tot = rond(regels.reduce((a, r) => a + r.prijs * r.aantal, 0));
  const betaling = d.trade
    ? `Voldaan door levering van andere goederen${d.bijbetaling > 0 ? ` en een bijbetaling van ${eur(d.bijbetaling)} ${BETAAL[d.betaalwijze] || ''}` : ''}.`
    : `Voldaan ${BETAAL[d.betaalwijze] || ''}.`;
  y = p.alinea(L, y, `Betaling: ${betaling}`, B, { size: 9.5 }) + 5;
  if (y > 215) { p.pagina(); y = 20; }
  p.tekst(L, y, 'VERKLARING VAN DE VERKOPER', { size: 7.5, bold: true, kleur: KOPER });
  y += 5;
  const bedrijfNaam = d.bedrijf?.naam || 'PullDistrict VOF';
  [
    `Ondergetekende verklaart de hierboven genoemde goederen op ${datumNL(d.datum)} te hebben verkocht en geleverd aan ${bedrijfNaam} voor in totaal ${eur(tot)}.`,
    'De verkoper levert als particulier en niet als ondernemer. Er is geen btw in rekening gebracht en er is geen factuur met btw uitgereikt.',
    'De verkoper is eigenaar van de goederen en mag erover beschikken. De goederen zijn vrij van rechten of beslag van derden.',
    'De verkoper heeft de tegenwaarde volledig ontvangen.',
  ].forEach(t => {
    p.tekst(L, y, '•', { size: 9.5 });
    y = p.alinea(L + 4, y, t, B - 4, { size: 9.5 }) + 1.5;
  });
  y += 6;
  if (y > 245) { p.pagina(); y = 20; }
  p.tekst(L, y, 'Handtekening verkoper', { size: 8, bold: true, kleur: DIM });
  p.tekst(115, y, 'Namens ' + bedrijfNaam, { size: 8, bold: true, kleur: DIM });
  const h = d.handtekening;
  if (h) {
    const bw = 80, bh = Math.min(30, (bw * h.h) / h.w);
    p.beeld(h.jpeg, h.w, h.h, L, y + 2, bw, bh);
  }
  p.lijn(L, y + 34, L + 85, y + 34, { dik: 0.3 });
  p.lijn(115, y + 34, R, y + 34, { dik: 0.3 });
  p.tekst(L, y + 39, v.naam || '', { size: 9 });
  p.tekst(115, y + 39, d.namens || '', { size: 9 });
  if (d.getekend_op) p.tekst(L, y + 43.5, 'Digitaal getekend op ' + d.getekend_op, { size: 7.5, kleur: DIM });
  voet(p, `Inkoopverklaring voor de margeregeling (gebruikte goederen). Bewaren: 7 jaar.`);
  return p.bytes();
}

/* Verkoopbon voor de klant.
   d = { bedrijf, nummer, datum, klant, verkocht: regels, ingeruild: regels, betaalwijze, ontvangen, kor: bool } */
export function verkoopbon(d) {
  const p = maakPdf();
  let y = kop(p, 'Verkoopbon', d.nummer, d.bedrijf);
  y = blokGegevens(p, y, [['Datum', datumNL(d.datum)], ['Klant', d.klant], ['Beurs', d.beurs]]) + 5;
  y = tabel(p, y, 'Verkocht', groepeer(d.verkocht || []));
  if (d.ingeruild?.length) y = tabel(p, y, 'Ingeruild', groepeer(d.ingeruild), 'Waarde');
  const ontvangen = rond(d.ontvangen || 0);
  if (d.ingeruild?.length) {
    const t = ontvangen > 0 ? `Bijbetaald door klant: ${eur(ontvangen)}` : ontvangen < 0 ? `Bijbetaald aan klant: ${eur(-ontvangen)}` : 'Gelijk overgestoken, geen bijbetaling';
    y = p.alinea(L, y, t + (ontvangen && BETAAL[d.betaalwijze] ? `, ${BETAAL[d.betaalwijze]}.` : '.'), B, { size: 10, bold: true }) + 3;
  } else if (ontvangen) {
    y = p.alinea(L, y, `Betaald: ${eur(ontvangen)}${BETAAL[d.betaalwijze] ? ', ' + BETAAL[d.betaalwijze] : ''}.`, B, { size: 10, bold: true }) + 3;
  }
  y += 4;
  const btw = d.kor
    ? 'Vrijgesteld van btw op grond van de kleineondernemersregeling (KOR).'
    : 'Bijzondere regeling - gebruikte goederen. De btw is begrepen in de prijs en wordt niet apart vermeld.';
  p.alinea(L, y, btw, B, { size: 9, kleur: DIM });
  voet(p, 'Bedankt voor je aankoop!');
  return p.bytes();
}

function voet(p, tekst) {
  p.lijn(L, 280, R, 280, { dik: 0.2, kleur: LIJN });
  p.tekst(L, 285, tekst, { size: 7.5, kleur: DIM });
  p.tekst(R, 285, 'pulldistrict.nl', { size: 7.5, kleur: DIM, rechts: true });
}
