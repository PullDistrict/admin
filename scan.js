// Kaartscanner: camera, kader, OCR (tesseract.js, zelf gehost in lib/ocr, gratis en zonder build).
// Leest de onderrand (setcode en nummer) en daarna de naam bovenaan.
// scanKaart(sets) -> { code, nummer, totaal, sets, zeker, label, naamTekst } | { handmatig: true } | null
import * as C from './calc.js';

const BASE = new URL('./lib/ocr/', import.meta.url).href;
const KAART = 63 / 88; // breedte / hoogte van een Pokémon-kaart
// Stukken van de kaart in kaartcoördinaten (0 tot 1), met wat speling.
const ONDER = { x0: -0.03, x1: 1.03, y0: 0.8, y1: 1.06 };
const BOVEN = { x0: -0.02, x1: 0.86, y0: -0.01, y1: 0.14 };
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

let werker = null, werkerBelofte = null, laadStatus = null;

function laadScript(src) {
  return new Promise((ok, mis) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => mis(new Error('Scanner laden lukt niet'));
    document.head.appendChild(s);
  });
}
function haalWerker() {
  if (werker) return Promise.resolve(werker);
  if (!werkerBelofte) {
    werkerBelofte = (async () => {
      if (!window.Tesseract) await laadScript(BASE + 'tesseract.min.js');
      let simd = false;
      try { simd = WebAssembly.validate(SIMD); } catch { /* geen simd */ }
      const w = await window.Tesseract.createWorker('eng', 1, {
        workerPath: BASE + 'worker.min.js',
        corePath: BASE + (simd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'),
        langPath: BASE,
        logger: m => laadStatus?.(m),
      });
      werker = w;
      return w;
    })().catch(e => { werkerBelofte = null; throw e; });
  }
  return werkerBelofte;
}

const slaap = ms => new Promise(r => setTimeout(r, ms));

// Kader in het beeld (object-fit: cover) omrekenen naar videopixels.
function kaderInVideo(video, kader) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const b = video.getBoundingClientRect(), k = kader.getBoundingClientRect();
  const schaal = Math.max(b.width / vw, b.height / vh);
  const offX = (b.width - vw * schaal) / 2, offY = (b.height - vh * schaal) / 2;
  return {
    x: (k.left - b.left - offX) / schaal, y: (k.top - b.top - offY) / schaal,
    w: k.width / schaal, h: k.height / schaal,
  };
}

// Stuk van de kaart uitknippen, vergroten, grijs maken en contrast oprekken.
function knip(video, kv, stuk, breedte, omkeren) {
  let sx = kv.x + stuk.x0 * kv.w, sy = kv.y + stuk.y0 * kv.h;
  let sw = (stuk.x1 - stuk.x0) * kv.w, sh = (stuk.y1 - stuk.y0) * kv.h;
  const x0 = Math.max(0, sx), y0 = Math.max(0, sy);
  sw = Math.min(video.videoWidth, sx + sw) - x0; sh = Math.min(video.videoHeight, sy + sh) - y0; sx = x0; sy = y0;
  const schaal = breedte / sw;
  const c = document.createElement('canvas');
  c.width = Math.round(sw * schaal); c.height = Math.round(sh * schaal);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data;
  const hist = new Uint32Array(256), n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    d[i] = g; hist[g]++;
  }
  let lo = 0, hi = 255, som = 0;
  for (; lo < 255 && (som += hist[lo]) < n * 0.02; lo++);
  som = 0;
  for (; hi > 0 && (som += hist[hi]) < n * 0.02; hi--);
  const f = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    let g = Math.max(0, Math.min(255, (d[i] - lo) * f));
    if (omkeren) g = 255 - g;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function maakScherm() {
  const el = document.createElement('div');
  el.className = 'scan';
  el.innerHTML = `
    <div class="scan-beeld"><video playsinline muted autoplay></video><div class="scan-kader"><i></i></div></div>
    <div class="scan-onder">
      <p class="scan-status">Camera starten</p>
      <p class="hint">Leg de kaart in het kader, recht en goed verlicht. De onderste regel (setcode en nummer) moet scherp zijn.</p>
      <div class="knoppen"><button class="knop tweede" data-s="stop">Annuleren</button><button class="knop tweede" data-s="typ">Zelf zoeken</button></div>
    </div>`;
  document.body.appendChild(el);
  return el;
}

export async function scanKaart(sets) {
  const enSets = sets.filter(s => !s.taal || s.taal === 'EN'), azieSets = sets.filter(s => s.taal && s.taal !== 'EN');
  const el = maakScherm();
  const video = el.querySelector('video'), kader = el.querySelector('.scan-kader'), status = el.querySelector('.scan-status');
  const zeg = t => { status.textContent = t; };
  let actief = true, stream = null, uitkomst = null;
  const klaar = new Promise(ok => {
    el.addEventListener('click', e => {
      const s = e.target.closest('[data-s]')?.dataset.s;
      if (!s) return;
      uitkomst = s === 'typ' ? { handmatig: true } : null;
      actief = false; ok();
    });
  });
  const opruimen = () => { actief = false; stream?.getTracks().forEach(t => t.stop()); el.remove(); laadStatus = null; };

  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('Deze browser geeft geen toegang tot de camera.'), { nl: 1 });
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) {
      throw Object.assign(new Error('Geen toegang tot de camera. Sta de camera toe in de instellingen van je browser.'), { nl: 1 });
    }
    if (!actief) { opruimen(); return uitkomst; }
    video.srcObject = stream;
    await video.play().catch(() => {});
    laadStatus = m => { if (m.status && /load|initializ/i.test(m.status)) zeg('Scanner laden' + (m.progress ? ` ${Math.round(m.progress * 100)}%` : '')); };
    zeg('Scanner laden');
    const w = await Promise.race([haalWerker(), klaar.then(() => null)]);
    if (!w || !actief) { opruimen(); return uitkomst; }
    laadStatus = null;
    zeg('Zoeken naar setcode en nummer');

    const gezien = new Map();
    const start = Date.now();
    let poging = 0, gevonden = null, beeld = null;
    while (actief && !gevonden) {
      if (video.readyState < 2 || !video.videoWidth) { await slaap(150); continue; }
      const kv = kaderInVideo(video, kader);
      const omkeren = poging % 3 === 2; // af en toe omgekeerd, voor witte tekst op full art
      const c = knip(video, kv, ONDER, 1600, omkeren);
      poging++;
      await w.setParameters({ tessedit_pageseg_mode: '11', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/' });
      const { data } = await w.recognize(c);
      if (!actief) break;
      // Eerst Engelse sets (zoals altijd). Alleen als daar geen setcode in staat: Japanse/Chinese codes (SV2a).
      let r = C.leesOnderrand(data.text, enSets);
      if (!r?.code && azieSets.length) { const a = C.leesOnderrand(data.text, azieSets); if (a?.code) r = a; }
      if (r) {
        const n = (gezien.get(r.label) || 0) + 1;
        gezien.set(r.label, n);
        zeg(`Gelezen: ${r.label}`);
        // Twee keer hetzelfde lezen, zodat een verkeerd gelezen cijfer niet meteen doorgaat.
        if (n >= 2) { gevonden = r; beeld = kv; }
      } else if (Date.now() - start > 12000) {
        zeg('Lukt nog niet. Kaart dichterbij, rechter of meer licht. Of kies Zelf zoeken.');
      }
    }
    if (!gevonden) { opruimen(); return uitkomst; }
    // Naam bovenaan lezen, helpt kiezen als meerdere sets hetzelfde totaal hebben.
    zeg(`Gelezen: ${gevonden.label}. Naam lezen`);
    let naamTekst = '';
    try {
      await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '' });
      naamTekst = (await w.recognize(knip(video, beeld, BOVEN, 1200, false))).data.text || '';
      if (C.norm(naamTekst).replace(/[^a-z]/g, '').length < 3) naamTekst += ' ' + ((await w.recognize(knip(video, beeld, BOVEN, 1200, true))).data.text || '');
    } catch (e) { console.warn('naam', e); }
    opruimen();
    return { ...gevonden, naamTekst: naamTekst.trim() };
  } catch (e) {
    opruimen();
    throw e;
  }
}
