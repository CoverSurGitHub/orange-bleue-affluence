/* ===== Section Repas : bibliothèque de plats + compteur du jour =====
   Un seul écran : jauges d'objectif en haut, catégories (Repas/Collations…)
   contenant des plats préparés. Un tap sur ➕ = je l'ai mangé (compteur ×N).
   Les valeurs sont FIGÉES au moment du tap : modifier une recette ensuite
   ne réécrit pas l'historique des jours passés.                            */
'use strict';
(function(){

let cal = null;
let day = null;             // jour affiché
let CIQUAL = null;
let ciqualPromise = null;

/* ---- utilitaires nutrition ---- */
const kcalOf = it => it.kcal100 * it.qty / 100;
const protOf = it => it.prot100 * it.qty / 100;
const r0 = x => Math.round(x);
const r1 = x => Math.round(x*10)/10;
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();

let EAU_PAR_NOM = null;      // nom exact CIQUAL → eau (g/100 g), null si non renseignée
function loadCiqual(){
  if(CIQUAL) return Promise.resolve(CIQUAL);
  if(!ciqualPromise){
    ciqualPromise = fetch('data/ciqual.min.json').then(r=>{
      if(!r.ok) throw new Error('HTTP '+r.status);
      return r.json();
    }).then(j=>{
      CIQUAL=j;
      // colonne 5 = eau_g (base enrichie) ; absente sur une ancienne version du fichier
      EAU_PAR_NOM = Object.create(null);
      for(const f of j.foods) if(typeof f[5] === 'number') EAU_PAR_NOM[f[0]] = f[5];
      return j;
    }).catch(e=>{ ciqualPromise=null; throw e; });
  }
  return ciqualPromise;
}

/* ===== Eau apportée par les aliments =====
   Teneur officielle CIQUAL (constituant 400, g/100 g ≈ ml, densité 1).
   - eau100 est mémorisé sur les ingrédients ajoutés depuis la refonte ;
   - pour les recettes plus anciennes, on retrouve la valeur par le nom exact ;
   - sans donnée officielle : 0 (jamais d'estimation inventée).
   Le mode 'drinks' ne retient que les ingrédients liquides (cas du smoothie). */
function eau100Of(it){
  if(typeof it.eau100 === 'number') return it.eau100;
  if(EAU_PAR_NOM && typeof EAU_PAR_NOM[it.nom] === 'number') return EAU_PAR_NOM[it.nom];
  return null;
}
function waterOfItem(it, mode){
  if(mode === 'off') return 0;
  if(mode === 'drinks' && !liquidInfo(it.nom)) return 0;
  const e100 = eau100Of(it);
  if(e100 === null) return 0;
  return e100 * it.qty / 100;                 // qty en g → g d'eau ≈ ml
}
function waterOfItems(items, mode){
  return (items||[]).reduce((s,it)=>s + waterOfItem(it, mode), 0);
}
/* ingrédients liquides sans teneur officielle : signalés à l'utilisateur */
function itemsSansEau(items, mode){
  if(mode === 'off') return [];
  return (items||[]).filter(it=>(mode==='all' || liquidInfo(it.nom)) && eau100Of(it) === null);
}

function searchFoods(q){
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if(!terms.length) return [];
  const match = name => { const n=norm(name); return terms.every(t=>n.includes(t)); };
  const out = [];
  for(const f of Store.data.foods){
    if(f.deleted || !match(f.nom + ' ' + (f.marque || ''))) continue;
    out.push({type:'perso', nom:f.nom + (f.marque ? ' · ' + f.marque : ''), kcal100:f.kcal, prot100:f.prot, defQty:100, scan:f.code ? f : null});
  }
  if(CIQUAL){
    for(const f of CIQUAL.foods){
      if(!match(f[0])) continue;
      out.push({type:'ciqual', nom:f[0], kcal100:f[1], prot100:f[2]??0,
                eau100: typeof f[5]==='number' ? f[5] : undefined, defQty:100});
      if(out.length>60) break;
    }
  }
  out.sort((a,b)=>a.nom.length-b.nom.length);
  return out.slice(0,30);
}

function recipeTotals(rec){
  let kcal=0, prot=0, weight=0;
  for(const it of rec.items){ kcal+=kcalOf(it); prot+=protOf(it); weight+=it.qty; }
  return {kcal, prot, weight};
}

/* ===== Repas modulables (« formules ») =====
   Un plat = une partie fixe (rec.base) + des choix (rec.slots : Féculent, Protéine…).
   Chaque choix a plusieurs options ; sur l'écran Repas, un tap en sélectionne une,
   un 2ᵉ tap sur l'option déjà choisie règle sa quantité.
   Équivalence : un choix « ≈ mêmes kcal » ou « ≈ mêmes prot » garde une valeur
   cible (slot.target). Chaque option non « fixe » prend la quantité qui donne
   cette valeur (ex : 180 g de pâtes crues → 172 g de riz cru, même kcal).
   rec.items reste TOUJOURS la composition actuelle (base + options choisies) :
   totaux, eau, export IA et synchro marchent sans traitement particulier. */
const isFormule = r => !!r && r.kind === 'formule' && Array.isArray(r.slots);
function selOpt(s){ return s.options.find(o=>o.id===s.sel) || s.options[0] || null; }
const matches = s => s.match === 'kcal' || s.match === 'prot';
function slotVal(s, it){ return s.match==='kcal' ? kcalOf(it) : s.match==='prot' ? protOf(it) : 0; }
function per100Of(s, it){ return s.match==='kcal' ? it.kcal100 : s.match==='prot' ? it.prot100 : 0; }
function clearQty(it){
  delete it.units; delete it.unitG; delete it.unitOne; delete it.unitMany; delete it.unitLabel; delete it.unitEmo;
  delete it.ml; delete it.density;
}
/* pose une quantité en grammes en respectant le mode de saisie de l'option */
function setGrams(it, g){
  if(it.unitG){ const n = Math.max(1, Math.round(g / it.unitG)); it.units = n; it.qty = n * it.unitG; }
  else if(it.ml && it.density){ const ml = Math.max(1, Math.round(g / it.density)); it.ml = ml; it.qty = ml * it.density; }
  else it.qty = Math.max(1, Math.round(g));
}
function applyTarget(s){
  if(!matches(s)) return;
  if(!(s.target > 0)){
    const o = selOpt(s);
    if(o && !o.fixe && slotVal(s, o) > 0) s.target = slotVal(s, o);
    else { const ref = s.options.find(x=>!x.fixe && slotVal(s, x) > 0); if(ref) s.target = slotVal(s, ref); }
  }
  if(!(s.target > 0)) return;
  for(const o of s.options){
    if(o.fixe) continue;
    const p = per100Of(s, o);
    if(p > 0) setGrams(o, s.target / p * 100);
  }
}
/* rec.fit (« 🎯 Caler sur le budget ») :
   1. le 1er choix « ≈ mêmes kcal » (le féculent) prend la quantité qui amène
      le plat au budget de son bloc, bornée par slot.min / slot.max (en kcal :
      100 à 200 g de pâtes crues dans le pack, voir setFitBounds) ;
   2. si la protéine choisie est si calorique que le féculent au minimum ne
      suffit pas (2 steaks végétaux, 4 œufs au plat…), sa portion baisse d'un
      cran à la fois, sans faire passer le plat sous FIT_PROT_MIN g de
      protéines. Seulement pour une option recalculée depuis slot.target à
      chaque passage (jamais une quantité fixe) : rien n'est donc enregistré,
      revenir au poulet rend sa portion.                                     */
const FIT_PROT_MIN = 25;
const fitCut = new WeakSet();          // plats dont la protéine a été réduite par le calage
function fitSlotOf(rec){ return rec.fit ? rec.slots.find(s=>s.match==='kcal') || null : null; }
function fitProtSlotOf(rec){ const f = fitSlotOf(rec); return f ? rec.slots.find(s=>s !== f && s.match==='prot') || null : null; }
/* bornes du calage : 100 à 200 g de pâtes crues (≈ 265 à 535 g cuites),
   exprimées en kcal pour valoir aussi pour le riz et les gnocchis */
function setFitBounds(s){
  const pates = s && s.options.find(o=>/pates/.test(norm(o.label || o.nom)));
  if(pates){ s.min = 100 * pates.kcal100 / 100; s.max = 200 * pates.kcal100 / 100; }
}
function syncFormule(rec){
  const fit = fitSlotOf(rec);
  for(const s of rec.slots){
    if(!s.options.some(o=>o.id===s.sel)) s.sel = s.options[0] ? s.options[0].id : null;
    if(s !== fit) applyTarget(s);
  }
  fitCut.delete(rec);
  if(fit){
    setFitBounds(fit);                 // bornes toujours à jour (anciens plats : 150 g)
    const B = blockBudget(rec.cat);
    if(B){
      const others = k => (rec.base||[]).reduce((a,it)=>a + it[k] * it.qty / 100, 0)
        + rec.slots.reduce((a,s)=>{ if(s === fit) return a; const o = selOpt(s); return o ? a + o[k] * o.qty / 100 : a; }, 0);
      // étape 2 : protéine trop calorique → portion réduite d'un cran à la fois
      const ps = fitProtSlotOf(rec), po = ps && selOpt(ps), fo = selOpt(fit);
      if(po && !po.fixe && po.qty > 0 && fit.min > 0 && fo && fo.kcal100 > 0){
        const fProtMin = fit.min / fo.kcal100 * fo.prot100;           // protéines du féculent au minimum
        for(let i = 0; i < 40 && B - others('kcal100') < fit.min; i++){
          const prev = {qty:po.qty, units:po.units};
          if(po.unitG){ if(po.units <= 1) break; po.units--; po.qty = po.units * po.unitG; }
          else if(!po.ml){ if(po.qty <= 50) break; po.qty = Math.max(50, Math.ceil(po.qty / 10) * 10 - 10); }
          else break;
          if(others('prot100') + fProtMin < FIT_PROT_MIN){ Object.assign(po, prev); break; }
          fitCut.add(rec);
        }
      }
      let t = B - others('kcal100');
      if(fit.min > 0) t = Math.max(t, fit.min);
      if(fit.max > 0) t = Math.min(t, fit.max);
      if(t > 0) fit.target = t;
    }
    applyTarget(fit);
  }
  rec.items = [...(rec.base||[]), ...rec.slots.map(selOpt).filter(o=>o && o.qty > 0)]
    .map(it=>JSON.parse(JSON.stringify(it)));
}
/* produit scanné : « Linguine- Pâtes alimentaires… » → « Linguine » */
function optLabel(o){ return o ? (o.code && o.label ? o.label.replace(/(\S{4,})\s*[-–:]\s.*$/, '$1') : o.label || o.nom.split(',')[0].slice(0, 22)) : ''; }
function qtyShort(o){
  if(!o || !(o.qty > 0)) return '';
  if(o.unitLabel) return '×' + o.units;
  if(o.ml) return r0(o.ml) + ' ml';
  return r0(o.qty) + ' g';
}
/* identifiant de la combinaison choisie : deux portions de la même combinaison
   s'additionnent (×2), deux combinaisons différentes restent deux lignes */
function variantKey(rec){
  return rec.slots.map(s=>{ const o = selOpt(s); return s.id + '=' + (o ? o.id + '@' + r0(o.qty) : '-'); }).join('|');
}
function variantLabel(rec){
  return rec.slots.map(s=>{ const o = selOpt(s); return o && o.qty > 0 ? optLabel(o) : ''; }).filter(Boolean).join(' + ');
}

/* ---- aliments comptés à l'unité (exception : les œufs) ----
   Poids comestibles moyens (œuf moyen sans coquille ~50 g, jaune ~17 g, blanc ~33 g). */
/* Poids comestibles moyens indicatifs (fruit moyen, sans peau/noyau) —
   modifiables au cas par cas en tapant des grammes (ex : « 160g »). */
const UNIT_FRUITS = [
  [/\bbanane/,               'banane','bananes','de bananes',110,'🍌'],
  [/\bpomme\b/,              'pomme','pommes','de pommes',150,'🍎'],
  [/\bpoire\b/,              'poire','poires','de poires',140,'🍐'],
  [/\borange\b/,             'orange','oranges',"d'oranges",130,'🍊'],
  [/clementine|mandarine/,   'clémentine','clémentines','de clémentines',50,'🍊'],
  [/\bkiwi/,                 'kiwi','kiwis','de kiwis',75,'🥝'],
  [/\bpeche\b/,              'pêche','pêches','de pêches',130,'🍑'],
  [/nectarine|brugnon/,      'nectarine','nectarines','de nectarines',130,'🍑'],
  [/\babricot/,              'abricot','abricots',"d'abricots",45,'🍑'],
  [/\bprune\b/,              'prune','prunes','de prunes',30,'🍇'],
  [/\bfraise/,               'fraise','fraises','de fraises',12,'🍓'],
  [/\bcerise\b/,             'cerise','cerises','de cerises',8,'🍒'],
  [/\btomate\b/,             'tomate','tomates','de tomates',120,'🍅'],
  [/\bavocat/,               'avocat','avocats',"d'avocats",140,'🥑'],
  [/\bdatte/,                'datte','dattes','de dattes',8,'🌴'],
  [/\bfigue/,                'figue','figues','de figues',50,'🍇'],
  [/\bmangue/,               'mangue','mangues','de mangues',200,'🥭'],
];
// produits dérivés à laisser en grammes/ml (jus, compotes, gâteaux, séchés…)
const UNIT_EXCLUDE = /jus|boisson|nectar|sirop|compote|confiture|puree|tarte|gateau|cake|yaourt|sorbet|glace|sech|chips|farine|poudre|coulis|liqueur|eau.de.vie|\bvin\b|muffin|biscuit|pomme de terre|pommes de terre/;

function unitInfo(nom){
  const n = ' ' + norm(nom) + ' ';
  if(/(oeuf|œuf)/.test(n)){
    if(/jaune/.test(n)) return {one:"jaune d'œuf", many:"jaunes d'œuf", de:"de jaunes d'œuf", g:17, emo:'🥚', defN:3};
    if(/blanc/.test(n)) return {one:"blanc d'œuf", many:"blancs d'œuf", de:"de blancs d'œuf", g:33, emo:'🥚', defN:3};
    return {one:'œuf', many:'œufs', de:"d'œufs", g:50, emo:'🥚', defN:3};
  }
  if(UNIT_EXCLUDE.test(n)) return null;
  for(const [re,one,many,de,g,emo] of UNIT_FRUITS){
    if(re.test(n)) return {one, many, de, g, emo, defN:1};
  }
  return null;
}

/* ---- liquides : saisie en ml, convertis en g via la densité ----
   (la table CIQUAL est exprimée pour 100 g). Densités usuelles :
   lait ~1,03 g/ml · huile ~0,92 · sirop ~1,32 · autres boissons ~1,00.
   Exclusions : poudres et concentrés (solides ou densité atypique). */
function liquidInfo(nom){
  const n = ' ' + norm(nom) + ' ';
  if(/poudre|concentre|lyophilis/.test(n)) return null;
  const LIQ = /\blait\b|\bboisson|\bjus\b|\bjus,|soda|\bcola\b|\beau\b|\bcafe\b|\bthe\b|infusion|tisane|\bhuile\b|vinaigre|\bsirop\b|\bbiere\b|\bvin\b|\bcidre\b|smoothie|\bnectar\b|limonade|creme liquide|chicoree|cappuccino|chocolat chaud|yaourt a boire|milkshake|cocktail|champagne|\bkefir\b|\bsoupe\b|\bpotage\b|\bbouillon\b/;
  if(!LIQ.test(n)) return null;
  let d = 1.0;
  if(/\bhuile\b/.test(n)) d = 0.92;
  else if(/\bsirop\b/.test(n)) d = 1.32;
  else if(/\blait\b|cappuccino|chocolat chaud|yaourt a boire|milkshake|\bkefir\b/.test(n)) d = 1.03;
  return {density: d};
}
function askQty(nom, prev){
  // unité connue par le nom (œufs, fruits) ou mémorisée sur l'aliment (ex : 1 steak = 100 g)
  const u = unitInfo(nom) || (prev && prev.unitG && prev.unitOne
    ? {one:prev.unitOne, many:prev.unitMany||prev.unitOne+'s', de:'de '+(prev.unitMany||prev.unitOne+'s'), g:prev.unitG, emo:prev.unitEmo||'🍽️', defN:prev.units||1}
    : null);
  if(u){
    const v = prompt(`Nombre ${u.de} — ${nom}\n(1 ${u.one} ≈ ${u.g} g · ou tape des grammes, ex : 160g)`, (prev && prev.units) ?? u.defN);
    if(v===null) return null;
    const s = String(v).trim().replace(',','.');
    if(/g\s*$/i.test(s)){
      const g = parseFloat(s);
      if(!Number.isFinite(g)||g<=0){ alert('Quantité invalide.'); return null; }
      return {qty:g};
    }
    const n = parseFloat(s);
    if(!Number.isFinite(n)||n<=0||n>50){ alert('Nombre invalide.'); return null; }
    return {qty:n*u.g, units:n, unitG:u.g, unitOne:u.one, unitMany:u.many, unitLabel:u.one, unitEmo:u.emo};
  }
  const L = liquidInfo(nom);
  if(L){
    const v = prompt(`Quantité en ml — ${nom}\n(ou tape des grammes, ex : 100g)`, (prev && prev.ml) ?? 250);
    if(v===null) return null;
    const s = String(v).trim().replace(',','.');
    if(/g\s*$/i.test(s)){
      const g = parseFloat(s);
      if(!Number.isFinite(g)||g<=0){ alert('Quantité invalide.'); return null; }
      return {qty:g};
    }
    const ml = parseFloat(s);
    if(!Number.isFinite(ml)||ml<=0){ alert('Quantité invalide.'); return null; }
    return {qty: ml*L.density, ml, density:L.density};
  }
  const v = prompt(`Quantité en grammes de « ${nom} » :`, (prev && r0(prev.qty)) ?? 100);
  if(v===null) return null;
  const g = parseFloat(String(v).replace(',','.'));
  if(!Number.isFinite(g)||g<=0){ alert('Quantité invalide.'); return null; }
  return {qty:g};
}
function qtyChip(it){
  if(it.unitLabel){
    const lbl = it.units>1 ? (it.unitMany || it.unitLabel+'s') : (it.unitOne || it.unitLabel);
    return `${it.unitEmo||'🥚'} ${it.units} ${esc(lbl)} (${r0(it.qty)} g) ✎`;
  }
  if(it.ml) return `🥛 ${r0(it.ml)} ml${r0(it.ml)!==r0(it.qty)?' ('+r0(it.qty)+' g)':''} ✎`;
  return `⚖ ${r0(it.qty)} g ✎`;
}
/* texte court de quantité (extras du jour) */
function qtyText(e){
  if(e.unitLabel){ const lbl = e.units>1 ? (e.unitMany||e.unitLabel+'s') : (e.unitOne||e.unitLabel); return `${e.units} ${lbl}`; }
  if(e.ml) return `${r0(e.ml)} ml`;
  return `${r0(e.qty)} g`;
}

/* ---- journée : liste de ce qui a été mangé ---- */
function ensureDay(k){
  const j = Store.data.journal[k];
  if(!j || !Array.isArray(j.eaten)){
    Store.data.journal[k] = {eaten: [], updatedAt: nowIso()};
  }
  return Store.data.journal[k];
}
function touchDay(){ Store.data.journal[day].updatedAt = nowIso(); Store.save(); }
function dayTotals(j){
  let kcal=0, prot=0;
  for(const e of j.eaten){ kcal += e.kcal * e.count; prot += e.prot * e.count; }
  return {kcal, prot};
}
/* ⚠️ Toujours re-résoudre depuis le store au moment de l'action : une synchro
   peut avoir remplacé les objets entre l'affichage et le clic. */
async function bumpRecipe(recipeId, delta, entryId){
  // La base porte la teneur en eau : on l'attend avant de compter, puis on
  // re-résout TOUT depuis le store (une synchro a pu passer pendant l'attente).
  if(delta > 0 && !CIQUAL && window.Water.mode() !== 'off'){
    try{ await loadCiqual(); }catch(e){}
  }
  const j = ensureDay(day);
  const rec = Store.data.recipes.find(r=>r.id===recipeId);
  if(!rec) return;
  const formule = isFormule(rec);
  if(formule) syncFormule(rec);
  const key = formule ? variantKey(rec) : null;
  let e;
  if(delta > 0) e = j.eaten.find(x=>x.type==='recipe' && x.recipeId===rec.id && (x.variant||null)===key);
  else if(entryId) e = j.eaten.find(x=>x.id===entryId);                 // portion précise (bouton ↩︎)
  else { const mine = j.eaten.filter(x=>x.type==='recipe' && x.recipeId===rec.id); e = mine[mine.length-1]; }  // sinon la dernière
  if(!e && delta>0){
    const t = recipeTotals(rec);                       // snapshot au moment du tap
    const vl = formule ? variantLabel(rec) : '';
    // l'eau est figée elle aussi : modifier la recette ensuite ne réécrit pas le passé
    e = {id:uid(), type:'recipe', recipeId:rec.id, nom: vl ? rec.nom + ' · ' + vl : rec.nom, kcal:t.kcal, prot:t.prot,
         eauMl: Math.round(waterOfItems(rec.items, window.Water.mode())), count:0,
         ...(formule ? {variant:key, vlabel:vl} : {})};
    j.eaten.push(e);
  }
  if(!e) return;
  e.count += delta;
  const left = e.count;

  // --- eau liée : une entrée d'hydratation par portion ---
  let eauMsg = '';
  const mode = window.Water.mode();
  if(delta > 0 && mode !== 'off'){
    // recalcul si la portion précédente datait d'un autre mode (ou d'avant la fonctionnalité)
    const ml = Math.round(waterOfItems(rec.items, mode));
    if(ml > 0){
      window.Water.addFromMeal(day, e.id, ml, rec.nom, '🍽️');
      eauMsg = ' · 💧 +' + ml + ' ml';
    }
  } else if(delta < 0){
    const rendu = left <= 0 ? window.Water.removeAll(day, e.id) : window.Water.removeOne(day, e.id);
    if(rendu > 0) eauMsg = ' · 💧 −' + rendu + ' ml';
  }

  if(e.count<=0) j.eaten = j.eaten.filter(x=>x!==e);
  if(delta > 0) setBlockSel(rec.cat, rec.id);           // ce bloc reprendra ce plat la prochaine fois
  touchDay(); render();
  window.Water.refresh();
  const tot = dayTotals(ensureDay(day));
  const eid = e.id;
  if(delta > 0) toast('✅ ' + esc(e.nom) + (left > 1 ? ' ×' + left : '') + ' — ' + Math.round(tot.kcal) + ' kcal aujourd\'hui' + eauMsg,
                      {action:{label:'Annuler', fn:()=>bumpRecipe(recipeId, -1, eid)}, ms:4500});
  else toast((left > 0 ? '➖ ' + esc(e.nom) + ' ×' + left : '➖ ' + esc(e.nom) + ' retiré') + eauMsg);
}

/* ---- recherche + quantité (pour ingrédients et extras) ---- */
function foodPicker(title, onPick, prevFor){
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `
    <div class="modal">
      <h3>${esc(title)}</h3>
      <div class="foodsearch">
        <input type="search" id="fpQ" placeholder="Rechercher (ex : riz cuit, poulet…)" autocomplete="off">
        <div class="fs-res" id="fpRes" style="display:none"></div>
      </div>
      <div id="fpStatus" class="small muted" style="margin-top:8px">Base CIQUAL (ANSES) : chargement…</div>
      <div class="actions">
        <button class="btn" id="fpScan">📷 Scanner</button>
        <button class="btn" id="fpNew">+ Aliment perso</button>
        <button class="btn" id="fpCancel">Annuler</button>
      </div>
    </div>`;
  document.body.appendChild(bg);
  const close = ()=>bg.remove();
  bg.addEventListener('click', e=>{ if(e.target===bg) close(); });
  bg.querySelector('#fpCancel').addEventListener('click', close);
  const q = bg.querySelector('#fpQ'), res = bg.querySelector('#fpRes'), status = bg.querySelector('#fpStatus');

  loadCiqual().then(c=>{ status.textContent = `Base CIQUAL 2020 (ANSES) : ${c.foods.length} aliments · + tes aliments perso`; runSearch(); })
              .catch(()=>{ status.textContent = '⚠️ Base CIQUAL indisponible hors-ligne — recherche limitée à tes aliments perso.'; });

  function runSearch(){
    const list = searchFoods(q.value);
    if(!q.value.trim() || !list.length){ res.style.display='none'; return; }
    res.innerHTML = list.map((f,i)=>`
      <div class="fs-item" data-i="${i}">
        <div>${f.scan ? '📷 ' : f.type==='perso' ? '⭐ ' : ''}${esc(f.nom)}</div>
        <div class="sub">${r0(f.kcal100)} kcal · ${r1(f.prot100)} g prot <span class="muted">/100 g</span></div>
      </div>`).join('');
    res.style.display='block';
    res.querySelectorAll('.fs-item').forEach(el=>el.addEventListener('click', ()=>{
      const f = list[+el.dataset.i];
      if(f.scan){ choisitScan(f.scan); return; }
      const a = askQty(f.nom, prevFor ? prevFor(f) : null);
      if(!a) return;
      onPick({id:uid(), nom:f.nom, kcal100:f.kcal100, prot100:f.prot100,
              ...(typeof f.eau100 === 'number' ? {eau100:f.eau100} : {}), ...a});
      close();
    }));
  }
  q.addEventListener('input', runSearch);
  q.focus();
  // produit scanné : sa fiche remplace la question « combien de grammes ? »
  const choisitScan = p=>{
    const eq = prevFor ? prevFor({nom:p.nom, kcal100:p.kcal, prot100:p.prot}) : null;
    close(); ficheProduit(p, {pick:onPick, g:eq && eq.qty});
  };
  bg.querySelector('#fpScan').addEventListener('click', ()=>ouvreScan(choisitScan));

  bg.querySelector('#fpNew').addEventListener('click', ()=>{
    const nom = prompt('Nom de l\'aliment :'); if(!nom) return;
    const kcal = parseFloat(String(prompt('kcal pour 100 g :')||'').replace(',','.'));
    const prot = parseFloat(String(prompt('Protéines (g) pour 100 g :')||'').replace(',','.'));
    if(!Number.isFinite(kcal)||!Number.isFinite(prot)||kcal<0||prot<0){ alert('Valeurs invalides.'); return; }
    Store.data.foods.push({id:uid(), nom:nom.trim(), kcal, prot, updatedAt:nowIso()});
    Store.save();
    q.value = nom; runSearch();
  });
}

/* ---- éditeur de plat (recette) ---- */
function editRecipe(id, presetCat){
  // On édite une COPIE : une synchro peut remplacer les objets du store pendant
  // que la fenêtre est ouverte. À l'enregistrement, on réécrit par identifiant.
  const src = id ? Store.data.recipes.find(r=>r.id===id) : null;
  let rec = src ? JSON.parse(JSON.stringify(src))
               : {id:uid(), nom:'', cat:presetCat||null, items:[], updatedAt:nowIso()};
  const isNew = !id;
  const bg = document.createElement('div');
  bg.className='modal-bg';
  document.body.appendChild(bg);
  const close = ()=>bg.remove();

  function draw(){
    const t = recipeTotals(rec);
    const wMode = window.Water.mode();
    const wMl = waterOfItems(rec.items, wMode);
    const sansEau = itemsSansEau(rec.items, wMode);
    bg.innerHTML = `
      <div class="modal">
        <h3>${isNew?'Nouveau plat':'Modifier le plat'}</h3>
        <div class="fieldrow">
          <div class="field" style="flex:2"><label>Nom</label><input type="text" id="rcNom" value="${esc(rec.nom)}" placeholder="Pâtes bolognaises"></div>
          <div class="field"><label>Catégorie</label>
            <select id="rcCat">${Store.data.mealCats.map(c=>`<option value="${c.id}" ${rec.cat===c.id?'selected':''}>${esc(c.nom)}</option>`).join('')}</select>
          </div>
        </div>
        <div class="list">
          ${rec.items.map(it=>`
            <div class="li-row">
              <div class="grow" data-q="${it.id}"><div class="name">${esc(it.nom)}</div>
                <span class="chip">${qtyChip(it)}</span></div>
              <div class="val">${r0(kcalOf(it))} <small>kcal</small><br><span class="small" style="font-weight:400">${r1(protOf(it))} g prot</span></div>
              <button class="li-x" data-x="${it.id}">✕</button>
            </div>`).join('')}
        </div>
        <button class="btn" id="rcAdd" style="width:100%;margin-top:8px">+ Ingrédient</button>
        <div class="tiles" style="margin-top:10px">
          <div class="tile"><div class="v">${r0(t.kcal)}</div><div class="l">kcal</div></div>
          <div class="tile"><div class="v">${r1(t.prot)}</div><div class="l">g prot</div></div>
          <div class="tile"><div class="v">${r0(t.weight)}</div><div class="l">g au total</div></div>
          ${wMode!=='off' ? `<div class="tile"><div class="v">${r0(wMl)}</div><div class="l">ml d'eau 💧</div></div>` : ''}
        </div>
        ${sansEau.length ? `<div class="small muted" style="margin-top:6px">💧 Sans teneur en eau officielle (comptés 0) :
          ${sansEau.map(i=>esc(i.nom)).join(', ')}</div>` : ''}
        <div class="actions">
          <button class="btn primary" id="rcSave">Enregistrer</button>
          ${!isNew?'<button class="btn danger" id="rcDel">🗑</button>':''}
          <button class="btn" id="rcCancel">Annuler</button>
        </div>
      </div>`;
    bg.querySelector('#rcNom').addEventListener('input', e=>rec.nom=e.target.value);
    bg.querySelector('#rcCat').addEventListener('change', e=>rec.cat=e.target.value);
    bg.querySelector('#rcAdd').addEventListener('click', ()=>{
      foodPicker('Ajouter un ingrédient', item=>{ rec.items.push(item); draw(); });
    });
    bg.querySelectorAll('[data-x]').forEach(b=>b.addEventListener('click', ()=>{ rec.items=rec.items.filter(i=>i.id!==b.dataset.x); draw(); }));
    bg.querySelectorAll('[data-q]').forEach(d=>d.addEventListener('click', ()=>{
      const it = rec.items.find(i=>i.id===d.dataset.q);
      const a = askQty(it.nom, it);
      if(!a) return;
      // remplace toutes les infos de quantité (unités / ml / grammes)
      clearQty(it);
      Object.assign(it, a);
      draw();
    }));
    bg.querySelector('#rcSave').addEventListener('click', ()=>{
      if(!rec.nom.trim()){ alert('Donne un nom au plat.'); return; }
      if(!rec.items.length){ alert('Ajoute au moins un ingrédient.'); return; }
      if(!rec.cat) rec.cat = Store.data.mealCats[0].id;
      rec.updatedAt = nowIso();
      // réécriture par identifiant dans le store VIVANT (et non via la référence gardée)
      const list = Store.data.recipes;
      const i = list.findIndex(r=>r.id===rec.id);
      if(i >= 0) list[i] = rec; else list.push(rec);
      // Le jour AFFICHÉ reflète immédiatement les nouvelles valeurs du plat ;
      // les autres jours (historique) restent figés sur leurs valeurs d'époque.
      const j = Store.data.journal[day];
      if(j && Array.isArray(j.eaten)){
        const t = recipeTotals(rec);
        let touched = false;
        for(const e of j.eaten){
          if(e.type==='recipe' && e.recipeId===rec.id){
            e.nom = rec.nom; e.kcal = t.kcal; e.prot = t.prot; touched = true;
          }
        }
        if(touched) j.updatedAt = nowIso();
      }
      Store.save(); close(); render();
    });
    const del = bg.querySelector('#rcDel');
    if(del) del.addEventListener('click', ()=>{
      if(!confirm(`Supprimer « ${rec.nom} » de ta bibliothèque ?\n(Les jours où tu l'as mangé gardent leurs valeurs.)`)) return;
      const live = Store.data.recipes.find(r=>r.id===rec.id);
      if(live){ live.deleted = true; live.updatedAt = nowIso(); }
      Store.save(); close(); render();
    });
    bg.querySelector('#rcCancel').addEventListener('click', close);
  }
  bg.addEventListener('click', e=>{ if(e.target===bg) close(); });
  draw();
}

/* ---- éditeur de repas modulable ---- */
const MATCH_LBL = {kcal:'≈ mêmes kcal', prot:'≈ mêmes protéines', none:'quantités libres'};
function editFormule(id, presetCat){
  const src = id ? Store.data.recipes.find(r=>r.id===id) : null;
  const rec = src ? JSON.parse(JSON.stringify(src)) : {
    id:uid(), kind:'formule', nom:'', cat:presetCat||null, base:[], items:[], updatedAt:nowIso(),
    slots:[ {id:uid(), nom:'Féculent', match:'kcal', target:null, sel:null, options:[]},
            {id:uid(), nom:'Protéine', match:'prot', target:null, sel:null, options:[]} ]
  };
  rec.base = rec.base || [];
  const isNew = !id;
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  document.body.appendChild(bg);
  const close = ()=>bg.remove();
  const slotOf = sid => rec.slots.find(s=>s.id===sid);
  const pair = v => { const [sid, oid] = v.split('|'); const s = slotOf(sid); return [s, s && s.options.find(o=>o.id===oid)]; };

  function itemRow(it, attrQ, attrX){
    return `<div class="li-row">
      <div class="grow" ${attrQ}><div class="name">${esc(it.nom)}</div><span class="chip">${qtyChip(it)}</span></div>
      <div class="val">${r0(kcalOf(it))} <small>kcal</small><br><span class="small" style="font-weight:400">${r1(protOf(it))} g prot</span></div>
      <button class="li-x" ${attrX} aria-label="Retirer">✕</button></div>`;
  }

  function draw(){
    syncFormule(rec);
    const t = recipeTotals(rec);
    const wMode = window.Water.mode();
    bg.innerHTML = `
      <div class="modal">
        <h3>${isNew ? 'Nouveau repas modulable' : 'Modifier le repas modulable'}</h3>
        <div class="fieldrow">
          <div class="field" style="flex:2"><label>Nom</label><input type="text" id="fmNom" value="${esc(rec.nom)}" placeholder="Gamelle midi"></div>
          <div class="field"><label>Catégorie</label>
            <select id="fmCat">${Store.data.mealCats.map(c=>`<option value="${c.id}" ${rec.cat===c.id?'selected':''}>${esc(c.nom)}</option>`).join('')}</select></div>
        </div>
        <div class="small muted" style="margin:-2px 2px 10px;line-height:1.45">Une partie fixe + des choix. Sur l'écran Repas : un tap sur une option la choisit, un 2ᵉ tap règle sa quantité.
          Un choix « ≈ mêmes kcal » recalcule les grammes de chaque option pour garder les mêmes calories (📌 = quantité fixe, pas recalculée).</div>

        <h4 style="margin:6px 0">Toujours dans le plat</h4>
        <div class="list">${rec.base.map(it=>itemRow(it, `data-bq="${it.id}"`, `data-bx="${it.id}"`)).join('') ||
          '<div class="small muted" style="padding:4px 2px">Rien (ex : sauce, huile…)</div>'}</div>
        <button class="btn" id="fmBaseAdd" style="width:100%;margin-top:6px">+ Ingrédient fixe</button>

        ${rec.slots.map(s=>`
          <div style="background:var(--card2);border:var(--card-brd);border-radius:var(--r-m);padding:10px;margin-top:12px">
            <div class="fieldrow" style="align-items:flex-end">
              <div class="field" style="flex:1.3;margin:0"><label>Choix</label><input type="text" data-sn="${s.id}" value="${esc(s.nom)}"></div>
              <div class="field" style="flex:1;margin:0"><label>Équivalence</label>
                <select data-sm="${s.id}">${Object.keys(MATCH_LBL).map(k=>`<option value="${k}" ${s.match===k?'selected':''}>${MATCH_LBL[k]}</option>`).join('')}</select></div>
              <button class="li-x" data-sdel="${s.id}" title="Supprimer ce choix" aria-label="Supprimer le choix ${esc(s.nom)}">🗑</button>
            </div>
            <div class="list" style="margin-top:8px">
              ${s.options.map(o=>`
                <div class="li-row ${o.id===s.sel?'sel':''}">
                  <button class="li-x" data-osel="${s.id}|${o.id}" aria-label="Choisir ${esc(optLabel(o))} par défaut">${o.id===s.sel?'◉':'○'}</button>
                  <div class="grow" data-oq="${s.id}|${o.id}"><div class="name">${esc(optLabel(o))}</div>
                    <div class="sub">${esc(o.nom)}</div>
                    ${o.qty>0 || o.kcal100>0 ? `<span class="chip">${qtyChip(o)}</span>` : ''}</div>
                  <div class="val">${r0(kcalOf(o))} <small>kcal</small><br><span class="small" style="font-weight:400">${r1(protOf(o))} g prot</span></div>
                  ${matches(s) ? `<button class="li-x" data-ofix="${s.id}|${o.id}" title="${o.fixe?'Quantité fixe — toucher pour la recalculer':'Quantité recalculée — toucher pour la fixer'}" aria-label="${o.fixe?'Quantité fixe':'Quantité recalculée'}">${o.fixe?'📌':'⚖️'}</button>` : ''}
                  <button class="li-x" data-ox="${s.id}|${o.id}" aria-label="Retirer ${esc(optLabel(o))}">✕</button>
                </div>`).join('') || '<div class="small muted" style="padding:4px 2px">Aucune option pour l\'instant.</div>'}
            </div>
            <div style="display:flex;gap:6px;margin-top:6px">
              <button class="btn" data-oadd="${s.id}" style="flex:2">+ Option</button>
              <button class="btn" data-onone="${s.id}" style="flex:1" title="Option sans rien (ex : crêpes nature)">+ « Rien »</button>
            </div>
          </div>`).join('')}
        <button class="btn" id="fmSlotAdd" style="width:100%;margin-top:10px">+ Choix (ex : Sauce, Garniture)</button>
        ${rec.slots.some(s=>s.match==='kcal') ? `<label class="small" style="display:flex;gap:10px;align-items:center;margin-top:12px;line-height:1.4">
          <input type="checkbox" id="fmFit" ${rec.fit ? 'checked' : ''} style="width:22px;height:22px;min-height:0;flex:none">
          🎯 Ajuster tout seul le choix « ≈ mêmes kcal » pour que le plat tombe sur le budget de son bloc</label>` : ''}

        <div class="small muted" style="margin:12px 2px 4px">Composition choisie : ${esc(variantLabel(rec) || '—')}</div>
        <div class="tiles">
          <div class="tile"><div class="v">${r0(t.kcal)}</div><div class="l">kcal</div></div>
          <div class="tile"><div class="v">${r1(t.prot)}</div><div class="l">g prot</div></div>
          ${wMode!=='off' ? `<div class="tile"><div class="v">${r0(waterOfItems(rec.items, wMode))}</div><div class="l">ml d'eau 💧</div></div>` : ''}
        </div>
        <div class="actions">
          <button class="btn primary" id="fmSave">Enregistrer</button>
          ${!isNew ? '<button class="btn danger" id="fmDel">🗑</button>' : ''}
          <button class="btn" id="fmCancel">Annuler</button>
        </div>
      </div>`;

    bg.querySelector('#fmNom').addEventListener('input', e=>rec.nom = e.target.value);
    bg.querySelector('#fmCat').addEventListener('change', e=>rec.cat = e.target.value);
    bg.querySelector('#fmBaseAdd').addEventListener('click', ()=>foodPicker('Ingrédient fixe', it=>{ rec.base.push(it); draw(); }));
    bg.querySelectorAll('[data-bx]').forEach(b=>b.addEventListener('click', ()=>{ rec.base = rec.base.filter(i=>i.id!==b.dataset.bx); draw(); }));
    bg.querySelectorAll('[data-bq]').forEach(d=>d.addEventListener('click', ()=>{
      const it = rec.base.find(i=>i.id===d.dataset.bq);
      const a = askQty(it.nom, it); if(!a) return;
      clearQty(it); Object.assign(it, a); draw();
    }));
    bg.querySelectorAll('[data-sn]').forEach(i=>i.addEventListener('input', e=>{ slotOf(i.dataset.sn).nom = e.target.value; }));
    bg.querySelectorAll('[data-sm]').forEach(i=>i.addEventListener('change', e=>{
      const s = slotOf(i.dataset.sm); s.match = e.target.value; s.target = null; draw();
    }));
    bg.querySelectorAll('[data-sdel]').forEach(b=>b.addEventListener('click', ()=>{
      const s = slotOf(b.dataset.sdel);
      if(s.options.length && !confirm(`Supprimer le choix « ${s.nom} » et ses ${s.options.length} option(s) ?`)) return;
      rec.slots = rec.slots.filter(x=>x!==s); draw();
    }));
    bg.querySelectorAll('[data-osel]').forEach(b=>b.addEventListener('click', ()=>{
      const [s, o] = pair(b.dataset.osel); s.sel = o.id; draw();
    }));
    bg.querySelectorAll('[data-oq]').forEach(d=>d.addEventListener('click', ()=>{
      const [s, o] = pair(d.dataset.oq);
      if(!(o.kcal100 > 0) && !(o.prot100 > 0)) return;            // option « Rien »
      const a = askQty(o.nom, o); if(!a) return;
      clearQty(o); Object.assign(o, a);
      // régler une option recalculée fixe la nouvelle référence de tout le choix
      if(matches(s) && !o.fixe) s.target = slotVal(s, o);
      draw();
    }));
    bg.querySelectorAll('[data-ofix]').forEach(b=>b.addEventListener('click', ()=>{
      const [s, o] = pair(b.dataset.ofix); o.fixe = !o.fixe; draw();
    }));
    bg.querySelectorAll('[data-ox]').forEach(b=>b.addEventListener('click', ()=>{
      const [s, o] = pair(b.dataset.ox); s.options = s.options.filter(x=>x!==o); draw();
    }));
    bg.querySelectorAll('[data-onone]').forEach(b=>b.addEventListener('click', ()=>{
      const s = slotOf(b.dataset.onone);
      s.options.push({id:uid(), nom:'Rien', label:'Nature', kcal100:0, prot100:0, qty:0, fixe:true});
      if(!s.sel) s.sel = s.options[0].id;
      draw();
    }));
    bg.querySelectorAll('[data-oadd]').forEach(b=>b.addEventListener('click', ()=>{
      const s = slotOf(b.dataset.oadd);
      applyTarget(s);
      // quantité proposée = celle qui donne la même valeur que le choix actuel
      let eqG = null;
      const prevFor = f=>{
        const p = per100Of(s, f);
        if(!matches(s) || !(s.target > 0) || !(p > 0)) return null;
        eqG = s.target / p * 100;
        const u = unitInfo(f.nom), L = liquidInfo(f.nom);
        if(u) return {units: Math.max(1, Math.round(eqG / u.g))};
        if(L) return {ml: Math.round(eqG / L.density)};
        return {qty: eqG};
      };
      foodPicker('Option — ' + (s.nom || 'choix'), it=>{
        const def = it.nom.split(',')[0].slice(0, 22);
        const lbl = prompt('Nom court sur le bouton (ex : Riz, Poulet) :', def);
        it.label = (lbl && lbl.trim()) || def;
        // quantité tapée très différente de la proposition : on la garde telle quelle
        if(eqG && Math.abs(it.qty - eqG) / eqG > 0.08){ it.fixe = true; toast('📌 ' + esc(it.label) + ' : quantité gardée telle quelle (fixe)'); }
        s.options.push(it);
        if(!s.sel) s.sel = it.id;
        draw();
      }, prevFor);
    }));
    const fitBox = bg.querySelector('#fmFit');
    if(fitBox) fitBox.addEventListener('change', e=>{ rec.fit = e.target.checked; draw(); });
    bg.querySelector('#fmSlotAdd').addEventListener('click', ()=>{
      const nom = prompt('Nom du choix (ex : Sauce, Garniture) :'); if(!nom || !nom.trim()) return;
      rec.slots.push({id:uid(), nom:nom.trim(), match:'none', target:null, sel:null, options:[]}); draw();
    });
    bg.querySelector('#fmSave').addEventListener('click', ()=>{
      if(!rec.nom.trim()){ alert('Donne un nom au repas.'); return; }
      const vide = rec.slots.find(s=>!s.options.length);
      if(vide){ alert(`Le choix « ${vide.nom || 'sans nom'} » n'a aucune option : ajoute-en une ou supprime-le.`); return; }
      if(!rec.base.length && !rec.slots.length){ alert('Ajoute au moins un ingrédient ou un choix.'); return; }
      if(!rec.cat) rec.cat = Store.data.mealCats[0].id;
      syncFormule(rec);
      rec.updatedAt = nowIso();
      const list = Store.data.recipes;                    // store VIVANT, réécrit par identifiant
      const i = list.findIndex(r=>r.id===rec.id);
      if(i >= 0) list[i] = rec; else list.push(rec);
      // les portions déjà comptées gardent la composition du moment (valeurs figées)
      Store.save(); close(); render();
    });
    const del = bg.querySelector('#fmDel');
    if(del) del.addEventListener('click', ()=>{
      if(!confirm(`Supprimer « ${rec.nom} » de ta bibliothèque ?\n(Les jours où tu l'as mangé gardent leurs valeurs.)`)) return;
      const live = Store.data.recipes.find(r=>r.id===rec.id);
      if(live){ live.deleted = true; live.updatedAt = nowIso(); }
      Store.save(); close(); render();
    });
    bg.querySelector('#fmCancel').addEventListener('click', close);
  }
  bg.addEventListener('click', e=>{ if(e.target===bg) close(); });
  draw();
}

/* ===== Icônes : déduites du nom, jamais saisies ===== */
const EMO_RULES = [
  [/^rien$|^nature|sans whey/, '⚪'], [/whey|proteine en poudre/, '💪'], [/cacahuete|be nuts/, '🥜'],
  [/crepe/, '🥞'], [/gnocchi|pomme de terre|patate|wedges/, '🥔'],
  [/pates|linguin|tagliatel|penne|coquillet|spaghet|nouille/, '🍝'], [/\briz\b/, '🍚'],
  [/tenders|nugget/, '🍤'], [/happyvore|vegetal|soja|tofu/, '🌱'],
  [/poulet|volaille|dinde|gaulois/, '🍗'], [/steak|boeuf|hache/, '🥩'], [/oeuf|œuf/, '🍳'],
  [/saumon|poisson|thon|cabillaud|sardine/, '🐟'], [/porc|jambon|lardon/, '🥓'],
  [/smoothie|milkshake/, '🥤'], [/avoine|flocon|farine/, '🌾'],
  [/skyr|yaourt|fromage blanc|bowl|\bbol\b/, '🥣'], [/croustillant|muesli|granola|cereale/, '🥣'],
  [/\blait\b/, '🥛'],
  [/banane/, '🍌'], [/fraise/, '🍓'], [/pomme\b/, '🍎'], [/pain|tartine/, '🍞'], [/beurre/, '🧈'],
  [/miel/, '🍯'], [/sucre/, '🍬'], [/huile/, '🫒'], [/sauce|arrabbiata|tomate/, '🍅'],
  [/legume|brocoli|haricot|salade/, '🥦'], [/chocolat|choco/, '🍫'], [/amande|noix|noisette/, '🌰'],
  [/fromage/, '🧀'], [/\beau\b/, '💧']
];
function emoFor(txt){ const n = ' ' + norm(txt) + ' '; for(const [re, e] of EMO_RULES) if(re.test(n.trim())) return e; return '🍽️'; }
const LEAD_EMO = /^(\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u;
function recEmo(rec){
  const m = rec.nom.match(LEAD_EMO);
  if(m) return m[1];
  return emoFor(rec.nom);
}
function recName(rec){ return rec.nom.replace(LEAD_EMO, '') || rec.nom; }
function optEmo(o){ return o.emo || emoFor((o.label || '') + ' ' + o.nom); }
/* nom court lisible : libellé choisi, sinon nom usuel, sinon début du nom CIQUAL */
const SHORT_RULES = [
  [/cacahuete|be nuts/, 'Beurre de cacahuète'], [/avoine/, 'Avoine'], [/^lait/, 'Lait'], [/pain de mie,? complet/, 'Pain de mie complet'], [/pain de mie/, 'Pain de mie'],
  [/^beurre/, 'Beurre'], [/banane/, 'Banane'], [/^miel/, 'Miel'], [/skyr/, 'Skyr'], [/croustillant/, 'Croustillant'],
  [/arrabbiata/, 'Sauce arrabbiata'], [/huile d.olive/, 'Huile d’olive'], [/^farine/, 'Farine'], [/^oeuf/, 'Œufs'],
  [/^whey/, 'Whey'], [/muesli/, 'Muesli'], [/amande/, 'Amandes']
];
function shortNom(it){
  if(it.label) return it.label;
  const n = norm(it.nom);
  for(const [re, l] of SHORT_RULES) if(re.test(n)) return l;
  return it.nom.split(/,| — /)[0];
}
function qtyLong(o){
  if(o.unitLabel){ const l = o.units > 1 ? (o.unitMany || o.unitLabel + 's') : (o.unitOne || o.unitLabel); return o.units + ' ' + l; }
  if(o.ml) return r0(o.ml) + ' ml';
  return r0(o.qty) + ' g';
}

/* ===== Poids cru ⇄ cuit (affichage seulement : les calculs restent en cru) =====
   Rapport poids cuit / poids cru tiré de la table CIQUAL 2020 (ANSES) :
   - féculents, par les kcal (l'eau absorbée n'apporte pas d'énergie) :
     pâtes 336 → 126 kcal = ×2,67 ; pâtes complètes 353 → 128 = ×2,76 ;
     riz blanc 352 → 145 = ×2,43 ; riz thaï/basmati 353 → 117 = ×3,02 ;
     riz complet 350 → 158 = ×2,22 ;
   - viandes et poisson, par les protéines (elles restent, l'eau part) :
     poulet filet 23,4 → 30,1 g = ×0,78 ; steak haché 21,9 → 25,5 = ×0,86 ;
     porc filet 21,2 → 28,3 = ×0,75 ; saumon 20,5 → 25,5 = ×0,80.
   Gnocchis : quasi identiques cru/cuit (176 / 177 kcal), pas de conversion.
   Seuls les aliments dont le nom dit « cru(e)(s) » sont convertis.            */
const COOK_RULES = [
  [/^pates.*complet/, 2.76], [/^pates/, 2.67],
  [/^riz (thai|basmati)|^riz,? basmati|^riz,? thai/, 3.02], [/^riz complet/, 2.22], [/^riz/, 2.43],
  [/^poulet, filet/, 0.78], [/steak hache/, 0.86], [/^porc, filet/, 0.75], [/^saumon/, 0.80]
];
function cookFactor(it){
  if(!it || it.unitLabel || it.ml) return null;
  if(it.cuisson > 1) return it.cuisson;                 // pâtes ou riz sec scanné (scan.js)
  const n = norm(it.nom || '');
  if(!/\bcrue?s?\b/.test(n)) return null;
  for(const [re, f] of COOK_RULES) if(re.test(n)) return f;
  return null;
}
let vueCuit = localStorage.getItem('ob.vueCuit') === '1';     // préférence de l'appareil
function cuitG(o){ const f = cookFactor(o); return f && o.qty > 0 ? Math.round(o.qty * f / 5) * 5 : null; }
/* quantité courte d'une tuile, selon la vue choisie */
function qtyTile(o){ const c = vueCuit && cuitG(o); return c ? '≈' + c + ' g cuit' : qtyShort(o); }
/* quantité détaillée : « 180 g cru » ou « ≈ 480 g cuit (180 g cru) » */
function qtyView(o){
  const c = cuitG(o);
  if(!c) return '<b>' + qtyLong(o) + '</b>';
  return vueCuit ? '<b>≈ ' + c + ' g cuit</b> <small class="muted">' + r0(o.qty) + ' g cru</small>'
                 : '<b>' + r0(o.qty) + ' g</b> <small class="muted">cru</small>';
}

/* ===== Blocs de la journée =====
   Les catégories deviennent des moments (Matin, Midi…). Un bloc a un budget =
   part (fraction) de la cible du jour : il suit la cible quand elle change.
   Un bloc sans part est un bloc « rattrapage », en plus.
   settings.blockSel mémorise le plat habituel de chaque bloc.              */
function dayTarget(){
  const t = Store.data.tdee;
  const tg = (window.TDEE && t) ? window.TDEE.targets(t) : null;
  return tg ? tg.kcal : null;
}
function blockBudget(catId){
  const c = Store.data.mealCats.find(x=>x.id===catId);
  const T = dayTarget();
  return (c && c.part > 0 && T) ? c.part * T : null;
}
function catIdOf(rec){
  const cats = Store.data.mealCats;
  return cats.some(c=>c.id===rec.cat) ? rec.cat : cats[0].id;
}
function blockRecipes(c){ return Store.data.recipes.filter(r=>!r.deleted && catIdOf(r)===c.id); }
function blockSel(c, recs){
  const m = (Store.data.settings || {}).blockSel || {};
  return recs.find(r=>r.id===m[c.id]) || recs[0] || null;
}
function setBlockSel(catId, recId){
  const st = Store.data.settings || (Store.data.settings = {});
  if(st.blockSel && st.blockSel[catId] === recId) return;
  st.blockSel = Object.assign({}, st.blockSel || {}, {[catId]: recId});
}
/* écart d'un plat à son budget : ±8 % = dans le budget */
function budgetBadge(k, B){
  const d = k - B;
  if(Math.abs(d) <= B * 0.08) return {cls:'ok', txt:'✅', long:'✅ Pile dans ton budget'};
  return d > 0 ? {cls:'over', txt:'+' + r0(d), long:'⬆️ ' + r0(d) + ' kcal au-dessus du budget'}
               : {cls:'under', txt:'−' + r0(-d), long:'⬇️ ' + r0(-d) + ' kcal sous le budget'};
}
/* un ingrédient et la quantité à peser (crue ou cuite, selon la vue choisie) */
function pese(it, nom){ return `<span class="ps">${optEmo(it)} ${esc(nom)} <b>${qtyTile(it)}</b></span>`; }
function comboHtml(rec){
  if(isFormule(rec)){
    // options choisies d'abord, puis les ingrédients fixes les plus caloriques (smoothie : lait, avoine…)
    const parts = rec.slots.map(selOpt).filter(o=>o && o.qty > 0).map(o=>pese(o, optLabel(o)));
    const base = [...(rec.base || [])].sort((a,b)=>kcalOf(b)-kcalOf(a)).map(it=>pese(it, shortNom(it)));
    return [...parts, ...base].join('') || '—';
  }
  return [...rec.items].sort((a,b)=>kcalOf(b)-kcalOf(a)).map(it=>pese(it, shortNom(it))).join('');
}

/* ---- fiche d'un plat : on compose, on voit le budget, on valide ---- */
function openMeal(recId, catId){
  let curId = recId;
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  document.body.appendChild(bg);
  const onStore = ()=>{ if(document.body.contains(bg)) draw(); };
  const close = ()=>{ bg.remove(); document.removeEventListener('storechange', onStore); };
  document.addEventListener('storechange', onStore);
  bg.addEventListener('click', e=>{ if(e.target === bg) close(); });

  const saveRec = rec=>{ rec.updatedAt = nowIso(); Store.save(); };

  function draw(){
    const rec = Store.data.recipes.find(r=>r.id===curId && !r.deleted);
    if(!rec){ close(); return; }
    const cat = Store.data.mealCats.find(c=>c.id===catId) || Store.data.mealCats.find(c=>c.id===catIdOf(rec));
    const formule = isFormule(rec);
    if(formule) syncFormule(rec);
    const B = cat ? blockBudget(cat.id) : null;
    const t = recipeTotals(rec);
    const bd = B ? budgetBadge(t.kcal, B) : null;
    const others = cat ? blockRecipes(cat) : [rec];
    const fit = formule ? rec.slots.find(s=>s.match==='kcal') : null;
    const wMode = window.Water.mode();
    const wMl = wMode !== 'off' ? r0(waterOfItems(rec.items, wMode)) : 0;
    const jd = ensureDay(day);
    const ici = jd.eaten.filter(e=>e.type==='recipe' && e.recipeId===rec.id);
    const prevScroll = bg.firstElementChild ? bg.firstElementChild.scrollTop : 0;
    const cookable = (formule ? [...(rec.base || []), ...rec.slots.flatMap(s=>s.options)] : rec.items).some(cookFactor);
    const viewHtml = cookable ? `
      <div class="sh-view">
        <span>⚖️ Poids affiché</span>
        <span class="seg" role="group" aria-label="Poids affiché">
          <button class="seg-btn ${vueCuit ? '' : 'active'}" data-vue="0" aria-pressed="${!vueCuit}">Cru</button>
          <button class="seg-btn ${vueCuit ? 'active' : ''}" data-vue="1" aria-pressed="${vueCuit}">Cuit</button>
        </span>
      </div>
      ${vueCuit ? '<div class="sh-note">Poids cuit estimé d’après la table CIQUAL : il varie un peu selon la cuisson. Les calculs restent faits sur le cru.</div>' : ''}` : '';

    // calage actif : une tuile de protéine montre la portion qu'on aura VRAIMENT en la choisissant
    const protFit = B ? fitProtSlotOf(rec) : null;
    const preview = (s, o)=>{
      if(s !== protFit || o.id === s.sel) return o;
      const c = JSON.parse(JSON.stringify(rec));
      const cs = c.slots.find(x=>x.id === s.id);
      cs.sel = o.id; syncFormule(c);
      return cs.options.find(x=>x.id === o.id) || o;
    };
    const slotHtml = s=>{
      const so = selOpt(s);
      const hint = s.match === 'kcal' ? 'mêmes kcal d’une option à l’autre' : s.match === 'prot' ? 'mêmes protéines d’une option à l’autre' : '';
      const fitBtn = (s === fit && B) ? `<button class="pill ${rec.fit ? 'on' : ''}" data-fit aria-pressed="${!!rec.fit}">🎯 ${rec.fit ? 'Calé sur le budget' : 'Caler sur le budget'}</button>` : '';
      return `
        <div class="sh-slot">
          <div class="sh-slot-h"><b>${esc(s.nom)}</b>${hint ? `<small>${hint}</small>` : ''}${fitBtn}</div>
          <div class="otiles">
            ${s.options.map(o0=>{ const o = preview(s, o0); return `
              <button class="otile ${o.id === s.sel ? 'on' : ''}" data-tile="${s.id}|${o.id}" aria-pressed="${o.id === s.sel}"
                aria-label="${esc(optLabel(o))}${o.qty > 0 ? ', ' + qtyLong(o) + ', ' + r0(kcalOf(o)) + ' kcal' : ''}">
                <span class="e" aria-hidden="true">${optEmo(o)}</span>
                <span class="n">${esc(optLabel(o))}</span>
                <span class="q">${o.qty > 0 ? qtyTile(o) : '—'}</span>
                <span class="k">${o.qty > 0 ? r0(kcalOf(o)) + ' kcal · ' + r0(protOf(o)) + ' g' : '0 kcal'}</span>
              </button>`; }).join('')}
            <button class="otile scan-t" data-scan="${s.id}" aria-label="Scanner un autre produit"><span class="e" aria-hidden="true">📷</span><span class="n">Autre</span><span class="q">scanner</span></button>
          </div>
          ${so && so.qty > 0 ? `
          <div class="stepper">
            <button class="btn" data-step="${s.id}|-1" aria-label="Moins de ${esc(optLabel(so))}">−</button>
            <span>${optEmo(so)} ${esc(optLabel(so))} ${qtyView(so)}${(s === fit && rec.fit && B) || (fitCut.has(rec) && s === fitProtSlotOf(rec)) ? ' <small>🎯 auto</small>' : ''}</span>
            <button class="btn" data-step="${s.id}|1" aria-label="Plus de ${esc(optLabel(so))}">+</button>
          </div>` : ''}
          ${so && so.code ? `<div class="sh-note">📷 ${esc(so.nom)} <button class="lien" data-rmscan="${s.id}|${so.id}">Retirer de ce plat</button></div>` : ''}
          ${fitCut.has(rec) && s === fitProtSlotOf(rec) ? `<div class="sh-note">🎯 Portion réduite pour tenir le budget (≥ ${FIT_PROT_MIN} g de protéines dans le plat). Touche − / + pour la régler toi-même.</div>` : ''}
        </div>`;
    };

    bg.innerHTML = `
      <div class="modal sheet" role="dialog" aria-label="${esc(recName(rec))}">
        <div class="sh-head">
          <span class="sh-emo" aria-hidden="true">${recEmo(rec)}</span>
          <div class="sh-ttl">
            <small>${cat ? esc((cat.emo || '🍽️') + ' ' + cat.nom) : ''}${B ? ' · budget ' + r0(B) + ' kcal' : ''}</small>
            <h3>${esc(recName(rec))}</h3>
          </div>
          <button class="li-x" data-close aria-label="Fermer">✕</button>
        </div>

        ${others.length > 1 ? `<div class="sh-meals" role="tablist">${others.map(r=>{
            if(isFormule(r)) syncFormule(r);
            return `<button class="mchip ${r.id === rec.id ? 'on' : ''}" data-meal="${r.id}" aria-pressed="${r.id === rec.id}">
              <span aria-hidden="true">${recEmo(r)}</span> ${esc(recName(r))} <small>${r0(recipeTotals(r).kcal)}</small></button>`; }).join('')}</div>` : ''}

        <div class="sh-sum">
          <div class="sh-nums">
            <div><b>${r0(t.kcal)}</b><span>kcal</span></div>
            <div><b>${r0(t.prot)}</b><span>g prot</span></div>
            ${wMl > 0 ? `<div><b>${wMl}</b><span>ml d’eau</span></div>` : ''}
          </div>
          ${B ? `
            <div class="gauge sh-g"><i class="${bd.cls}" style="width:${Math.min(100, t.kcal / (B * 1.25) * 100)}%"></i><span class="tick" style="left:80%"></span></div>
            <div class="sh-badge ${bd.cls}">${bd.long}</div>` : ''}
        </div>

        ${viewHtml}
        ${formule ? rec.slots.map(slotHtml).join('') : `
          <div class="ings">${rec.items.map(it=>`
            <div class="ing"><span class="e" aria-hidden="true">${optEmo(it)}</span><span class="n">${esc(shortNom(it))}</span>
              <span class="q">${qtyView(it)}</span><span class="k">${r0(kcalOf(it))} kcal</span></div>`).join('')}</div>`}

        ${formule && (rec.base || []).length ? `<div class="sh-base"><small>Toujours dedans</small>
          ${rec.base.map(it=>`<span>${optEmo(it)} ${esc(shortNom(it))} ${qtyView(it)}</span>`).join('')}</div>` : ''}

        ${ici.length ? `<div class="small muted" style="margin-top:10px">Déjà compté ${day === todayKey() ? 'aujourd’hui' : 'ce jour-là'} :
          ${ici.map(e=>esc(e.vlabel || recName(rec)) + (e.count > 1 ? ' ×' + e.count : '')).join(' · ')}</div>` : ''}

        <div class="sh-foot">
          <button class="btn primary big" data-eatnow>✓ J’ai mangé ça · ${r0(t.kcal)} kcal</button>
          <button class="btn" data-editrec aria-label="Modifier la recette" title="Modifier la recette">✏️</button>
        </div>
      </div>`;
    bg.firstElementChild.scrollTop = prevScroll;

    bg.querySelector('[data-close]').addEventListener('click', close);
    bg.querySelectorAll('[data-vue]').forEach(b=>b.addEventListener('click', ()=>{
      vueCuit = b.dataset.vue === '1';
      try{ localStorage.setItem('ob.vueCuit', vueCuit ? '1' : '0'); }catch(e){}
      draw();
    }));
    bg.querySelectorAll('[data-meal]').forEach(b=>b.addEventListener('click', ()=>{
      curId = b.dataset.meal;
      if(cat){ setBlockSel(cat.id, curId); Store.save(); }
      draw();
    }));
    bg.querySelectorAll('[data-tile]').forEach(b=>b.addEventListener('click', ()=>{
      const [sid, oid] = b.dataset.tile.split('|');
      const s = rec.slots.find(x=>x.id===sid);
      if(!s || s.sel === oid) return;
      s.sel = oid; syncFormule(rec); saveRec(rec);
    }));
    bg.querySelectorAll('[data-scan]').forEach(b=>b.addEventListener('click', ()=>
      ouvreScan(p=>ficheProduit(p, {recId:rec.id, slotId:b.dataset.scan}))));
    bg.querySelectorAll('[data-rmscan]').forEach(b=>b.addEventListener('click', ()=>{
      const [sid, oid] = b.dataset.rmscan.split('|'), s = rec.slots.find(x=>x.id===sid);
      if(!s || s.options.length < 2) return;
      s.options = s.options.filter(x=>x.id !== oid); s.sel = s.options[0].id;
      syncFormule(rec); saveRec(rec);
    }));
    bg.querySelectorAll('[data-step]').forEach(b=>b.addEventListener('click', ()=>{
      const [sid, dir] = b.dataset.step.split('|');
      const s = rec.slots.find(x=>x.id===sid);
      const o = s && selOpt(s);
      if(!o || !(o.qty > 0)) return;
      const k = +dir;
      if(o.unitG){ o.units = Math.max(1, (o.units || 1) + k); o.qty = o.units * o.unitG; }
      else if(o.ml && o.density){ const st = o.ml >= 100 ? 50 : 10; o.ml = Math.max(st, Math.round(o.ml / st) * st + k * st); o.qty = o.ml * o.density; }
      else { const st = o.qty >= 100 ? 10 : 5; o.qty = Math.max(st, Math.round(o.qty / st) * st + k * st); }
      if(rec.fit && (s === fit || (fitCut.has(rec) && s === fitProtSlotOf(rec)))){ rec.fit = false; toast('🎯 Calage auto coupé : tu règles à la main'); }
      if(matches(s) && !o.fixe) s.target = slotVal(s, o);
      syncFormule(rec); saveRec(rec);
    }));
    const fb = bg.querySelector('[data-fit]');
    if(fb) fb.addEventListener('click', ()=>{
      rec.fit = !rec.fit;
      if(!rec.fit){ const o = selOpt(fit); if(o) fit.target = slotVal(fit, o); }
      syncFormule(rec); saveRec(rec);
    });
    bg.querySelector('[data-eatnow]').addEventListener('click', ()=>{ close(); bumpRecipe(rec.id, +1); });
    bg.querySelector('[data-editrec]').addEventListener('click', ()=>{ close(); if(formule) editFormule(rec.id); else editRecipe(rec.id); });
  }
  draw();
}

/* ===== Produits scannés =====
   Lecture et recherche : scan.js. Ici : la fiche du produit et l'endroit où le
   mettre. Un produit utilisé est gardé dans foods (id « ean… », donc un seul
   exemplaire même si deux appareils le scannent) : il se retrouve sans réseau. */
const PORTION_MAX = 450;               // g : au-delà, la quantité équivalente n'a plus de sens dans une assiette
function libelle(nom){
  if(nom.length <= 22) return nom;
  const c = nom.slice(0, 22), i = c.lastIndexOf(' ');
  return (i > 8 ? c.slice(0, i) : c).replace(/[\s,\-–]+(de|du|des|d|à|a|au|aux|et|en|la|le)?$/i, '');
}
function scannes(){
  return Store.data.foods.filter(f=>f.code && !f.deleted).sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||''));
}
const ouvreScan = (onProduct, title)=>window.Scan.open({title, recents:scannes(), onProduct,
  connu:code=>scannes().find(f=>f.code === code)});
/* garde le produit (sans sauvegarder) et corrige ses valeurs partout où il sert déjà */
function gardeProduit(p){
  const f = {...p, id:'ean' + p.code, updatedAt:nowIso()};
  delete f.inconnu; delete f.deleted;
  const L = Store.data.foods, i = L.findIndex(x=>x.id === f.id);
  if(i >= 0) L[i] = f; else L.push(f);
  for(const r of Store.data.recipes){
    if(r.deleted) continue;
    let n = 0;
    for(const it of [...(r.items || []), ...(r.base || []), ...(r.slots || []).flatMap(s=>s.options)])
      if(it.code === p.code && (it.kcal100 !== p.kcal || it.prot100 !== p.prot)){ it.kcal100 = p.kcal; it.prot100 = p.prot; n++; }
    if(n){ if(isFormule(r)) syncFormule(r); r.updatedAt = nowIso(); }
  }
}
/* produit → ingrédient ; les valeurs d'un liquide sont pour 100 ml, d'où density 1 */
function itemDe(p, q){
  const it = {id:uid(), nom:p.nom + (p.marque && !norm(p.nom).includes(norm(p.marque)) ? ' (' + p.marque + ')' : ''),
    label:libelle(p.nom), code:p.code, kcal100:p.kcal, prot100:p.prot, qty:q};
  if(p.emo) it.emo = p.emo;
  if(p.cuisson) it.cuisson = p.cuisson;
  if(p.liquide){ it.ml = q; it.density = 1; }
  return it;
}
/* même sorte d'ingrédient ? (scanner SON skyr, SON avoine… remplace la valeur moyenne) */
const sorte = nom => { const n = norm(nom), r = SHORT_RULES.find(r=>r[0].test(n)); return r ? r[1] : null; };
function memeSorte(p, it){
  const a = sorte(p.nom), b = sorte(it.nom) || sorte(it.label || '');
  if(a && b) return a === b;
  const e = p.emo;
  return !!e && !['🥣','🍽️','⚪','🍫','🍱','🥤'].includes(e) && optEmo(it) === e;
}
/* pose le produit dans un choix du plat (rec peut être une copie, pour l'aperçu) */
function poseDansChoix(rec, slotId, p){
  const s = rec.slots.find(x=>x.id === slotId), avant = selOpt(s);
  let o = s.options.find(x=>x.code === p.code);
  const neuf = itemDe(p, matches(s) ? 100 : p.portion || (avant && avant.qty > 0 ? r0(avant.qty) : 30));
  // steak, burger, saucisse… : on compte en pièces, comme les options d'origine
  if(p.role === 'proteine' && p.portion >= 40 && p.portion <= 250 && /steak|burger|galette|\bpaves?\b|saucisse|escalope/.test(norm(p.nom)))
    Object.assign(neuf, {unitG:p.portion, units:1, qty:p.portion, unitOne:'pièce', unitMany:'pièces', unitLabel:'pièce', unitEmo:p.emo});
  if(o){ const id = o.id; clearQty(o); delete o.fixe; Object.assign(o, neuf, {id}); } else { o = neuf; s.options.push(o); }
  s.sel = o.id;
  syncFormule(rec);
  if(o.qty > PORTION_MAX){ o.fixe = true; setGrams(o, PORTION_MAX); syncFormule(rec); }
  return o;
}
/* remplace un ingrédient en gardant sa quantité */
function poseIngredient(rec, itId, p){
  for(const L of [rec.base, rec.kind === 'formule' ? null : rec.items, ...(rec.slots || []).map(s=>s.options)]){
    const i = L ? L.findIndex(x=>x.id === itId) : -1;
    if(i < 0) continue;
    const old = L[i], it = itemDe(p, r0(p.liquide && old.ml ? old.ml : old.qty));
    it.id = old.id; it.label = shortNom(old);
    if(old.fixe) it.fixe = true;
    if(typeof old.eau100 === 'number') it.eau100 = old.eau100;
    L[i] = it;
    if(isFormule(rec)) syncFormule(rec);
    return it;
  }
  return null;
}
/* où ce produit peut aller : choix du même rôle, puis ingrédients de la même sorte */
function placesPour(p, ctx){
  const essai = (rec, fn)=>{ const c = JSON.parse(JSON.stringify(rec)); const o = fn(c); return {o, kcal:recipeTotals(c).kcal}; };
  const cat = r => Store.data.mealCats.find(c=>c.id === catIdOf(r));
  const out = [], recs = Store.data.recipes.filter(r=>!r.deleted);
  const choix = (rec, s)=>{
    const a = selOpt(s), e = essai(rec, c=>poseDansChoix(c, s.id, p));
    const ref = a && a.code === p.code ? null : a;
    out.push({rec, cat:cat(rec), ref:ref && ref.qty > 0 ? optLabel(ref) : null, o:e.o, kcal:e.kcal, fn:r=>poseDansChoix(r, s.id, p)});
  };
  if(ctx && ctx.slotId){
    const rec = recs.find(r=>r.id === ctx.recId), s = rec && rec.slots.find(x=>x.id === ctx.slotId);
    if(s) choix(rec, s);
    return out;
  }
  const role = {feculent:'kcal', proteine:'prot'}[p.role];
  const habituels = new Set(platsDuJour().map(b=>b.sel && b.sel.id));
  const L = [...recs].sort((a,b)=>habituels.has(b.id) - habituels.has(a.id));
  if(role) for(const r of L.filter(isFormule)){ const s = r.slots.find(x=>x.match === role); if(s) choix(r, s); }
  for(const r of L){
    const its = isFormule(r) ? [...(r.base || []), ...r.slots.filter(s=>!matches(s)).flatMap(s=>s.options)] : r.items;
    const it = its.find(x=>x.qty > 0 && x.code !== p.code && memeSorte(p, x));
    if(!it) continue;
    const e = essai(r, c=>poseIngredient(c, it.id, p));
    if(e.o) out.push({rec:r, cat:cat(r), ref:shortNom(it), o:e.o, kcal:e.kcal, ing:true, fn:x=>poseIngredient(x, it.id, p)});
  }
  return out.slice(0, 5);
}
function ajouteExtra(item){
  const mlEau = Math.round(waterOfItem(item, window.Water.mode()));
  ensureDay(day).eaten.push({id:item.id, type:'food', nom:item.nom, qty:item.qty,
    units:item.units, unitLabel:item.unitLabel, unitOne:item.unitOne, unitMany:item.unitMany,
    unitEmo:item.unitEmo, ml:item.ml, eau100:item.eau100, eauMl:mlEau,
    kcal:item.kcal100*item.qty/100, prot:item.prot100*item.qty/100, count:1});
  if(mlEau > 0) window.Water.addFromMeal(day, item.id, mlEau, item.nom, '🥤');
  touchDay(); render(); window.Water.refresh();
  toast('🍴 ' + esc(item.nom) + ' ajouté' + (mlEau > 0 ? ' · 💧 +' + mlEau + ' ml' : ''));
}

/* ---- fiche d'un produit scanné ----
   ctx : {recId, slotId} depuis un plat · {pick, g} depuis la recherche · rien depuis l'écran Repas */
let finToast = null;
function ficheProduit(p0, ctx){
  ctx = ctx || {};
  const p = JSON.parse(JSON.stringify(p0));
  if(!p.emo && p.nom) p.emo = emoFor(p.nom);
  const complet = ()=>p.nom && Number.isFinite(p.kcal) && Number.isFinite(p.prot);
  const douteux = ()=>!p.verif && (p.doutes || []).length > 0;
  let corrige = !complet();
  const petit = p.paquet > 0 && p.paquet <= 250 ? p.paquet : null;
  let g = r0(ctx.g || p.portion || petit || 100);
  const u = ()=>p.liquide ? 'ml' : 'g';
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  document.body.appendChild(bg);
  const close = ()=>bg.remove();
  bg.addEventListener('click', e=>{ if(e.target === bg) close(); });
  const nb = v => Number.isFinite(v) ? String(r1(v)).replace('.', ',') : '–';

  function applique(pl){
    const rec = Store.data.recipes.find(r=>r.id === pl.rec.id && !r.deleted);
    if(!rec){ close(); return; }
    const snap = JSON.stringify(rec);
    gardeProduit(p);
    const o = pl.fn(rec);
    rec.updatedAt = nowIso();
    if(pl.cat && !pl.ing) setBlockSel(pl.cat.id, rec.id);
    Store.save(); close(); render();
    if(finToast) finToast();             // un seul « Annuler » à la fois : un plus ancien effacerait ce changement
    finToast = toast(`${optEmo(o)} ${esc(optLabel(o))} : <b>${qtyLong(o)}</b>${pl.ing ? ', valeurs du paquet ' + esc(p.marque) : pl.ref ? ' au lieu de ' + esc(pl.ref) : ''}`, {ms:8000, action:{label:'Annuler', fn:()=>{
      const i = Store.data.recipes.findIndex(r=>r.id === rec.id);
      if(i >= 0) Store.data.recipes[i] = {...JSON.parse(snap), updatedAt:nowIso()};
      Store.save(); render();
    }}});
    const b = !ctx.slotId && document.querySelector(`#rLib [data-open^="${rec.id}|"]`);
    if(b) b.scrollIntoView({block:'center', behavior:'smooth'});
  }

  function draw(){
    const top = bg.firstElementChild ? bg.firstElementChild.scrollTop : 0;
    const pret = complet() && !corrige && !douteux();
    const places = pret && !ctx.pick ? placesPour(p, ctx) : [];
    const portions = [...new Map([[p.portion, 'portion'], [petit, 'le paquet'], [100, '']].filter(x=>x[0] > 0)).entries()];
    bg.innerHTML = `
      <div class="modal sheet" role="dialog" aria-label="Produit scanné">
        <div class="sh-head">
          ${p.img ? `<img class="pr-img" src="${esc(p.img)}" alt="" referrerpolicy="no-referrer">` : `<span class="sh-emo" aria-hidden="true">${p.emo || '📦'}</span>`}
          <div class="sh-ttl"><small>${esc(p.marque || (p.inconnu ? 'Code ' + p.code : 'Produit scanné'))}</small><h3>${esc(p.nom || 'Pas encore dans la base')}</h3></div>
          <button class="li-x" data-close aria-label="Fermer">✕</button>
        </div>
        ${corrige ? `
          <div class="sh-note" style="margin:0 0 10px">${p.inconnu ? 'Recopie ces 3 infos du paquet. Au prochain scan, l’app s’en souviendra.' : 'Recopie les valeurs du paquet, colonne « pour 100 ' + u() + ' ».'}</div>
          <div class="field"><label>Nom</label><input type="text" id="prNom" value="${esc(p.nom)}" placeholder="Linguine complètes"></div>
          <div class="fieldrow">
            <div class="field"><label>kcal pour 100 ${u()}</label><input type="text" inputmode="decimal" id="prK" value="${Number.isFinite(p.kcal) ? r1(p.kcal) : ''}"></div>
            <div class="field"><label>Protéines (g)</label><input type="text" inputmode="decimal" id="prP" value="${Number.isFinite(p.prot) ? r1(p.prot) : ''}"></div>
          </div>
          <div class="sh-foot"><button class="btn primary big" data-okval>Enregistrer les valeurs</button></div>` : `
          <div class="pr-val">
            <div><b>${r0(p.kcal)}</b><span>kcal</span></div><div><b>${nb(p.prot)}</b><span>protéines</span></div>
            <div><b>${nb(p.gluc)}</b><span>glucides</span></div><div><b>${nb(p.lip)}</b><span>lipides</span></div>
          </div>
          ${douteux() ? `
            <div class="pr-doute">⚠️ Fiche douteuse : ${esc(p.doutes.join(' ; '))}. Regarde le paquet avant de l’utiliser.</div>
            <div class="actions"><button class="btn primary" data-corr>✏️ Corriger</button><button class="btn" data-bon>C’est bien ça</button></div><div style="height:16px"></div>` : `
            ${p.verif ? '' : p.avant ? `<div class="pr-fiab ok">✅ Kcal corrigées toutes seules : la base disait ${p.avant}, les autres chiffres donnent ${r0(p.kcal)}.</div>`
              : p.fiab === 'sur' ? '<div class="pr-fiab ok">✅ Fiable : pas besoin de regarder le paquet</div>'
              : '<div class="pr-fiab">🟡 Valeurs plausibles, mais je n’ai pas pu tout recouper</div>'}
            <div class="pr-src"><span>Pour 100 ${u()}${p.verif ? ' · vérifié par toi' : ' · Open Food Facts'}</span><button class="lien" data-corr>✏️ Corriger</button></div>
            ${places.length ? `<div class="pr-t">${ctx.slotId ? 'Dans ce plat' : 'Le mettre dans un plat'}</div>
              <div class="but-opts">${places.map((x, i)=>`
                <button class="but-o" data-pl="${i}">
                  <span class="e" aria-hidden="true">${esc((x.cat && x.cat.emo) || '🍽️')}</span>
                  <span class="t"><b>${esc(recName(x.rec))}</b><small>${x.ing ? esc(x.ref) + ' : prend les valeurs de ce paquet' : x.ref ? 'à la place de ' + esc(x.ref) : 'met à jour ce plat'} · plat à ${r0(x.kcal)} kcal${x.o.qty >= PORTION_MAX && x.o.fixe && !x.ing ? ' · quantité plafonnée' : ''}</small></span>
                  <span class="k"><b>${qtyLong(x.o)}</b><small>${x.o.unitLabel ? r0(x.o.qty) + ' g' : cuitG(x.o) ? '≈ ' + cuitG(x.o) + ' g cuit' : 'à peser'}</small></span>
                </button>`).join('')}</div>` : ''}
            ${ctx.slotId ? '<div style="height:6px"></div>' : `
              <div class="pr-t">${ctx.pick ? 'Quantité' : (places.length ? 'Ou le' : 'Le') + (day === todayKey() ? ' manger en plus aujourd’hui' : ' noter ce jour-là')}</div>
              ${portions.length > 1 ? `<div class="pr-ch">${portions.map(([v, l])=>`<button class="mchip ${v === g ? 'on' : ''}" data-g="${v}">${l ? l + ' · ' : ''}${nb(v)} ${u()}</button>`).join('')}</div>` : ''}
              <div class="stepper"><button class="btn" data-pas="-10" aria-label="Moins">−</button>
                <span><input class="pr-g" id="prG" inputmode="decimal" value="${nb(g)}" aria-label="Quantité en ${u()}"> ${u()}</span>
                <button class="btn" data-pas="10" aria-label="Plus">+</button></div>
              <div class="sh-foot"><button class="btn ${places.length ? '' : 'primary'} big" data-plus></button></div>`}`}`}
      </div>`;
    bg.firstElementChild.scrollTop = top;
    const on = (sel, fn)=>bg.querySelectorAll(sel).forEach(b=>b.addEventListener('click', ()=>fn(b)));
    on('[data-close]', close);
    on('[data-corr]', ()=>{ corrige = true; draw(); });
    on('[data-bon]', ()=>{ p.verif = true; draw(); });
    on('[data-pl]', b=>applique(places[+b.dataset.pl]));
    on('[data-okval]', ()=>{
      const v = s => parseFloat(String(bg.querySelector(s).value).replace(',', '.'));
      const nom = bg.querySelector('#prNom').value.trim(), k = v('#prK'), pr = v('#prP');
      if(!nom){ toast('Donne un nom au produit'); return; }
      if(!(k >= 0 && k <= 905) || !(pr >= 0 && pr <= 100) || pr * 4 > k * 1.15 + 5){ toast('Vérifie les valeurs : elles ne collent pas pour 100 ' + u()); return; }
      if(p.src === 'main' || !p.emo){ Object.assign(p, window.Scan.nature({nom})); p.emo = p.emo || emoFor(nom); }
      if(k !== p.kcal || pr !== p.prot){ p.gluc = null; p.lip = null; p.fib = null; }      // plus sûrs après correction
      Object.assign(p, {nom, kcal:k, prot:pr, verif:true, avant:null, doutes:[], inconnu:false});
      p.cuisson = window.Scan.cuisson(p);
      gardeProduit(p); Store.save();
      corrige = false; draw();
    });
    const plus = bg.querySelector('[data-plus]'), champ = bg.querySelector('#prG');
    if(plus){
      const maj = ()=>{ plus.textContent = `${ctx.pick ? '✓ Choisir' : '➕ Ajouter'} · ${r0(p.kcal * g / 100)} kcal · ${r0(p.prot * g / 100)} g prot`; plus.disabled = !(g > 0); };
      maj();
      champ.addEventListener('input', ()=>{ const v = parseFloat(champ.value.replace(',', '.')); g = v > 0 && v <= 3000 ? v : 0; maj(); });
      on('[data-pas]', b=>{ g = Math.max(5, Math.round(g / 5) * 5 + (+b.dataset.pas)); champ.value = nb(g); maj(); });
      on('[data-g]', b=>{ g = +b.dataset.g; draw(); });
      plus.addEventListener('click', ()=>{
        if(!(g > 0)) return;
        gardeProduit(p); Store.save(); close();
        const it = itemDe(p, g);
        if(ctx.pick) ctx.pick(it); else ajouteExtra(it);
      });
    }
  }
  draw();
}

/* ---- médiane des 7 derniers jours (jours saisis, aujourd'hui exclu) ---- */
function median7(){
  const vals = [];
  const d = new Date();
  for(let i = 1; i <= 7; i++){
    const k = fmtDayKey.format(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12));
    const jd = Store.data.journal[k];
    if(jd && Array.isArray(jd.eaten) && jd.eaten.length) vals.push(dayTotals(jd).kcal);
  }
  if(vals.length < 3) return null;
  vals.sort((a,b)=>a-b);
  const m = vals.length >> 1;
  return {kcal: vals.length % 2 ? vals[m] : (vals[m-1] + vals[m]) / 2, n: vals.length};
}

/* ---- pack de départ : 6 plats (assets/pack.js) ---- */
function insertPack(){
  const P = window.REPAS_PACK;
  if(!P) return 0;
  const d = Store.data;
  let cat = d.mealCats.find(c=>/matin|petit/i.test(c.nom));
  if(!cat){ cat = {id:uid(), nom:'Matin'}; d.mealCats.unshift(cat); d.mealCatsUpdatedAt = nowIso(); }
  const catOf = k => k === 'matin' ? cat.id : k === 'collation' ? (d.mealCats.find(c=>c.id==='mc2') || d.mealCats[d.mealCats.length-1]).id
                                            : (d.mealCats.find(c=>c.id==='mc1') || d.mealCats[0]).id;
  const fresh = it => ({...JSON.parse(JSON.stringify(it)), id:uid()});
  let n = 0;
  for(const p of P.recipes()){
    const rec = {id:uid(), nom:p.nom, cat:catOf(p.cat), pack:true, updatedAt:nowIso()};
    if(p.slots){
      rec.kind = 'formule';
      rec.base = (p.base||[]).map(fresh);
      rec.slots = p.slots.map(s=>{
        const options = s.options.map(fresh);
        return {id:uid(), nom:s.nom, match:s.match, target:null, sel:options[s.sel||0].id, options};
      });
      syncFormule(rec);
    } else rec.items = p.items.map(fresh);
    d.recipes.push(rec); n++;
  }
  d.settings = d.settings || {};
  d.settings.packRepas = nowIso();
  d.settings.packV = P.version || 1;
  return n;
}

/* ---- repartir propre : 6 plats du pack à jour, anciens plats supprimés ----
   Les plats du pack sont mis à jour SUR PLACE (même id, mêmes options
   choisies, mêmes réglages) : les jours déjà notés restent rattachés.
   Les plats supprimés sont seulement marqués « deleted » : l'historique
   garde ses valeurs figées, et « Annuler » remet tout comme avant.        */
function packNames(){ return window.REPAS_PACK ? window.REPAS_PACK.recipes().map(p=>p.nom) : []; }
function isPackRec(r){ return !!r.pack || packNames().includes(r.nom); }
function oldRecipes(){ return Store.data.recipes.filter(r=>!r.deleted && !isPackRec(r)); }
function packOutdated(){
  const P = window.REPAS_PACK, st = Store.data.settings || {};
  return !!(P && st.packRepas && (st.packV || 1) < (P.version || 1));
}
function refreshPackRec(rec, p){
  const copy = it => JSON.parse(JSON.stringify(it));
  if(p.slots){
    const oldSlots = rec.slots || [];
    rec.kind = 'formule';
    rec.base = (p.base || []).map(it=>({...copy(it), id:uid()}));
    rec.slots = p.slots.map(s=>{
      const os = oldSlots.find(x=>x.nom === s.nom);
      const options = s.options.map(o=>{
        const oo = os && os.options.find(x=>x.nom === o.nom);
        return {...copy(o), id: oo ? oo.id : uid()};
      });
      // options ajoutées par l'utilisateur (ex : sa propre whey) : gardées telles quelles
      if(os) for(const x of os.options) if(!s.options.some(o=>o.nom === x.nom)) options.push(copy(x));
      const keep = os && options.find(o=>o.id === os.sel);
      return {id: os ? os.id : uid(), nom:s.nom, match:s.match, target: os ? os.target : null,
              sel: (keep || options[s.sel || 0]).id, options,
              ...(os && os.min > 0 ? {min:os.min, max:os.max} : {})};
    });
    if(rec.fit) setFitBounds(rec.slots.find(x=>x.match==='kcal'));
    syncFormule(rec);
  } else {
    rec.items = p.items.map(it=>({...copy(it), id:uid()}));
    delete rec.kind; delete rec.base; delete rec.slots;
  }
  rec.pack = true;
  rec.updatedAt = nowIso();
}
function cleanBase(dropIds){
  const P = window.REPAS_PACK;
  if(!P) return;
  const d = Store.data;
  d.settings = d.settings || {};
  const snap = JSON.parse(JSON.stringify({recipes:d.recipes, blockSel:d.settings.blockSel || null,
                                          packV:d.settings.packV || null, mealCats:d.mealCats}));
  const before = new Set(d.recipes.map(r=>r.id));
  // 1. les 6 plats du pack, à jour
  for(const p of P.recipes()){
    const r = d.recipes.find(x=>!x.deleted && x.nom === p.nom);
    if(r) refreshPackRec(r, p);
    else {
      const rec = {id:uid(), nom:p.nom, cat:(d.mealCats[0] || {}).id, updatedAt:nowIso()};
      refreshPackRec(rec, p);
      d.recipes.push(rec);
    }
  }
  // 2. les anciens plats cochés
  let n = 0;
  for(const r of d.recipes) if(dropIds.has(r.id) && !r.deleted && !isPackRec(r)){ r.deleted = true; r.updatedAt = nowIso(); n++; }
  // 3. blocs : rangés s'ils ne l'étaient pas encore
  if(!d.mealCats.some(c=>c.part > 0) && dayTarget()) arrangeDay();
  else {
    // plats du pack ajoutés à l'instant : rangés dans le bloc qui leur va
    for(const r of d.recipes) if(!before.has(r.id)) r.cat = packCat(r.nom);
  }
  d.settings.packV = P.version || 1;
  d.settings.basePropre = nowIso();
  Store.save(); render();
  toast(n ? '🧹 ' + n + ' ancien' + (n > 1 ? 's plats supprimés' : ' plat supprimé') + ' · tes repas sont à jour' : '✨ Tes repas sont à jour', {ms:9000, action:{label:'Annuler', fn:()=>{
    const now = nowIso();
    const back = new Map(snap.recipes.map(r=>[r.id, r]));
    d.recipes = d.recipes.map(r=>{
      const o = back.get(r.id);
      return o ? {...o, updatedAt:now} : {...r, deleted:true, updatedAt:now};   // ajoutés : retirés
    });
    if(snap.blockSel) d.settings.blockSel = snap.blockSel;
    d.settings.packV = snap.packV || undefined;
    delete d.settings.basePropre;
    d.mealCats = snap.mealCats; d.mealCatsUpdatedAt = now;
    Store.save(); render();
    toast('↩︎ Tout est revenu comme avant');
  }}});
}
/* bloc d'un plat du pack, d'après les blocs déjà en place */
function packCat(nom){
  const cats = Store.data.mealCats;
  const by = re => cats.find(c=>re.test(c.nom));
  const pick = /Tartines/.test(nom) ? by(/^matin$/i) : /Smoothie|Crêpes/.test(nom) ? by(/matin[ée]e/i)
             : /Gamelle/.test(nom) ? (cats.find(c=>c.id==='mc1') || by(/midi/i)) : /Dîner/.test(nom) ? by(/soir/i)
             : /skyr/i.test(nom) ? (cats.find(c=>c.id==='mc2') || by(/rattrap|collation/i)) : null;
  return (pick || cats[0]).id;
}

/* ---- rangement en journée type (profil principal, sur demande) ----
   Matin 11 % · Matinée 30 % · Midi 33 % · Soir 26 % de la cible = 100 %.
   À 2 700 kcal : 297 · 810 · 891 · 702 — les plats du pack tombent dedans. */
function arrangeDay(){
  const d = Store.data;
  d.settings = d.settings || {};
  if(!d.recipes.some(r=>!r.deleted && isFormule(r))) insertPack();
  const cats = d.mealCats;
  const make = nom => { const c = {id:uid(), nom}; cats.push(c); return c; };
  const matin = cats.find(c=>/matin|petit/i.test(c.nom) && !/matin[ée]e/i.test(c.nom)) || make('Matin');
  const midi  = cats.find(c=>c.id==='mc1') || make('Midi');
  const bonus = cats.find(c=>c.id==='mc2') || make('Rattrapage');
  const matinee = {id:uid(), nom:'Matinée'}, soir = {id:uid(), nom:'Soir'};
  Object.assign(matin,   {nom:'Matin',      emo:'🌅', part:0.11});
  Object.assign(matinee, {emo:'🥤', part:0.30});
  Object.assign(midi,    {nom:'Midi',       emo:'☀️', part:0.33});
  Object.assign(soir,    {emo:'🌙', part:0.26});
  Object.assign(bonus,   {nom:'Rattrapage', emo:'🍫', part:null});
  d.mealCats = [matin, matinee, midi, soir, bonus, ...cats.filter(c=>![matin, midi, bonus].includes(c))];
  d.mealCatsUpdatedAt = nowIso();

  const live = d.recipes.filter(r=>!r.deleted);
  const move = (re, cat, fit) => {
    const hits = live.filter(r=>re.test(r.nom));
    for(const r of hits){
      r.cat = cat.id;
      if(fit && isFormule(r)){
        r.fit = true;
        setFitBounds(r.slots.find(x=>x.match==='kcal'));
      }
      r.updatedAt = nowIso();
    }
    return hits[0] || null;
  };
  const sel = {};
  const pick = (cat, r) => { if(r) sel[cat.id] = r.id; };
  pick(matin,   move(/Tartines banane/, matin));
  move(/smoothie/i, matinee);
  pick(matinee, move(/Smoothie à emporter/, matinee));
  move(/Crêpes œufs\+/, matinee);
  pick(midi,    move(/Gamelle midi/, midi, true));
  pick(soir,    move(/Dîner maison/, soir, true));
  move(/Bol de skyr/, bonus);
  d.settings.blockSel = Object.assign({}, d.settings.blockSel || {}, sel);
  d.settings.journee = nowIso();
}
function organizeDay(){
  arrangeDay();
  Store.save(); render();
  const T = dayTarget();
  toast('🗓️ Journée rangée : un plat par bloc ≈ ' + (T ? r0(T) : '') + ' kcal');
}

/* ===== Mon objectif : la carte du haut =====
   Calculs dans tdee.js (BUTS, tendance, bilan). Ici : l'affichage, et
   l'adaptation des quantités des plats à la cible.                          */
const jm = (k, month) => new Intl.DateTimeFormat('fr-FR', {day:'numeric', month: month || 'short'}).format(keyToDate(k));
const mil = n => r0(n).toLocaleString('fr-FR');
const kgFr = n => (Math.round(n*10)/10).toLocaleString('fr-FR', {minimumFractionDigits:1});
const signe = n => { const v = Math.round(n*10)/10; return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('fr-FR'); };
const calable = r => isFormule(r) && r.slots.some(s=>s.match === 'kcal');
/* plat habituel de chaque bloc à budget : la journée telle qu'elle est prévue */
function platsDuJour(){
  return Store.data.mealCats.filter(c=>c.part > 0).map(c=>({c, sel:blockSel(c, blockRecipes(c))}));
}
function kcalPrevues(){
  return platsDuJour().reduce((a,b)=>{ if(!b.sel) return a; if(isFormule(b.sel)) syncFormule(b.sel); return a + recipeTotals(b.sel).kcal; }, 0);
}
/* Adapte les quantités à la cible, sans sauvegarder : les plats fixes (tartines,
   smoothie) gardent leur recette, et les plats à féculent se partagent le reste. */
function adapteQuantites(){
  const d = Store.data, T = dayTarget();
  if(!T) return;
  const L = platsDuJour(), cal = L.filter(b=>b.sel && calable(b.sel)), fixes = L.filter(b=>b.sel && !calable(b.sel));
  const pris = fixes.reduce((a,b)=>a + recipeTotals(b.sel).kcal, 0) + L.filter(b=>!b.sel).reduce((a,b)=>a + b.c.part*T, 0);
  const parts = cal.reduce((a,b)=>a + b.c.part, 0);
  if(cal.length && T - pris > 0){
    for(const b of fixes) b.c.part = recipeTotals(b.sel).kcal / T;
    for(const b of cal) b.c.part = b.c.part / parts * (T - pris) / T;
    d.mealCatsUpdatedAt = nowIso();
  }
  const ids = new Set(L.map(b=>b.c.id));
  for(const r of d.recipes) if(!r.deleted && ids.has(catIdOf(r)) && calable(r)){ r.fit = true; syncFormule(r); r.updatedAt = nowIso(); }
}
/* change l'objectif et/ou adapte les plats, en une seule sauvegarde annulable */
function appliqueBut(change, msg){
  const d = Store.data;
  const snap = JSON.parse(JSON.stringify({tdee:d.tdee, mealCats:d.mealCats, recipes:d.recipes}));
  if(change) change();
  adapteQuantites();
  Store.save(); render();
  toast(msg(), {ms:8000, action:{label:'Annuler', fn:()=>{
    const now = nowIso(), D = Store.data, old = new Map(snap.recipes.map(r=>[r.id, r]));
    D.tdee = {...snap.tdee, updatedAt:now};
    D.mealCats = snap.mealCats; D.mealCatsUpdatedAt = now;
    D.recipes = D.recipes.map(r=>{ const o = old.get(r.id); return o && o.updatedAt !== r.updatedAt ? {...o, updatedAt:now} : r; });
    Store.save(); render(); toast('↩︎ Objectif et quantités remis comme avant');
  }}});
}
const choisitBut = (b, kcal)=>appliqueBut(()=>window.TDEE.poseBut(b, kcal), ()=>`🎯 ${b.nom} : ${mil(kcal)} kcal par jour, quantités adaptées`);

function butCard(T){
  const X = window.TDEE, t = Store.data.tdee, tg = X.targets(t);
  const b = X.BUTS.find(x=>x.id === t.objectif), choisi = !!(b && t.butDepuis);
  const fini = choisi && t.butJusqua && todayKey() > t.butJusqua;
  const tr = X.tendance(choisi ? t.butDepuis : null), co = X.conseilBut(t), bi = X.bilanBut(t);
  const nom = b ? b.nom : (X.OBJ.find(o=>o.id === t.objectif) || {label:'Objectif'}).label;
  const sem = p => signe(p) + ' kg par semaine';

  let bal = '';
  if(fini) bal = '🏁 Période terminée. Choisis la suite.';
  else if(!choisi){ if(tr && tr.pente !== null) bal = '⚖️ En ce moment, tu fais <b>' + sem(tr.pente) + '</b>.'; }
  else if(bi.etat === 'attente') bal = '⚖️ Pèse-toi 3 ou 4 matins par semaine. Premier bilan le <b>' + jm(bi.le, 'long') + '</b>.';
  else if(bi.etat === 'pesees') bal = '⚖️ Pas assez de pesées pour faire le bilan : il en faut au moins 4 sur 2 semaines.';
  else if(bi.etat === 'ok') bal = '✅ La balance suit : <b>' + sem(bi.pente) + '</b>. Ne change rien.';
  else bal = '⚖️ <b>' + sem(bi.pente) + '</b> : ' + (bi.etat === 'haut'
      ? (b.kg < 0 ? 'tu ne descends pas assez.' : 'tu montes trop vite.')
      : (b.kg > 0 ? 'tu ne montes pas assez.' : b.kg < 0 ? 'tu descends trop vite.' : 'tu descends.'));
  const pas = !fini && bi && (bi.etat === 'haut' || bi.etat === 'bas') ? (bi.etat === 'haut' ? -X.PAS_BILAN : X.PAS_BILAN) : 0;

  const k = kcalPrevues(), n = platsDuJour().filter(x=>x.sel).length, ecart = k - T;
  const cale = Math.abs(ecart) <= T * 0.03;
  // déjà calé partout et pourtant hors cible : les féculents sont à leur limite, le bouton ne ferait rien
  const bute = !cale && platsDuJour().filter(x=>x.sel && calable(x.sel)).every(x=>x.sel.fit);
  let action;
  if(co && co.but) action = `
      <div class="but-co">💡 Conseillé : <b>${esc(co.but.nom)}</b>, ${mil(co.but.kcal)} kcal pendant ${co.but.sem} semaines.${co.fini ? '' : ` Au-delà de ${kgFr(co.max)} kg par semaine, tu prends surtout du gras.`}</div>
      <button class="btn primary but-go" id="rButCo">🎯 Passer à ${mil(co.but.kcal)} kcal et adapter mes quantités</button>`;
  else if(pas) action = `<button class="btn primary but-go" id="rButPas" data-pas="${pas}">🎯 Passer à ${mil(tg.kcal + pas)} kcal et adapter mes quantités</button>`;
  else if(!n) action = '';
  else if(cale) action = `<div class="but-l ok">✅ Tes ${n} repas font ${mil(k)} kcal : pèse ce qui est écrit dans chaque bloc.</div>`;
  else if(bute) action = `<div class="but-l warn">Tes ${n} repas font ${mil(k)} kcal, soit ${ecart > 0 ? '+' : '−'}${mil(Math.abs(ecart))} : les féculents sont déjà au ${ecart > 0 ? 'minimum (100 g de pâtes crues)' : 'maximum (200 g de pâtes crues)'}. ${ecart > 0 ? 'Pour descendre encore, allège un autre plat.' : 'Pour monter encore, ajoute une collation.'}</div>`;
  else action = `<div class="but-l warn">Tes ${n} repas font ${mil(k)} kcal, soit ${ecart > 0 ? '+' : '−'}${mil(Math.abs(ecart))} par rapport à l’objectif.</div>
      <button class="btn primary but-go" id="rButAd">🎯 Adapter mes quantités à l’objectif</button>`;

  return `
    <div class="card but">
      <div class="but-h"><span class="but-e" aria-hidden="true">${b ? b.emo : '🎯'}</span>
        <div class="but-t"><small>Mon objectif</small><h2>${esc(nom)}</h2></div>
        <button class="btn" id="rBut">Changer</button></div>
      <div class="but-n">
        <div><b>${mil(T)}</b><span>kcal par jour</span></div>
        ${choisi && t.butKg ? `<div><b>${kgFr(t.butKg)} kg</b><span>${b.kg ? 'poids visé' : 'poids à garder'}</span></div>` : ''}
        ${choisi && t.butJusqua ? `<div><b>${jm(t.butJusqua)}</b><span>jusqu’au</span></div>` : ''}
      </div>
      ${bal ? `<div class="but-l">${bal}</div>` : ''}
      ${action}
    </div>`;
}

/* ---- fenêtre « Changer d'objectif » ---- */
function openBut(){
  const X = window.TDEE, t = Store.data.tdee, L = X.butsPour(t), co = X.conseilBut(t);
  if(!L.length) return;
  const cur = L.find(b=>b.id === t.objectif), reco = co && co.but ? L.find(b=>b.id === co.but.id) : null;
  let sel = reco || cur || L[0];
  let kcal = (t.butDepuis && cur === sel && t.ciblePerso) || sel.kcal;
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  document.body.appendChild(bg);
  const close = ()=>bg.remove();
  bg.addEventListener('click', e=>{ if(e.target === bg) close(); });
  function draw(){
    const top = bg.firstElementChild ? bg.firstElementChild.scrollTop : 0;
    bg.innerHTML = `
      <div class="modal sheet" role="dialog" aria-label="Changer d’objectif">
        <div class="sh-head"><span class="sh-emo" aria-hidden="true">🎯</span><div class="sh-ttl"><h3>C’est quoi ton objectif ?</h3></div>
          <button class="li-x" data-close aria-label="Fermer">✕</button></div>
        <div class="but-opts">${L.map(b=>`
          <button class="but-o ${b === sel ? 'on' : ''}" data-but="${b.id}" aria-pressed="${b === sel}">
            <span class="e" aria-hidden="true">${b.emo}</span>
            <span class="t"><b>${esc(b.nom)}${reco === b ? ' <i class="pill ok">conseillé</i>' : ''}</b><small>${esc(b.txt)}</small>
              <small>${b.kg ? signe(b.kgSem) + ' kg par semaine, ' + kgFr(b.butKg) + ' kg' : 'Rester vers ' + kgFr(b.butKg) + ' kg'} dans ${b.sem} semaines</small></span>
            <span class="k"><b>${mil(b.kcal)}</b><small>kcal</small></span>
          </button>`).join('')}</div>
        <div class="stepper"><button class="btn" data-k="-50" aria-label="50 kcal de moins">−</button>
          <span>Par jour <b>${mil(kcal)} kcal</b></span>
          <button class="btn" data-k="50" aria-label="50 kcal de plus">+</button></div>
        <div class="sh-note" style="margin:8px 2px 0">C’est un point de départ estimé. Après 2 semaines, la balance dit s’il faut ajuster.</div>
        <div class="sh-foot"><button class="btn primary big" data-ok>🎯 Choisir et adapter mes quantités</button></div>
      </div>`;
    bg.firstElementChild.scrollTop = top;
    bg.querySelector('[data-close]').addEventListener('click', close);
    bg.querySelectorAll('[data-but]').forEach(x=>x.addEventListener('click', ()=>{ sel = L.find(b=>b.id === x.dataset.but); kcal = sel.kcal; draw(); }));
    bg.querySelectorAll('[data-k]').forEach(x=>x.addEventListener('click', ()=>{ kcal = Math.min(6000, Math.max(1200, kcal + (+x.dataset.k))); draw(); }));
    bg.querySelector('[data-ok]').addEventListener('click', ()=>{ close(); choisitBut(sel, kcal); });
  }
  draw();
}

/* ---- rendu principal ---- */
let orgOpen = false;
let cleanLater = false;                 // « Plus tard » : masqué jusqu'au prochain chargement
function render(){
  const j = ensureDay(day);
  const side = document.getElementById('rSide');
  const lib  = document.getElementById('rLib');
  const page = document.getElementById('page-repas');
  const tdee = Store.data.tdee;
  const targets = (window.TDEE && tdee) ? window.TDEE.targets(tdee) : null;
  const T = targets ? targets.kcal : null;
  const tot = dayTotals(j);
  const isToday = day === todayKey();
  const cats = Store.data.mealCats;
  const recById = Object.fromEntries(Store.data.recipes.map(r=>[r.id, r]));
  const blockOfEntry = e => { const r = recById[e.recipeId]; return r ? catIdOf(r) : null; };

  /* --- blocs : mangé, prévu --- */
  let planned = 0, anyBudget = false;
  const blocks = cats.map(c=>{
    const recs = blockRecipes(c);
    recs.forEach(r=>{ if(isFormule(r)) syncFormule(r); });   // affichage : rien n'est enregistré ici
    const eaten = j.eaten.filter(e=>e.type==='recipe' && blockOfEntry(e)===c.id);
    const eatenK = eaten.reduce((a,e)=>a + e.kcal * e.count, 0);
    const B = blockBudget(c.id);
    const sel = blockSel(c, recs);
    if(B){ anyBudget = true; planned += eaten.length ? eatenK : (sel ? recipeTotals(sel).kcal : 0); }
    else planned += eatenK;
    return {c, recs, eaten, eatenK, B, sel};
  });
  const orphans = j.eaten.filter(e=>e.type==='recipe' && !blockOfEntry(e));
  const extras  = j.eaten.filter(e=>e.type==='food');
  planned += [...orphans, ...extras].reduce((a,e)=>a + e.kcal * e.count, 0);
  const todo = blocks.filter(b=>b.B && !b.eaten.length && b.sel);

  /* --- médiane 7 jours --- */
  const med = median7();
  const medLine = med ? (()=>{
    const ok = T && med.kcal >= T * 0.98;
    return `<div class="ds-line" style="color:${!T ? 'var(--muted)' : ok ? 'var(--good)' : 'var(--warn)'}">📊 Médiane 7 jours : <b>${r0(med.kcal)} kcal</b>`
      + (T ? ` ${ok ? '✅' : '(−' + r0(T - med.kcal) + ')'}` : '') + ` <span class="muted">· ${med.n} j saisis</span></div>`;
  })() : '';

  /* --- résumé du jour --- */
  let summary;
  if(targets){
    const pct = Math.round(tot.kcal / T * 100);
    const pk = Math.min(100, tot.kcal / T * 100);
    const pplan = Math.min(100, planned / T * 100);
    const pb = anyBudget ? budgetBadge(planned, T) : null;
    const underMin = tot.prot < targets.protMin, overMax = tot.prot > targets.protMax;
    const pp = Math.min(100, tot.prot / targets.protMax * 100);
    const minPos = targets.protMin / targets.protMax * 100;
    const protColor = underMin ? 'var(--line)' : overMax ? 'var(--warn)' : 'var(--good)';
    summary = `
      <div class="card daysum">
        <div class="ds-top">
          <div class="ds-ring" style="--p:${Math.min(100, pct)}" aria-hidden="true"><span>${pct}<small>%</small></span></div>
          <div class="ds-main">
            <div class="ds-k"><b>${r0(tot.kcal)}</b> <span>/ ${r0(T)} kcal</span></div>
            <div class="ds-sub">${tot.kcal <= T ? 'encore ' + r0(T - tot.kcal) + ' kcal' : '⚠️ ' + r0(tot.kcal - T) + ' kcal au-dessus'} ·
              🥩 <b>${r0(tot.prot)}</b> g prot ${underMin ? '' : '✅'}</div>
          </div>
        </div>
        <div class="gauge dual" title="Plein : mangé · clair : prévu"><i class="plan" style="width:${pplan}%"></i><i class="${tot.kcal > T ? 'over' : ''}" style="width:${pk}%"></i></div>
        ${anyBudget ? `<div class="ds-line ${pb.cls}">🗓️ ${todo.length ? 'En suivant tes blocs, tu finis à' : 'Journée complète :'} <b>${r0(planned)} kcal</b> ${pb.cls === 'ok' ? '✅' : pb.cls === 'over' ? '⬆️ +' + r0(planned - T) : '⬇️ −' + r0(T - planned)}</div>` : ''}
        <div class="gauge" style="margin-top:10px;height:8px"><i style="width:${pp}%;background:${protColor}"></i><span class="tick" style="left:${minPos}%"></span></div>
        <div class="gauge-l"><span>🥩 protéines ${r0(tot.prot)} / ${r0(targets.protMax)} g · min ${r0(targets.protMin)}</span>
          <span>${underMin ? 'encore ' + r0(targets.protMin - tot.prot) + ' g' : overMax ? 'au-delà du repère' : 'dans la zone 👌'}</span></div>
        ${medLine}
      </div>`;
  } else {
    summary = `<div class="card daysum"><div class="small muted">💡 Remplis 🔥 TDEE pour avoir ta cible et des budgets par bloc.</div>
      <div class="ds-k" style="margin-top:8px"><b>${r0(tot.kcal)}</b> <span>kcal · ${r1(tot.prot)} g prot</span></div>${medLine}</div>`;
  }

  /* --- hors plan : extras + plats supprimés --- */
  const horsPlan = [...orphans, ...extras];
  const extrasHtml = horsPlan.length ? `
    <div class="card">
      <h2>🍴 Hors plan ${isToday ? "aujourd'hui" : 'le ' + esc(labelForKey(day, false))}</h2>
      <div class="list">
        ${horsPlan.map(e=>`
          <div class="li-row">
            <div class="grow"><div class="name">${esc(e.nom)}</div>
              <div class="sub">${e.count > 1 ? '×' + e.count + ' · ' : ''}${e.type === 'food' ? esc(qtyText(e)) : 'plat supprimé'}</div></div>
            <div class="val">${r0(e.kcal * e.count)} <small>kcal</small></div>
            <button class="li-x" ${e.type === 'food' ? `data-delextra="${e.id}"` : `data-undo="${e.recipeId}|${e.id}"`} aria-label="Retirer ${esc(e.nom)}">✕</button>
          </div>`).join('')}
      </div>
    </div>` : '';

  /* --- carte de rangement (profil principal, une fois) --- */
  const st = Store.data.settings || {};
  const parts = [0.11, 0.30, 0.33, 0.26];
  const setupHtml = (Store.activeId === 'p1' && T && !cats.some(c=>c.part > 0) && !st.journeeNon) ? `
    <div class="card setup">
      <div class="setup-h"><span aria-hidden="true">🗓️</span><h2>Range ta journée en blocs</h2></div>
      <div class="setup-blocks">
        ${['🌅 Matin', '🥤 Matinée', '☀️ Midi', '🌙 Soir'].map((n, i)=>`<div><span>${n}</span><b>≈ ${r0(parts[i] * T)}</b></div>`).join('')}
      </div>
      <div class="small" style="line-height:1.5;margin-top:8px">Un plat par bloc = <b>${r0(T)} kcal</b>, ton quota. Tu touches un plat pour changer les aliments, et tu vois tout de suite s’il rentre dans le budget.
        Le midi et le soir, les pâtes s’ajustent toutes seules au budget (entre 150 et 200 g).
        <span class="muted">Rien n’est supprimé : tes plats sont juste rangés.</span></div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn primary" id="rSetup" style="flex:2">Ranger ma journée</button>
        <button class="btn" id="rSetupNo" style="flex:1">Plus tard</button>
      </div>
    </div>` : '';

  /* --- repartir propre (profil qui a le pack) --- */
  const olds = oldRecipes();
  const cleanHtml = (st.packRepas && !cleanLater && (olds.length || packOutdated())) ? `
    <div class="card setup clean">
      <div class="setup-h"><span aria-hidden="true">🧹</span><h2>${olds.length ? 'Repartir sur une base propre' : 'Mettre tes repas à jour'}</h2></div>
      <div class="small" style="line-height:1.5;margin-top:6px">On garde seulement tes 6 repas refaits, mis à jour : 🍞 pain de mie <b>complet</b>, 🥤 smoothie <b>200 ml de lait + 200 ml d’eau</b> (tient dans ton shaker de 700 ml), noms plus clairs.
        ${olds.length ? 'Les plats cochés seront supprimés. <b>Décoche</b> ceux que tu veux garder :' : ''}</div>
      ${olds.length ? `<div class="clean-list">${olds.map(r=>{ if(isFormule(r)) syncFormule(r); return `
        <label class="clean-it"><input type="checkbox" data-old="${r.id}" checked>
          <span class="e" aria-hidden="true">${recEmo(r)}</span><span class="n">${esc(recName(r))}</span>
          <small>${r0(recipeTotals(r).kcal)} kcal</small></label>`; }).join('')}</div>` : ''}
      <div class="small muted">Tes jours déjà notés ne changent pas. Tu pourras annuler juste après.</div>
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="btn primary" id="rClean" style="flex:2">${olds.length ? '🧹 Nettoyer' : '✨ Mettre à jour'}</button>
        <button class="btn" id="rCleanNo" style="flex:1">Plus tard</button>
      </div>
    </div>` : '';

  /* --- blocs --- */
  const blockHtml = (b, idx)=>{
    const {c, recs, eaten, eatenK, B, sel} = b;
    const bonus = !B;
    const done = eaten.length > 0;
    const eatenHtml = eaten.map(e=>`
      <div class="blk-eaten"><span class="t">✓ ${esc(e.nom)}${e.count > 1 ? ' ×' + e.count : ''}</span><b>${r0(e.kcal * e.count)}</b>
        <button class="li-x" data-undo="${e.recipeId}|${e.id}" aria-label="Annuler ${esc(e.nom)}" title="Annuler">↩︎</button></div>`).join('');
    let body = '';
    if(!recs.length){
      body = `<div class="small muted" style="padding:6px 2px">Aucun plat ici. <button class="linkbtn" data-newmeal="${c.id}">+ en créer un</button></div>`;
    } else if(bonus){
      body = `<div class="minis">${recs.map(r=>{ const t = recipeTotals(r); return `
        <div class="mini">
          <button class="mini-open" data-open="${r.id}|${c.id}"><span class="e" aria-hidden="true">${recEmo(r)}</span>
            <span class="n">${esc(recName(r))}</span><span class="k">${r0(t.kcal)} kcal · ${r0(t.prot)} g</span></button>
          <button class="mini-add" data-eat="${r.id}" aria-label="J’ai mangé ${esc(recName(r))}">＋</button>
        </div>`; }).join('')}</div>`;
    } else if(!done && sel){
      const t = recipeTotals(sel);
      const bd = budgetBadge(t.kcal, B);
      body = `
        <button class="meal" data-open="${sel.id}|${c.id}" aria-label="Ouvrir ${esc(recName(sel))} pour changer les aliments">
          <span class="meal-emo" aria-hidden="true">${recEmo(sel)}</span>
          <span class="meal-txt"><span class="meal-n">${esc(recName(sel))}</span><span class="meal-c">${comboHtml(sel)}</span></span>
          <span class="meal-k"><b>${r0(t.kcal)}</b><small>kcal</small><span class="pill ${bd.cls}">${bd.txt}</span></span>
        </button>
        <div class="blk-act">
          <button class="btn primary" data-eat="${sel.id}">✓ Mangé</button>
          <button class="btn" data-open="${sel.id}|${c.id}">${isFormule(sel) || recs.length > 1 ? '🔁 Changer' : '👀 Voir'}</button>
        </div>`;
    } else if(done){
      body = `<button class="linkbtn" data-open="${(sel || recs[0]).id}|${c.id}">+ autre chose dans ce bloc</button>`;
    }
    return `
      <section class="blk ${done ? 'done' : ''} ${bonus ? 'bonus' : ''}" style="--i:${idx}">
        <div class="blk-h">
          <span class="blk-emo" aria-hidden="true">${esc(c.emo || '🍽️')}</span>
          <div class="blk-t"><b>${esc(c.nom)}</b><small>${!bonus ? 'budget ≈ ' + r0(B) + ' kcal' : anyBudget ? 'en plus : faim, rattrapage' : 'touche ＋ quand c’est mangé'}</small></div>
          ${done && !bonus ? `<span class="blk-ok">✅ ${r0(eatenK)}</span>` : ''}
        </div>
        ${eatenHtml}
        ${body}
      </section>`;
  };

  /* --- organiser : budgets, noms, ordre, plats --- */
  const sumParts = cats.reduce((a,c)=>a + (c.part > 0 ? c.part : 0), 0);
  const orgHtml = `
    <details class="card org" ${orgOpen ? 'open' : ''}>
      <summary><span>🗂️ Organiser mes blocs et mes plats</span><small>budgets, noms, ordre, recettes</small></summary>
      ${T && sumParts ? `<div class="small ${Math.abs(sumParts - 1) <= 0.02 ? '' : 'warnt'}" style="margin:6px 2px 10px">Total des budgets : <b>${r0(sumParts * T)}</b> / ${r0(T)} kcal ${Math.abs(sumParts - 1) <= 0.02 ? '✅' : '— ajuste pour tomber sur ta cible'}</div>` : ''}
      ${blocks.map(({c, recs, B}, i)=>`
        <div class="org-blk">
          <div class="org-h">
            <button class="org-emo" data-cemo="${c.id}" aria-label="Changer l’icône de ${esc(c.nom)}">${esc(c.emo || '🍽️')}</button>
            <button class="org-nom" data-rencat="${c.id}">${esc(c.nom)} <span class="muted">✎</span></button>
            <button class="pill" data-cbud="${c.id}">${B ? '≈ ' + r0(B) + ' kcal' : T ? 'sans budget' : '—'} ✎</button>
            ${i > 0 ? `<button class="li-x" data-cup="${c.id}" aria-label="Monter ${esc(c.nom)}">↑</button>` : ''}
            <button class="li-x" data-delcat="${c.id}" aria-label="Supprimer le bloc ${esc(c.nom)}">🗑</button>
          </div>
          ${recs.map(r=>{ const t = recipeTotals(r); return `
            <button class="org-rec" data-edit="${r.id}"><span aria-hidden="true">${recEmo(r)}</span><span class="n">${esc(recName(r))}${isFormule(r) ? ' <small class="muted">modulable</small>' : ''}</span>
              <span class="k">${r0(t.kcal)} kcal</span><span class="muted" aria-hidden="true">✎</span></button>`; }).join('')}
          <div class="org-add">
            <button class="btn" data-newmeal="${c.id}">+ Plat</button>
            <button class="btn" data-newformule="${c.id}">+ Repas modulable</button>
          </div>
        </div>`).join('')}
      <button class="btn ghost" id="rAddCat" style="width:100%;margin-top:8px">+ Bloc</button>
    </details>`;

  // objectif en tête ; le compteur du jour n'apparaît que si on a noté quelque chose
  const avecBut = !!(targets && anyBudget);
  if(avecBut && !j.eaten.length) summary = `<div class="small muted but-rien">${isToday ? 'Rien de noté aujourd’hui' : 'Rien de noté ce jour-là'}. Noter tes repas est facultatif.</div>`;
  side.innerHTML = (avecBut ? butCard(T) : '') + summary + extrasHtml;
  lib.innerHTML = cleanHtml + setupHtml + `
    <button class="scanbtn" id="rScan"><span class="e" aria-hidden="true">📷</span>
      <span><b>Scanner un produit</b><small>Les valeurs du paquet, et combien en peser</small></span></button>
    <div class="blocks">${blocks.map(blockHtml).join('')}</div>
    <button class="btn ghost" id="rAddExtra" style="width:100%;margin:2px 0 12px">🍴 Ajouter un aliment hors plan</button>` + orgHtml;

  /* --- listeners --- */
  const el = page;
  el.querySelectorAll('[data-eat]').forEach(b=>b.addEventListener('click', ()=>bumpRecipe(b.dataset.eat, +1)));
  el.querySelectorAll('[data-undo]').forEach(b=>b.addEventListener('click', ()=>{
    const [rid, eid] = b.dataset.undo.split('|');
    if(Store.data.recipes.some(r=>r.id===rid)) bumpRecipe(rid, -1, eid);
    else { const jd = ensureDay(day); window.Water.removeAll(day, eid); jd.eaten = jd.eaten.filter(e=>e.id!==eid); touchDay(); render(); }
  }));
  el.querySelectorAll('[data-open]').forEach(b=>b.addEventListener('click', ()=>{
    const [rid, cid] = b.dataset.open.split('|'); openMeal(rid, cid);
  }));
  el.querySelectorAll('[data-edit]').forEach(d=>d.addEventListener('click', ()=>{
    const r = Store.data.recipes.find(x=>x.id===d.dataset.edit);
    if(isFormule(r)) editFormule(r.id); else editRecipe(d.dataset.edit);
  }));
  el.querySelectorAll('[data-newmeal]').forEach(b=>b.addEventListener('click', ()=>editRecipe(null, b.dataset.newmeal)));
  el.querySelectorAll('[data-newformule]').forEach(b=>b.addEventListener('click', ()=>editFormule(null, b.dataset.newformule)));
  const org = el.querySelector('details.org');
  if(org) org.addEventListener('toggle', ()=>{ orgOpen = org.open; });
  const on = (sel, fn)=>{ const x = el.querySelector(sel); if(x) x.addEventListener('click', ()=>fn(x)); };
  on('#rBut', openBut);
  on('#rButCo', ()=>{ const c = window.TDEE.conseilBut(Store.data.tdee); if(c && c.but) choisitBut(c.but, c.but.kcal); });
  on('#rButPas', x=>{ let k; appliqueBut(()=>{ k = window.TDEE.ajusteBut(+x.dataset.pas); }, ()=>'🎯 ' + mil(k) + ' kcal par jour, quantités adaptées'); });
  on('#rButAd', ()=>appliqueBut(null, ()=>'🎯 Quantités adaptées à ' + mil(dayTarget()) + ' kcal'));
  const cl = el.querySelector('#rClean');
  if(cl) cl.addEventListener('click', ()=>{
    const drop = new Set([...el.querySelectorAll('[data-old]')].filter(x=>x.checked).map(x=>x.dataset.old));
    cleanBase(drop);
  });
  const cn = el.querySelector('#rCleanNo');
  if(cn) cn.addEventListener('click', ()=>{ cleanLater = true; render(); });
  const su = el.querySelector('#rSetup');
  if(su) su.addEventListener('click', organizeDay);
  const sn = el.querySelector('#rSetupNo');
  if(sn) sn.addEventListener('click', ()=>{
    Store.data.settings = Store.data.settings || {};
    Store.data.settings.journeeNon = nowIso(); Store.save(); render();
    toast('OK — tu pourras régler des budgets dans « Organiser » en bas');
  });
  el.querySelectorAll('[data-delextra]').forEach(b=>b.addEventListener('click', ()=>{
    const jd = ensureDay(day);                       // re-résolu au clic
    const rendu = window.Water.removeAll(day, b.dataset.delextra);
    jd.eaten = jd.eaten.filter(e=>e.id!==b.dataset.delextra);
    touchDay(); render(); window.Water.refresh();
    toast('🗑 Retiré' + (rendu>0 ? ' · 💧 −' + rendu + ' ml' : ''));
  }));
  const catsChanged = ()=>{ Store.data.mealCatsUpdatedAt = nowIso(); Store.save(); render(); };
  el.querySelectorAll('[data-rencat]').forEach(h=>h.addEventListener('click', ()=>{
    const c = Store.data.mealCats.find(x=>x.id===h.dataset.rencat);
    const v = prompt('Nom du bloc :', c.nom);
    if(v && v.trim()){ c.nom = v.trim(); catsChanged(); }
  }));
  el.querySelectorAll('[data-cemo]').forEach(h=>h.addEventListener('click', ()=>{
    const c = Store.data.mealCats.find(x=>x.id===h.dataset.cemo);
    const v = prompt('Icône du bloc (un emoji) :', c.emo || '🍽️');
    if(v && v.trim()){ c.emo = Array.from(v.trim()).slice(0, 2).join(''); catsChanged(); }
  }));
  el.querySelectorAll('[data-cbud]').forEach(h=>h.addEventListener('click', ()=>{
    const c = Store.data.mealCats.find(x=>x.id===h.dataset.cbud);
    if(!T){ alert('Remplis d’abord 🔥 TDEE : le budget d’un bloc est une part de ta cible du jour.'); return; }
    const cur = c.part > 0 ? r0(c.part * T) : '';
    const v = prompt(`Budget du bloc « ${c.nom} » en kcal (ta cible du jour : ${r0(T)}).\nVide = bloc « en plus », sans budget.`, cur);
    if(v === null) return;
    const n = parseFloat(String(v).replace(',', '.'));
    if(String(v).trim() === '') c.part = null;
    else if(!Number.isFinite(n) || n <= 0 || n > T){ alert('Budget invalide.'); return; }
    else c.part = n / T;
    catsChanged();
  }));
  el.querySelectorAll('[data-cup]').forEach(b=>b.addEventListener('click', ()=>{
    const L = Store.data.mealCats, i = L.findIndex(x=>x.id===b.dataset.cup);
    if(i > 0){ [L[i-1], L[i]] = [L[i], L[i-1]]; catsChanged(); }
  }));
  el.querySelectorAll('[data-delcat]').forEach(b=>b.addEventListener('click', ()=>{
    const c = Store.data.mealCats.find(x=>x.id===b.dataset.delcat);
    const used = Store.data.recipes.some(r=>!r.deleted && r.cat===c.id);
    if(used){ alert('Ce bloc contient des plats : déplace-les (✎ sur le plat → Catégorie) ou supprime-les d’abord.'); return; }
    if(Store.data.mealCats.length<=1){ alert('Il faut au moins un bloc.'); return; }
    if(!confirm(`Supprimer le bloc « ${c.nom} » ?`)) return;
    Store.data.mealCats = Store.data.mealCats.filter(x=>x.id!==c.id);
    catsChanged();
  }));
  el.querySelector('#rAddCat').addEventListener('click', ()=>{
    const v = prompt('Nom du nouveau bloc (ex : Goûter) :');
    if(v && v.trim()){ Store.data.mealCats.push({id:uid(), nom:v.trim(), emo:'🍽️', part:null}); catsChanged(); }
  });
  el.querySelector('#rAddExtra').addEventListener('click', ()=>{
    foodPicker('Aliment hors plan', ajouteExtra);
  });
  el.querySelector('#rScan').addEventListener('click', ()=>ouvreScan(p=>ficheProduit(p)));
  cal.refresh();
}

/* ---- init ---- */
document.addEventListener('DOMContentLoaded', ()=>{
  day = todayKey();
  cal = createCalendar({
    button: document.getElementById('rDayBtn'),
    label:  document.getElementById('rDayLabel'),
    popup:  document.getElementById('rDayCal'),
    isSelectable: () => true,
    isMarked: k => { const jd=Store.data.journal[k]; return !!jd && Array.isArray(jd.eaten) && jd.eaten.length>0; },
    onSelect: k => { day = k; render(); }
  });
  cal.setSelected(day);

  document.addEventListener('pageshow', e=>{
    if(e.detail.page!=='repas') return;
    render();                                   // affichage immédiat
    // la teneur en eau des recettes déjà créées vient de la base : re-rendre une
    // fois qu'elle est chargée, sinon la ligne 💧 resterait absente au 1er affichage
    loadCiqual().then(()=>{
      if(document.getElementById('page-repas').classList.contains('active')) render();
    }).catch(()=>{});
  });
  document.addEventListener('storechange', ()=>{ if(document.getElementById('page-repas').classList.contains('active')) render(); });
  render();
  // Au démarrage, app.js a déjà émis 'pageshow' avant que ce listener existe :
  // si Repas est la page ouverte, on précharge la base et on re-rend pour que
  // la teneur en eau des recettes apparaisse sans attendre un changement d'onglet.
  if(document.getElementById('page-repas').classList.contains('active')){
    loadCiqual().then(()=>{
      if(document.getElementById('page-repas').classList.contains('active')) render();
    }).catch(()=>{});
  }
});

})();
