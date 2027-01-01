'use strict';
/* ===== Scanner un produit =====
   Scan.open({title, recents, onProduct}) : ouvre la caméra, lit le code-barres,
   cherche le produit et rend une fiche normalisée (voir normalise()).
   - Lecture : détecteur du téléphone s'il existe (Android), sinon zxing en
     WebAssembly (iPhone), chargé à la demande depuis assets/lib/.
   - Produit : Open Food Facts (base libre, licence ODbL). Seul le numéro du
     code-barres est envoyé, rien d'autre.
   - Fiabilité : clé de contrôle du code vérifiée, même code lu 2 fois de suite,
     et cohérence des valeurs testée (doutes[]) avant de les proposer.        */
(function(){
const API = 'https://world.openfoodfacts.org/api/v2/product/';
const FIELDS = 'code,product_name,product_name_fr,generic_name_fr,brands,quantity,product_quantity,product_quantity_unit,serving_quantity,nutriments,categories_tags,nutrition_data_per,data_quality_warnings_tags,image_front_small_url';
const nrm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const num = x => { const n = typeof x === 'string' ? parseFloat(x.replace(',', '.')) : x; return Number.isFinite(n) ? n : null; };

/* clé de contrôle EAN-13, EAN-8, UPC-A : élimine les erreurs de lecture ou de frappe */
function codeValide(c){
  if(!/^(\d{8}|\d{12}|\d{13})$/.test(c)) return false;
  const d = [...c].map(Number), key = d.pop();
  const s = d.reverse().reduce((a, x, i)=>a + x * (i % 2 ? 1 : 3), 0);
  return (10 - s % 10) % 10 === key;
}
const canon = c => c.length === 12 ? '0' + c : c;

/* ---- nature du produit : d'après ses catégories, sinon son nom ----
   [catégories, nom, icône, rôle] — rôle : feculent | proteine | autre. 1re règle qui colle. */
const NATURES = [
  [/en:(pizzas|sandwiches|soups|pasta-dishes|rice-dishes|stuffed-pastas|microwave-meals|prepared-salads|meals-with)/, /pizza|lasagne|ravioli/, '🍱', 'autre'],
  [/en:(peanut-butters)/, /cacahuete|peanut/, '🥜', 'autre'],
  [/en:(protein-powders|whey)/, /\bwhey\b/, '💪', 'autre'],
  [/en:(protein-bars|cereal-bars|bars)\b/, /\bbarre/, '🍫', 'autre'],
  [/en:(skyrs|yogurts|fromages-blancs|fermented-milk-products)/, /skyr|yaourt|fromage blanc/, '🥣', 'autre'],
  [/en:(oat-flakes|rolled-oats|flours)/, /flocons? d.avoine|farine/, '🌾', 'autre'],
  [/en:(breakfast-cereals|mueslis)/, /muesli|granola/, '🥣', 'autre'],
  [/en:(crisps|chips|salty-snacks|biscuits|cakes|chocolates|candies|desserts|sweet-spreads|ice-creams)/, /chips|biscuit|chocolat|gateau/, '🍫', 'autre'],
  [/en:(olive-oils|vegetable-oils|oils)\b/, /^huile/, '🫒', 'autre'],
  [/en:honeys/, /^miel/, '🍯', 'autre'],
  [/en:(sauces|condiments)/, /sauce|ketchup|pesto/, '🍅', 'autre'],
  [/en:(milks|plant-based-milk-alternatives)\b/, /^lait\b/, '🥛', 'autre'],
  [/en:cheeses/, /fromage/, '🧀', 'autre'],
  [/en:butters/, /^beurre/, '🧈', 'autre'],
  [/en:beverages\b/, /boisson|\bjus\b|soda/, '🥤', 'autre'],
  [/en:(tofu|meat-alternatives|meat-analogues|tempeh|seitan)/, /tofu|vegetal|happyvore/, '🌱', 'proteine'],
  [/en:(chicken|poultr|turkey)/, /poulet|dinde/, '🍗', 'proteine'],
  [/en:(fishes|seafood|salmons|tunas|canned-fishes)/, /saumon|salmon|\bthon\b|sardine|cabillaud|poisson/, '🐟', 'proteine'],
  [/en:(hams|pork|sausages)/, /jambon|porc|lardon/, '🥓', 'proteine'],
  [/en:(beef|ground-meats|ground-beef|meats)/, /steak|boeuf|viande/, '🥩', 'proteine'],
  [/en:eggs/, /oeuf/, '🥚', 'proteine'],
  [/en:gnocchi/, /gnocchi/, '🥔', 'feculent'],
  [/en:(pastas|noodles)\b/, /\bpates?\b|linguin|spaghet|penne|tagliatel|coquillet|nouille/, '🍝', 'feculent'],
  [/en:(rices|basmati-rices)\b/, /\briz\b/, '🍚', 'feculent'],
  [/en:(quinoa|couscous|bulgur|semolina|wheat-semolinas|polenta|cereal-semolinas|cereal-grains)/, /quinoa|couscous|semoule|boulgour|bulgur|\bble\b/, '🥘', 'feculent'],
  [/en:(legumes|pulses|lentils|chickpeas|beans|canned-legumes)\b/, /lentille|pois chiche|haricots? rouge/, '🫘', 'feculent'],
  [/en:(potatoes|potato-preparations|mashed-potatoes|fries)/, /pomme de terre|puree|frites/, '🥔', 'feculent'],
  [/en:(breads|wraps|tortillas)/, /\bpain\b|wrap|tortilla/, '🍞', 'feculent']
];
function nature(p){
  const tags = (p.tags || []).join(' '), n = nrm(p.nom);
  const a = NATURES.find(r=>r[0].test(tags)), b = NATURES.find(r=>r[1].test(n)), r = a || b;
  // « filet de saumon » rangé dans les pains : fiche mélangée (codes réutilisés par un magasin)
  const melange = !!(a && b && a[3] !== b[3] && a[3] !== 'autre' && b[3] !== 'autre' && b[2] !== '🫘');
  if(r) return {emo:r[2], role:r[3], ...(melange ? {melange} : {})};
  return {emo:null, role:'autre'};
}
/* cru → cuit, pour les pâtes et le riz SECS seulement (mêmes rapports CIQUAL que repas.js) */
function cuisson(p){
  if(!(p.kcal >= 300)) return null;
  const t = nrm(p.nom) + ' ' + (p.tags || []).join(' '), complet = /complet|integral|whole/.test(t);
  if(p.emo === '🍝') return complet ? 2.76 : 2.67;
  if(p.emo === '🍚') return complet ? 2.22 : /basmati|thai|jasmin/.test(t) ? 3.02 : 2.43;
  return null;
}

/* ---- valeurs douteuses : le calcul des kcal doit retomber sur l'étiquette ---- */
const kcalDe = p => 4*p.prot + 4*p.gluc + 9*p.lip + 2*(p.fib || 0);
const proche = (a, b, tol, pct) => Math.abs(a - b) <= Math.max(tol, b * pct);
/* kcal habituelles pour 100 g, pour les familles où l'écart ne laisse pas de doute
   (repère les valeurs « par portion » saisies dans la colonne « pour 100 g ») */
const PLAGES = {'🥜':[450,720], '🌾':[300,420], '🫒':[780,905], '🍞':[190,480], '🍯':[270,350], '🥛':[10,250],
  '🍝':[90,400], '🍚':[90,420], '🥩':[60,420], '🍗':[60,350], '🐟':[50,350], '🥓':[70,500]};
/* deux mesures indépendantes sur trois (kJ et nutriments) donnent la même valeur
   et pas les kcal : ce sont les kcal qui sont mal saisies, on les recalcule */
function repare(p){
  if([p.kcal, p.prot, p.gluc, p.lip].some(x=>x === null) || !(p.kj > 0)) return;
  const k = p.kj / 4.184;
  if(!proche(p.kcal, k, 12, 0.08) && proche(kcalDe(p), k, 10, 0.05)){ p.avant = Math.round(p.kcal); p.kcal = Math.round(k); }
}
/* 'sur' : kcal et nutriments se recoupent de près · 'moyen' : rien d'anormal, mais pas tout vérifiable */
function fiabilite(p){
  if(p.kcal === null || p.prot === null || p.doutes.length) return null;
  return p.gluc !== null && p.lip !== null && proche(kcalDe(p), p.kcal, 12, 0.08) ? 'sur' : 'moyen';
}
function doutes(p){
  const D = [];
  if(p.kcal === null || p.prot === null) return D;
  if(p.kcal > 905 || p.prot > 100 || (p.prot + (p.gluc || 0) + (p.lip || 0)) > 106) D.push('des valeurs sont impossibles pour 100 g');
  else if(p.gluc !== null && p.lip !== null){
    const calc = kcalDe(p);
    // polyols et alcool font baisser ou monter le total : tolérance large
    if(Math.abs(calc - p.kcal) > Math.max(25, p.kcal * 0.18)) D.push('les kcal ne collent pas avec les protéines, glucides et lipides');
  }
  // kJ à part : sans importance si les kcal et les nutriments se recoupent déjà
  const recoupe = p.gluc !== null && p.lip !== null && proche(kcalDe(p), p.kcal, 12, 0.08);
  if(!recoupe && p.kj > 0 && p.kcal > 0 && Math.abs(p.kj / 4.184 - p.kcal) > Math.max(12, p.kcal * 0.1)) D.push('les kJ et les kcal ne correspondent pas');
  const sec = /en:(biscuits|crackers|rusks|crispbreads|puffed-cereal-cakes|breakfast-cereals|chocolates|crisps|nuts)\b/.test((p.tags || []).join(' ')) && !/en:(beverages|desserts|spreads)\b/.test((p.tags || []).join(' '));
  const pl = sec ? [250, 720] : PLAGES[p.emo], alerte = (p.alertes || []).some(t=>/very-(low|high)-for-category-energy$/.test(t));
  if(!D.length && p.kcal > 0 && ((pl && (p.kcal < pl[0] || p.kcal > pl[1])) || alerte)) D.push(Math.round(p.kcal) + ' kcal, c’est inhabituel pour ce type de produit (souvent une valeur par portion)');
  if(!D.length && ((p.role === 'proteine' && p.gluc > 30) || p.melange)) D.push('le nom et les valeurs n’ont pas l’air de parler du même produit');
  return D;
}

function normalise(code, o){
  const n = o.nutriments || {};
  const kj = num(n['energy-kj_100g']);
  let kcal = num(n['energy-kcal_100g']);
  if(kcal === null && kj !== null) kcal = Math.round(kj / 4.184);
  const marque = String(o.brands || '').split(',')[0].trim();
  let nom = String(o.product_name_fr || o.product_name || o.generic_name_fr || '').replace(/\s+/g, ' ').trim();
  nom = nom.replace(/\\/g, '').replace(/\s*[-–,]?\s*(format \w+ )?\d+([.,]\d+)?\s?(k?g|m?l|cl)\b\.?$/i, '').trim();   // « … 500G »
  // « Marque - Nom » et « Nom Marque » : la marque est affichée à part
  if(marque && nrm(nom).startsWith(nrm(marque)) && nom.length > marque.length + 3) nom = nom.slice(marque.length).replace(/^[\s\-–:,]+/, '');
  if(nom && nom === nom.toUpperCase()) nom = nom.toLowerCase();
  nom = nom.charAt(0).toUpperCase() + nom.slice(1);
  const unite = nrm(o.product_quantity_unit), qte = nrm(o.quantity);
  const p = {
    code, nom: nom || marque || 'Produit', marque, tags:o.categories_tags || [],
    kcal, kj, prot:num(n.proteins_100g), gluc:num(n.carbohydrates_100g), lip:num(n.fat_100g), fib:num(n.fiber_100g),
    liquide: unite ? /^(ml|cl|l)$/.test(unite) : /\d\s?(ml|cl|l|litres?)\b/.test(qte),
    portion: num(o.serving_quantity), paquet: num(o.product_quantity), img: /^https:\/\/images\.openfoodfacts\.org\//.test(o.image_front_small_url || '') ? o.image_front_small_url : null,
    src:'off', alertes:o.data_quality_warnings_tags || []
  };
  Object.assign(p, nature(p));
  repare(p);
  p.cuisson = cuisson(p);
  p.doutes = doutes(p);
  p.fiab = fiabilite(p);
  delete p.tags; delete p.kj; delete p.alertes; delete p.melange;
  return p;
}

/* → {etat:'ok', produit} | {etat:'inconnu'} | {etat:'reseau'} */
async function cherche(code){
  for(let essai = 0; essai < 2; essai++){
    const ctl = new AbortController(), t = setTimeout(()=>ctl.abort(), 9000);
    try{
      const r = await fetch(API + code + '.json?fields=' + FIELDS, {signal:ctl.signal});
      if(r.status === 404) return {etat:'inconnu'};
      if(!r.ok) throw new Error('http ' + r.status);
      const j = await r.json();
      if(!j.product || j.status === 0) return {etat:'inconnu'};
      return {etat:'ok', produit:normalise(code, j.product)};
    }catch(e){ if(essai) return {etat:'reseau'}; await new Promise(f=>setTimeout(f, 500)); }
    finally{ clearTimeout(t); }
  }
}

/* ---- détecteur ---- */
const FORMATS = ['ean_13', 'ean_8', 'upc_a'];
let libP = null;
function zxing(){
  if(libP) return libP;
  libP = new Promise((ok, ko)=>{
    const s = document.createElement('script');
    s.src = 'assets/lib/barcode.js'; s.onload = ok;
    s.onerror = ()=>{ s.remove(); ko(new Error('lecteur')); };
    document.head.appendChild(s);
  }).then(async ()=>{
    const A = window.BarcodeDetectionAPI, base = new URL('assets/lib/', document.baseURI).href;
    await A.prepareZXingModule({overrides:{locateFile:(f, pre)=>/\.wasm$/.test(f) ? base + 'zxing_reader.wasm' : pre + f}, fireImmediately:true});
    return new A.BarcodeDetector({formats:FORMATS});
  });
  libP.catch(()=>{ libP = null; });           // un échec réseau ne bloque pas l'essai suivant
  return libP;
}
async function natif(){
  try{
    if(!('BarcodeDetector' in window)) return null;
    const f = await window.BarcodeDetector.getSupportedFormats();
    return f.includes('ean_13') ? new window.BarcodeDetector({formats:FORMATS.filter(x=>f.includes(x))}) : null;
  }catch(e){ return null; }
}
const codeDe = L => { const b = (L || []).find(x=>codeValide(x.rawValue)); return b ? canon(b.rawValue) : null; };

/* photo : toute l'image, puis réduite (un code très grand ou très fin se lit mieux à une autre échelle) */
async function litPhoto(file){
  const img = await createImageBitmap(file), det = await zxing();
  for(const max of [1600, 900, 2600]){
    const k = Math.min(1, max / Math.max(img.width, img.height));
    for(const tour of [0, 90]){
      const w = Math.round(img.width * k), h = Math.round(img.height * k), c = document.createElement('canvas');
      c.width = tour ? h : w; c.height = tour ? w : h;
      const x = c.getContext('2d');
      if(tour){ x.translate(h, 0); x.rotate(Math.PI / 2); }
      x.drawImage(img, 0, 0, w, h);
      const code = codeDe(await det.detect(c));
      if(code) return code;
    }
  }
  return null;
}

/* ---- fenêtre ---- */
function open(opts){
  const bg = document.createElement('div');
  bg.className = 'scan';
  bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-label', 'Scanner un produit');
  bg.innerHTML = `
    <video playsinline muted autoplay></video>
    <div class="scan-top"><b>${esc(opts.title || 'Scanne le code-barres')}</b><button data-x aria-label="Fermer">✕</button></div>
    <div class="scan-cadre" aria-hidden="true"><i></i></div>
    <div class="scan-bas">
      <div class="scan-msg" role="status">Ouverture de la caméra…</div>
      <div class="scan-rec"></div>
      <form class="scan-code" hidden><input inputmode="numeric" autocomplete="off" maxlength="13" placeholder="Chiffres sous le code-barres" aria-label="Chiffres sous le code-barres"><button class="btn primary">OK</button></form>
      <div class="scan-act">
        <button data-torche hidden>🔦 Lampe</button>
        <label>📸 Photo<input type="file" accept="image/*" capture="environment" hidden></label>
        <button data-taper>⌨️ Taper le code</button>
      </div>
    </div>`;
  document.body.appendChild(bg);
  const $ = s => bg.querySelector(s), video = $('video'), msg = $('.scan-msg');
  let flux = null, fini = false, occupe = false, dernier = null;
  const dit = (t, cls)=>{ msg.textContent = t; msg.className = 'scan-msg ' + (cls || ''); };
  const coupe = ()=>{ if(flux){ flux.getTracks().forEach(t=>t.stop()); flux = null; } };
  const ferme = ()=>{ fini = true; coupe(); bg.remove(); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey); };
  const onKey = e=>{ if(e.key === 'Escape') ferme(); };
  const onVis = ()=>{ if(document.hidden) coupe(); else if(!fini && !flux && !occupe) camera(); };
  document.addEventListener('visibilitychange', onVis);
  document.addEventListener('keydown', onKey);
  $('[data-x]').addEventListener('click', ferme);

  const recents = (opts.recents || []).slice(0, 8);
  if(recents.length){
    $('.scan-rec').innerHTML = '<small>Déjà scannés</small><div>' + recents.map((p, i)=>`<button data-r="${i}">${p.emo || '🍽️'} ${esc(p.nom)}</button>`).join('') + '</div>';
    bg.querySelectorAll('[data-r]').forEach(b=>b.addEventListener('click', ()=>trouve(recents[+b.dataset.r].code)));
  }
  function rend(p){ ferme(); opts.onProduct(p); }

  async function trouve(code){
    if(occupe || fini) return;
    occupe = true;
    if(navigator.vibrate) try{ navigator.vibrate(60); }catch(e){}
    bg.classList.add('ok');
    const connu = opts.connu && opts.connu(code);
    if(connu && (connu.fiab || connu.verif || connu.src === 'main')){ rend(connu); return; }
    dit('Code lu ✓ Je cherche le produit…', 'ok');
    const r = await cherche(code);
    if(fini) return;
    if(r.etat === 'ok'){ rend(r.produit); return; }
    if(connu){ rend(connu); return; }             // pas de réseau : la fiche gardée suffit
    if(r.etat === 'inconnu'){ rend({code, nom:'', marque:'', kcal:null, prot:null, gluc:null, lip:null, fib:null, liquide:false, emo:null, role:'autre', doutes:[], src:'main', inconnu:true}); return; }
    bg.classList.remove('ok'); occupe = false; dernier = null;
    dit('Pas de réseau : je n’arrive pas à chercher le produit. Rescanne dans un instant.', 'err');
    if(flux) boucle(); else if(!bg.classList.contains('sans')) camera();      // sans caméra : on garde ce message
  }

  let det = null, tourne = false;
  async function boucle(){
    if(tourne) return;
    tourne = true;
    const c = document.createElement('canvas'), x = c.getContext('2d', {willReadFrequently:true});
    const debut = Date.now(); let aide = false;
    while(!fini && !occupe && flux){
      if(video.readyState >= 2 && video.videoWidth){
        // bande centrale de l'image, là où est le cadre
        const W = video.videoWidth, H = video.videoHeight, h = Math.round(Math.min(H, Math.max(W * 0.8, H * 0.5)));
        c.width = W; c.height = h;
        x.drawImage(video, 0, (H - h) / 2, W, h, 0, 0, W, h);
        try{
          const code = codeDe(await det.detect(c));
          if(code){
            if(dernier && dernier.code === code && Date.now() - dernier.t < 1500){ tourne = false; trouve(code); return; }
            dernier = {code, t:Date.now()};
          }
        }catch(e){ try{ det = await zxing(); }catch(e2){ dit('Le lecteur n’a pas pu se charger. Tape le code à la main.', 'err'); break; } }
      }
      if(!aide && Date.now() - debut > 7000){ aide = true; dit('Recule un peu et garde le code bien à plat. Sinon : 📸 Photo ou ⌨️.'); }
      await new Promise(f=>setTimeout(f, 90));
    }
    tourne = false;
  }
  async function camera(){
    try{
      if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('indispo');
      const pret = natif().then(d=>d || zxing());
      pret.catch(()=>{});
      const f = await navigator.mediaDevices.getUserMedia({audio:false, video:{facingMode:{ideal:'environment'}, width:{ideal:1920}, height:{ideal:1080}}});
      if(fini || flux){ f.getTracks().forEach(t=>t.stop()); return; }
      flux = f; video.srcObject = f;
      await video.play().catch(()=>{});
      const tr = f.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {};
      // petit zoom : le téléphone reste assez loin pour faire la mise au point
      if(cap.zoom && cap.zoom.max >= cap.zoom.min * 2) tr.applyConstraints({advanced:[{zoom:cap.zoom.min * 2}]}).catch(()=>{});
      if(cap.focusMode && cap.focusMode.includes('continuous')) tr.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
      if(cap.torch){
        const b = $('[data-torche]'); let on = false; b.hidden = false;
        b.onclick = ()=>{ on = !on; tr.applyConstraints({advanced:[{torch:on}]}).catch(()=>{}); b.classList.toggle('on', on); };
      }
      det = await pret;
      dit('Mets le code-barres dans le cadre');
      bg.classList.add('live');
      boucle();
    }catch(e){
      if(fini) return;
      coupe();
      bg.classList.add('sans');
      dit(e && e.name === 'NotAllowedError'
        ? 'La caméra est bloquée. Autorise-la dans les réglages du navigateur, ou utilise 📸 Photo.'
        : e && e.message === 'lecteur' ? 'Le lecteur n’a pas pu se charger (réseau ?). Tape le code à la main.'
        : 'Pas de caméra ici. Prends une 📸 Photo du code-barres, ou tape le code.', 'err');
      if(e && e.message === 'lecteur') montreSaisie();
    }
  }
  function montreSaisie(){ $('.scan-code').hidden = false; $('.scan-code input').focus(); }
  $('[data-taper]').addEventListener('click', montreSaisie);
  $('.scan-code').addEventListener('submit', e=>{
    e.preventDefault();
    const v = $('.scan-code input').value.replace(/\D/g, '');
    if(!codeValide(v)){ dit('Ce numéro n’est pas bon : vérifie les chiffres (13 en général, 8 parfois).', 'err'); return; }
    trouve(canon(v));
  });
  $('.scan-act input').addEventListener('change', async e=>{
    const f = e.target.files[0]; e.target.value = '';
    if(!f) return;
    dit('Lecture de la photo…');
    let code = null;
    try{ code = await litPhoto(f); }catch(err){}
    if(fini || occupe) return;
    if(code) trouve(code); else dit('Je ne vois pas de code-barres net sur la photo. Réessaie de plus près, bien à plat, ou tape le code.', 'err');
  });
  camera();
  return ferme;
}

window.Scan = {open, cherche, normalise, codeValide, doutes, nature, cuisson};
})();
