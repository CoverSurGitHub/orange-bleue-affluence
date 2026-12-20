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
    if(f.deleted || !match(f.nom)) continue;
    out.push({type:'perso', nom:f.nom, kcal100:f.kcal, prot100:f.prot, defQty:100});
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
function syncFormule(rec){
  for(const s of rec.slots){
    if(!s.options.some(o=>o.id===s.sel)) s.sel = s.options[0] ? s.options[0].id : null;
    applyTarget(s);
  }
  rec.items = [...(rec.base||[]), ...rec.slots.map(selOpt).filter(o=>o && o.qty > 0)]
    .map(it=>JSON.parse(JSON.stringify(it)));
}
function optLabel(o){ return o ? (o.label || o.nom.split(',')[0].slice(0, 22)) : ''; }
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
/* nb de fois où un plat a été mangé ce jour */
function eatenCount(j, recipeId){
  return j.eaten.filter(x=>x.type==='recipe' && x.recipeId===recipeId).reduce((n,e)=>n + e.count, 0);
}
/* ⚠️ Toujours re-résoudre depuis le store au moment de l'action : une synchro
   peut avoir remplacé les objets entre l'affichage et le clic. */
async function bumpRecipe(recipeId, delta){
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
  else { const mine = j.eaten.filter(x=>x.type==='recipe' && x.recipeId===rec.id); e = mine[mine.length-1]; }  // « − » retire la dernière portion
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
  touchDay(); render();
  window.Water.refresh();
  const tot = dayTotals(ensureDay(day));
  if(delta > 0) toast('🍽️ ' + esc(e.nom) + ' ×' + left + ' — ' + Math.round(tot.kcal) + ' kcal' + eauMsg);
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
        <div>${f.type==='perso'?'⭐ ':''}${esc(f.nom)}</div>
        <div class="sub">${r0(f.kcal100)} kcal · ${r1(f.prot100)} g prot <span class="muted">/100 g</span></div>
      </div>`).join('');
    res.style.display='block';
    res.querySelectorAll('.fs-item').forEach(el=>el.addEventListener('click', ()=>{
      const f = list[+el.dataset.i];
      const a = askQty(f.nom, prevFor ? prevFor(f) : null);
      if(!a) return;
      onPick({id:uid(), nom:f.nom, kcal100:f.kcal100, prot100:f.prot100,
              ...(typeof f.eau100 === 'number' ? {eau100:f.eau100} : {}), ...a});
      close();
    }));
  }
  q.addEventListener('input', runSearch);
  q.focus();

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

/* ---- tap sur une option depuis l'écran Repas ---- */
function pickOption(recId, slotId, optId){
  const rec = Store.data.recipes.find(r=>r.id===recId);          // re-résolu au clic
  if(!isFormule(rec)) return;
  const s = rec.slots.find(x=>x.id===slotId);
  const o = s && s.options.find(x=>x.id===optId);
  if(!o) return;
  let msg;
  if(s.sel === o.id){
    if(!(o.kcal100 > 0) && !(o.prot100 > 0)) return;
    const a = askQty(o.nom, o); if(!a) return;
    clearQty(o); Object.assign(o, a);
    if(matches(s) && !o.fixe) s.target = slotVal(s, o);
    syncFormule(rec);
    msg = '✎ ' + esc(optLabel(o)) + ' ' + qtyShort(o) + (matches(s) && !o.fixe ? ' · les autres options suivent' : '');
  } else {
    s.sel = o.id;
    syncFormule(rec);
    msg = '🔁 ' + esc(optLabel(o)) + (qtyShort(o) ? ' ' + qtyShort(o) : '') +
          (matches(s) && !o.fixe ? (s.match === 'kcal' ? ' · mêmes kcal' : ' · mêmes prot') : '');
  }
  rec.updatedAt = nowIso();
  const t = recipeTotals(rec);
  Store.save(); render();
  toast(msg + ' → ' + r0(t.kcal) + ' kcal · ' + r1(t.prot) + ' g prot');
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

/* ---- pack de départ (profil principal uniquement, sur demande) ---- */
function addPack(){
  const P = window.REPAS_PACK;
  if(!P){ alert('Pack indisponible.'); return; }
  const d = Store.data;
  let cat = d.mealCats.find(c=>/matin|petit/i.test(c.nom));
  if(!cat){ cat = {id:uid(), nom:'Matin'}; d.mealCats.unshift(cat); d.mealCatsUpdatedAt = nowIso(); }
  const catOf = k => k === 'matin' ? cat.id : k === 'collation' ? (d.mealCats.find(c=>c.id==='mc2') || d.mealCats[d.mealCats.length-1]).id
                                            : (d.mealCats.find(c=>c.id==='mc1') || d.mealCats[0]).id;
  const fresh = it => ({...JSON.parse(JSON.stringify(it)), id:uid()});
  let n = 0;
  for(const p of P.recipes()){
    const rec = {id:uid(), nom:p.nom, cat:catOf(p.cat), updatedAt:nowIso()};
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
  Store.save(); render();
  toast('✨ ' + n + ' repas ajoutés — touche une option pour changer (pâtes ↔ riz, poulet ↔ steak…)');
}

/* ---- rendu principal ---- */
function render(){
  const j = ensureDay(day);
  const side = document.getElementById('rSide');
  const lib  = document.getElementById('rLib');
  const page = document.getElementById('page-repas');
  const tdee = Store.data.tdee;
  const targets = (window.TDEE && tdee) ? window.TDEE.targets(tdee) : null;
  const tot = dayTotals(j);
  const isToday = day === todayKey();

  /* médiane des 7 derniers jours : l'objectif se juge sur la semaine, pas sur un jour */
  const med = median7();
  const medLine = med ? (()=>{
    const ok = targets && med.kcal >= targets.kcal * 0.98;
    return `<div class="small" style="margin-top:8px;color:${!targets ? 'var(--muted)' : ok ? 'var(--good)' : 'var(--warn)'}">📊 Médiane des 7 derniers jours : <b>${r0(med.kcal)} kcal</b>`
      + (targets ? ` · cible ${r0(targets.kcal)} ${ok ? '✅' : '(−' + r0(targets.kcal - med.kcal) + ')'}` : '')
      + ` <span class="muted">· ${med.n} jour${med.n>1?'s':''} saisi${med.n>1?'s':''}</span></div>`;
  })() : '';

  /* jauges */
  let gauges;
  if(targets){
    const pk = Math.min(100, tot.kcal/targets.kcal*100);
    const rest = targets.kcal - tot.kcal;
    /* Barre protéines : remplie par rapport au besoin MAX, repère (tick) au niveau du min.
       Bleu = sous le min · vert = dans la zone min–max · orange = au-delà du max. */
    const underMin = tot.prot < targets.protMin;
    const overMax  = tot.prot > targets.protMax;
    const pp = Math.min(100, tot.prot/targets.protMax*100);
    const minPos = targets.protMin/targets.protMax*100;
    const protColor = underMin ? 'var(--line)' : overMax ? 'var(--warn)' : 'var(--good)';
    const protMsg = underMin ? 'encore '+r1(targets.protMin-tot.prot)+' g pour le min'
                  : overMax  ? '⚠️ +'+r1(tot.prot-targets.protMax)+' g au-delà du repère'
                  : 'dans la zone 👌';
    gauges = `
      <div class="card" style="position:sticky;top:0;z-index:10">
        <div class="gauge"><i style="width:${pk}%" class="${tot.kcal>targets.kcal?'over':''}"></i></div>
        <div class="gauge-l"><span>🔥 <b style="color:var(--text)">${r0(tot.kcal)}</b> / ${r0(targets.kcal)} kcal</span>
          <span>${rest>=0 ? r0(rest)+' restantes' : '⚠️ +'+r0(-rest)+' au-dessus'}</span></div>
        <div class="gauge" style="margin-top:8px">
          <i style="width:${pp}%;background:${protColor}"></i>
          <span class="tick" style="left:${minPos}%"></span>
        </div>
        <div class="gauge-l"><span>🥩 <b style="color:var(--text)">${r1(tot.prot)}</b> / ${r0(targets.protMax)} g prot · min ${r0(targets.protMin)} ${underMin?'':'✅'}</span>
          <span class="muted">${protMsg}</span></div>
        ${medLine}
      </div>`;
  } else {
    gauges = `<div class="card"><div class="small muted">💡 Configure ton TDEE (onglet 🔥) pour voir tes jauges d'objectif kcal/protéines.</div>
      <div class="gauge-l" style="margin-top:6px"><span>🔥 <b style="color:var(--text)">${r0(tot.kcal)}</b> kcal</span>
      <span>🥩 <b style="color:var(--text)">${r1(tot.prot)}</b> g prot</span></div>${medLine}</div>`;
  }

  /* extras du jour (aliments ponctuels) */
  const extras = j.eaten.filter(e=>e.type==='food');
  const extrasHtml = extras.length ? `
    <div class="card">
      <h2>🍴 Extras ${isToday?"d'aujourd'hui":'du '+esc(labelForKey(day,false))}</h2>
      <div class="list">
        ${extras.map(e=>`
          <div class="li-row">
            <div class="grow"><div class="name">${esc(e.nom)}</div>
              <div class="sub">${e.count>1?'×'+e.count+' · ':''}${esc(qtyText(e))}</div></div>
            <div class="val">${r0(e.kcal*e.count)} <small>kcal</small><br><span class="small" style="font-weight:400">${r1(e.prot*e.count)} g prot</span></div>
            <button class="li-x" data-delextra="${e.id}">✕</button>
          </div>`).join('')}
      </div>
    </div>` : '';

  /* bibliothèque par catégories */
  const recipes = Store.data.recipes.filter(r=>!r.deleted);
  const catsHtml = Store.data.mealCats.map(c=>{
    const meals = recipes.filter(r=>r.cat===c.id || (!r.cat && c===Store.data.mealCats[0]));
    return `
    <div class="card">
      <div class="row" style="margin-bottom:6px">
        <h2 style="margin:0" data-rencat="${c.id}" title="Renommer">${esc(c.nom)} <span class="muted small">✎</span></h2>
        <button class="li-x" data-delcat="${c.id}" title="Supprimer la catégorie">🗑</button>
      </div>
      <div class="list">
        ${meals.length ? meals.map(rec=>{
          const formule = isFormule(rec);
          if(formule) syncFormule(rec);            // affichage seulement : rien n'est enregistré ici
          const t = recipeTotals(rec);
          const n = eatenCount(j, rec.id);
          const fHtml = formule ? `
            <div class="fslots">
              ${rec.slots.map(s=>`
                <div class="fslot"><span class="fslot-l">${esc(s.nom)}</span>
                  ${s.options.map(o=>`<button class="fchip ${o.id===s.sel?'on':''}" data-fopt="${rec.id}|${s.id}|${o.id}"
                     aria-pressed="${o.id===s.sel}" aria-label="${esc(s.nom)} : ${esc(optLabel(o))}${qtyShort(o)?' '+qtyShort(o):''}${o.id===s.sel?' (choisi — toucher pour régler la quantité)':''}">${esc(optLabel(o))}${
                       qtyShort(o) ? ` <small>${qtyShort(o)}</small>` : ''}${o.id===s.sel && (o.kcal100>0||o.prot100>0) ? ' <small>✎</small>' : ''}</button>`).join('')}
                </div>`).join('')}
              ${n ? `<div class="small muted" style="margin-top:2px">Compté : ${j.eaten.filter(x=>x.type==='recipe'&&x.recipeId===rec.id)
                     .map(x=>esc(x.vlabel || x.nom) + ' ×' + x.count).join(' · ')}</div>` : ''}
            </div>` : '';
          return `
          <div class="li-row ${n?'sel':''} ${formule?'formule':''}">
            <div class="grow" data-edit="${rec.id}" title="Modifier">
              <div class="name">${esc(rec.nom)}</div>
              <div class="sub">${r0(t.kcal)} kcal · ${r1(t.prot)} g prot${
                (()=>{ const m=window.Water.mode(); if(m==='off') return '';
                       const ml=r0(waterOfItems(rec.items,m)); return ml>0 ? ' · 💧 '+ml+' ml' : ''; })()
              }</div>
            </div>
            ${n?`<button class="btn" data-minus="${rec.id}" style="min-width:44px;padding:6px" aria-label="Retirer une portion de ${esc(rec.nom)}">−</button>
                 <b style="min-width:26px;text-align:center" aria-label="${n} portion(s)">×${n}</b>`:''}
            <button class="btn ${n?'':'primary'}" data-plus="${rec.id}" style="min-width:48px;padding:6px 10px" aria-label="Ajouter une portion de ${esc(rec.nom)}">＋</button>
            ${fHtml}
          </div>`; }).join('')
        : '<div class="empty" style="padding:14px 4px"><span class="emo">🍳</span>Aucun plat ici — crée le premier ci-dessous.</div>'}
      </div>
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="btn" data-newmeal="${c.id}" style="flex:1">+ Nouveau plat</button>
        <button class="btn" data-newformule="${c.id}" style="flex:1" title="Un plat avec des choix : pâtes ou riz, poulet ou steak…">+ Repas modulable</button>
      </div>
    </div>`;
  }).join('');

  const st = Store.data.settings || {};
  const showPack = Store.activeId === 'p1' && window.REPAS_PACK && !st.packRepas && !st.packRepasNon
                   && !recipes.some(isFormule);
  const packHtml = showPack ? `
    <div class="card" style="outline:1.5px solid var(--accent)">
      <h2 style="margin-top:0">✨ Tes repas, version modulable</h2>
      <div class="small" style="line-height:1.5">6 repas prêts, calibrés sur ce que tu manges : gamelle du midi, dîner, smoothie à emporter, tartines banane, bol de skyr, crêpes.
        Dans la gamelle et le dîner, un tap passe des pâtes au riz ou aux gnocchis (grammes recalculés pour garder les mêmes kcal), ou du poulet au steak, aux œufs, au saumon… (mêmes protéines).
        <br><span class="muted">Tes plats actuels ne sont pas touchés.</span></div>
      <div style="display:flex;gap:8px;margin-top:10px">
        <button class="btn primary" id="rPackAdd" style="flex:2">Ajouter les 6 repas</button>
        <button class="btn" id="rPackNo" style="flex:1">Non merci</button>
      </div>
    </div>` : '';

  side.innerHTML = gauges + extrasHtml;
  lib.innerHTML = packHtml + catsHtml + `
    <div style="display:flex;gap:8px">
      <button class="btn ghost" id="rAddCat" style="flex:1">+ Catégorie</button>
      <button class="btn ghost" id="rAddExtra" style="flex:1">🍴 + Extra (aliment ponctuel)</button>
    </div>`;

  /* listeners (sur toute la page : jauges à gauche, bibliothèque à droite) */
  const el = page;
  el.querySelectorAll('[data-plus]').forEach(b=>b.addEventListener('click', ()=>bumpRecipe(b.dataset.plus, +1)));
  el.querySelectorAll('[data-minus]').forEach(b=>b.addEventListener('click', ()=>bumpRecipe(b.dataset.minus, -1)));
  el.querySelectorAll('[data-edit]').forEach(d=>d.addEventListener('click', ()=>{
    const r = Store.data.recipes.find(x=>x.id===d.dataset.edit);
    if(isFormule(r)) editFormule(r.id); else editRecipe(d.dataset.edit);
  }));
  el.querySelectorAll('[data-newmeal]').forEach(b=>b.addEventListener('click', ()=>editRecipe(null, b.dataset.newmeal)));
  el.querySelectorAll('[data-newformule]').forEach(b=>b.addEventListener('click', ()=>editFormule(null, b.dataset.newformule)));
  el.querySelectorAll('[data-fopt]').forEach(b=>b.addEventListener('click', ()=>{
    const [rid, sid, oid] = b.dataset.fopt.split('|'); pickOption(rid, sid, oid);
  }));
  const pAdd = el.querySelector('#rPackAdd');
  if(pAdd) pAdd.addEventListener('click', addPack);
  const pNo = el.querySelector('#rPackNo');
  if(pNo) pNo.addEventListener('click', ()=>{
    Store.data.settings = Store.data.settings || {};
    Store.data.settings.packRepasNon = nowIso(); Store.save(); render();
  });
  el.querySelectorAll('[data-delextra]').forEach(b=>b.addEventListener('click', ()=>{
    const jd = ensureDay(day);                       // re-résolu au clic
    const rendu = window.Water.removeAll(day, b.dataset.delextra);
    jd.eaten = jd.eaten.filter(e=>e.id!==b.dataset.delextra);
    touchDay(); render(); window.Water.refresh();
    toast('🗑 Extra retiré' + (rendu>0 ? ' · 💧 −' + rendu + ' ml' : ''));
  }));
  el.querySelectorAll('[data-rencat]').forEach(h=>h.addEventListener('click', ()=>{
    const c = Store.data.mealCats.find(x=>x.id===h.dataset.rencat);
    const v = prompt('Nom de la catégorie :', c.nom);
    if(v && v.trim()){ c.nom=v.trim(); Store.data.mealCatsUpdatedAt=nowIso(); Store.save(); render(); }
  }));
  el.querySelectorAll('[data-delcat]').forEach(b=>b.addEventListener('click', ()=>{
    const c = Store.data.mealCats.find(x=>x.id===b.dataset.delcat);
    const used = Store.data.recipes.some(r=>!r.deleted && r.cat===c.id);
    if(used){ alert('Cette catégorie contient des plats — déplace-les ou supprime-les d\'abord.'); return; }
    if(Store.data.mealCats.length<=1){ alert('Il faut au moins une catégorie.'); return; }
    if(!confirm(`Supprimer la catégorie « ${c.nom} » ?`)) return;
    Store.data.mealCats = Store.data.mealCats.filter(x=>x.id!==c.id);
    Store.data.mealCatsUpdatedAt = nowIso(); Store.save(); render();
  }));
  el.querySelector('#rAddCat').addEventListener('click', ()=>{
    const v = prompt('Nom de la nouvelle catégorie (ex : Petit-déj) :');
    if(v && v.trim()){
      Store.data.mealCats.push({id:uid(), nom:v.trim()});
      Store.data.mealCatsUpdatedAt = nowIso(); Store.save(); render();
    }
  });
  el.querySelector('#rAddExtra').addEventListener('click', ()=>{
    foodPicker('Extra — aliment ponctuel', item=>{
      const mlEau = Math.round(waterOfItem(item, window.Water.mode()));
      ensureDay(day).eaten.push({id:item.id, type:'food', nom:item.nom, qty:item.qty,
        units:item.units, unitLabel:item.unitLabel, unitOne:item.unitOne, unitMany:item.unitMany,
        unitEmo:item.unitEmo, ml:item.ml, eau100:item.eau100, eauMl:mlEau,
        kcal:item.kcal100*item.qty/100, prot:item.prot100*item.qty/100, count:1});
      if(mlEau > 0) window.Water.addFromMeal(day, item.id, mlEau, item.nom, '🥤');
      touchDay(); render(); window.Water.refresh();
      if(mlEau > 0) toast('🍴 ' + esc(item.nom) + ' · 💧 +' + mlEau + ' ml');
    });
  });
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
