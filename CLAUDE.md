# PullDistrict admin-app

Administratie voor PullDistrict VOF (Tom en Tim): Pokémon TCG singles en sealed, verkoop op beurzen.
Live op https://pulldistrict.github.io/admin

## Werkwijze
- Nederlands, kort en direct. Geen em dashes.
- Per fase eerst uitleggen en wachten op akkoord van Tom.
- Wat Tom zelf moet doen (Supabase, SQL, instellingen) stap voor stap uitleggen.
- Niets pushen zonder akkoord.
- Dit is een publieke repo: geen e-mailadressen, geen SQL-bestanden, geen sleutels. Alleen de publishable key in config.js mag erin.

## Techniek
- PWA zonder build: index.html, style.css, app.js (schermen en acties), calc.js (rekenfuncties zonder schermcode), pdf.js (pdf's zonder library), config.js, sw.js.
- Supabase (free), nieuwe tabellen/kolommen krijgen geen automatische grants: altijd `grant ... to authenticated` meegeven. Tabellen leden, items, transacties, kosten, beurzen, ritten, tellingen, documenten, instellingen (sleutel, waarde).
- Boekingen via RPC's: boek_inkoop, boek_verkoop, boek_trade, boek_afboeking, annuleer_transactie.
- SQL draait Tom zelf in de Supabase SQL Editor. SQL komt niet in de repo.
- Kaartgegevens via TCGdex API (alleen voor kaartgegevens, niet voor prijzen).
- Sets: vaste lijst in sets.js (alle Engelse sets met code, aantal, releasedatum), gemaakt met `node tools/sets-update.mjs <checkout van tcgdex/cards-database> > sets.js`. Sets die nieuwer zijn dan sets.js komen uit de API (/sets) erbij. Bij een nieuwe set: sets.js opnieuw maken.
- Japans en Chinees (versie 1.14): sets.js bevat ook 218 Japanse (JP), 111 Chinees traditionele (TW) en 57 Chinees vereenvoudigde (CN) sets uit data-asia van tcgdex. Id is "taal/tcgdex-id" (bijv. ja/SV2a), code = tcgdex-id; set_code van een item is dat id, taal komt uit de set. Kaarten via api.tcgdex.net/v2/ja|zh-tw|zh-cn. Bron heeft geen Engelse kaartnamen: namen.js (tools/namen-update.mjs) vertaalt Pokémon-namen via het dex-nummer (C.engelseNaam), trainers blijven in het Japans/Chinees. CN heeft nog geen kaarten, TW niets na mei 2025, JP wisselend met plaatjes. Zonder kaarten: Handmatig toevoegen vult set, code en taal in. Totaal (125/197) zoekt alleen in Engelse sets. Scanner probeert eerst Engelse codes, daarna Aziatische.
- Kaart zoeken: herkent setcode (OBF), setnaam en nummer/totaal (125/197). Met een gekozen set (zoekscherm of Meer > Alle sets) worden de kaarten van die set geladen en lokaal gefilterd; de set blijft staan voor de volgende kaart.
- Kaartscanner (versie 1.10): knop "Scan kaart met camera" bij Inkoop en Trade, scan.js. OCR met tesseract.js 7 (core 7, eng best_int), zelf gehost in lib/ocr (geen CDN, werkt ook met slechte wifi; eerste keer ca 7 MB laden). Leest de onderrand (setcode + nummer/totaal, C.leesOnderrand) en de naam bovenaan (C.naamScore). Pas door als twee keer hetzelfde is gelezen. Kandidaten = sets met die code, anders sets met dat totaal; één kaart over: direct naar invullen. Na "Opslaan en volgende" gaat de scanner weer open. Oude sets zonder setcode: kiezen uit kaarten met hetzelfde nummer en totaal.
- Kas en bunq (versie 1.12): Tom vult ze zelf in (Meer > Kas en bunq invullen), opgeslagen in instellingen.saldo_correctie als {handmatig, kas, bunq, datum}. Boekingen veranderen dit niet.
- Voorraad zoeken (versie 1.13): zoekveld zoekt ook op setcode en notitie (bijv. "inkoop voorlopig"). Setfilter met eerst de sets die op voorraad zijn, daarna alle sets uit sets.js.
- Beursagenda (versie 1.15): syncBeurzen in app.js haalt bij openen (max eens per 10 min) https://pulldistrict.nl/beurzen.json op (bestand in de repo PullDistrict/PullDistrict) en zet nieuwe beurzen in de tabel. Vast id (uuid versie 8 uit datum en plaats, C.beursId) voorkomt dubbele. Matchen op datum plus plaats of naam (C.vergelijkAgenda). De app wist nooit: verplaatst of verdwenen geeft een melding bij Meer > Beurzen, Tom kiest daar datum overnemen of verbergen (instellingen.beurzen_verborgen, lijst van id's). Agenda bijhouden doet Tom op de site.
- Bij een release: VERSIE in app.js ophogen en CACHE in sw.js ophogen.

## Btw-regels
- Margeregeling per stuk, geen globalisatie. Btw = (verkoop - inkoop) x 21/121, verlies telt als 0 en wordt niet verrekend.
- Items met btw-factuur (btw_regime 'btw'): btw = verkoop x 21/121, inkoop_btw is voorbelasting.
- Trades tellen als verkoop.
- Kosten: btw alleen terug als die op de factuur op naam van PullDistrict staat (rubriek 5b).
- Benzine: niet als kosten of btw invoeren, alleen 0,25 euro per km (2026) aftrek inkomstenbelasting.
- KOR: vanaf instelling kor_vanaf rekent de app geen btw en geen voorbelasting meer.

## Fases
- Fase 1: klaar (voorraad, inkoop, trade, verkoop, kosten, beurzen, kasboek).
- Fase 2a: kwartaaloverzicht btw, rubriek 1a en 5b (Meer > Btw-kwartaal).
- Fase 2b: jaaroverzicht (Meer > Jaaroverzicht, C.jaarOverzicht; km gaan af van het deel van wie reed; omzet, kostprijs, marge, kosten per categorie, km, resultaat, voorraad 31-12 tegen inkoopwaarde, helft per vennoot).
- Fase 2c: kilometers (Meer > Kilometers). Tabel ritten (wie = e-mail van lid, status actief/geannuleerd, niet wissen). Tarief per jaar in instellingen.km_tarief, bijv. {"2026": 0.25}. Alleen wie met eigen auto rijdt registreert km.
- Fase 2d: bonnen en facturen bij kosten (versie 1.5). Private bucket `bonnen`, pad jaar/uuid.jpg|pdf in kosten.bon_pad. Foto's worden in de browser verkleind tot max 200 KB JPEG, PDF tot 2 MB ongewijzigd. Geen update/delete-policies: bonnen blijven 7 jaar bewaard, een nieuwe bon komt ernaast. Tonen via signed URL (1 uur).
- Fase 3a: backup (versie 1.6). Meer > Alles exporteren haalt alle tabellen vers op en levert een zip met CSV's (puntkomma, decimale komma, voor Excel NL). Zip en CSV zonder library in calc.js (C.csv, C.zip). Bonfoto's zitten niet in de export.
- Fase 3d: Meer > Inzicht (versie 1.7, C.inzicht). Marge per soort, per set en per beurs (marge min beurskosten), ligtijd van inkoop tot verkoop, voorraad per leeftijd en winkeldochters (> 60/90/180 dagen). Alleen eigen inkoop- en verkoopprijzen: geen TCGdex-prijzen, Tom prijst op de laagste Cardmarket-prijs.
- Fase 3b: voorraadtelling (Meer > Voorraadtelling, versie 1.8). Tabel tellingen (item_ids snapshot bij start, gevonden jsonb, resultaat jsonb bij afronden als bewijs, afboek_tx). Vinken via RPC telling_vink (samenvoegen, dus twee telefoons tegelijk). Ontbrekend gaat in één boek_afboeking. Afgeronde tellingen zijn niet meer te wijzigen (update-policy alleen bij status open). C.tellingStand in calc.js.
- Fase 3c: documenten (versie 1.11). Inkoopverklaring met handtekening (vinger op canvas) bij inkoop en trade: opent vanzelf na boeken vanaf de grens (instellingen.inkoopverklaring_grens, 500), en kan altijd via de transactie. Verplicht: naam en adres verkoper, gelezen-vinkje, handtekening. Pdf via pdf.js (A4, Helvetica, handtekening als JPEG), private bucket `documenten` (pad jaar/uuid.pdf), gegevens in tabel documenten (alleen select en insert, niet wijzigen of wissen). Transacties toont inkopen vanaf de grens zonder verklaring. Verkoopbon voor de klant bij verkoop en trade: steeds opnieuw gemaakt uit de transactie, niet bewaard; tekst margeregeling, of KOR-vrijstelling vanaf kor_vanaf. Bedrijfsadres en e-mail voor documenten in Instellingen (instellingen.bedrijf).
