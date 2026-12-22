/* ===== Pack de départ « repas modulables » (profil principal) =====
   Proposé une seule fois dans l'onglet Repas, ajouté seulement sur demande.
   Valeurs pour 100 g, avec leur source :
   - CIQUAL 2020 (ANSES) quand l'aliment y figure — même nom exact que la base,
     pour que la teneur en eau soit retrouvée ;
   - étiquette du produit pour les marques (lue sur Yuka / Open Food Facts) :
     Skyr Pâturages 53 kcal · 8,9 g ; Be Nuts! 614 · 21 ; flocons Terres et
     céréales 371 · 12 ; croustillant fruits rouges choco 425 · 9,9 ;
     HappyVore steak gourmand 237 · 16 (OFF 3770016162012) ; HappyVore tenders
     266 · 9,7 (OFF 3667439000079) ; Le Gaulois émincés 135 · 23
     (OFF 3266980001858) ; Sacla arrabbiata 282 · 4,2 (fiche Auchan) ;
   - miel : valeur déjà saisie dans l'app ; sucre : 100 % glucides × 4 kcal/g ;
   - eau du robinet : CIQUAL (0 kcal, 100 % eau) ;
   - whey : valeur moyenne, À REMPLACER par celle du pot utilisé.
   Chaque aliment porte un « label » : le nom court affiché dans l'app
   (le nom complet reste celui de la base, pour l'export et l'eau).
   Protéines : « Poulet rôti » = émincés Le Gaulois (déjà cuits),
   « Steak végé » et « Tenders végé » = HappyVore.
   version 2 : noms courts, smoothie moitié lait / moitié eau.
   version 3 : smoothie 200 ml de lait + 200 ml d'eau (≈ 610 ml : tient dans
   un shaker de 700 ml).                                                     */
'use strict';
(function(){

const C = (nom, kcal100, prot100, eau100, label) => ({nom, kcal100, prot100, ...(eau100 != null ? {eau100} : {}), ...(label ? {label} : {})});
const g    = (f, qty, x) => ({...f, qty, ...(x||{})});
const unit = (f, n, ug, one, many, emo, x) => ({...f, qty:n*ug, units:n, unitG:ug, unitOne:one, unitMany:many, unitLabel:one, unitEmo:emo, ...(x||{})});
const ml   = (f, v, d, x) => ({...f, ml:v, density:d, qty:v*d, ...(x||{})});
const rien = label => ({nom:'Rien', label, kcal100:0, prot100:0, qty:0, fixe:true});

const PATES   = C('Pâtes sèches standard, crues', 336, 12.6, 17.1, 'Pâtes');
const RIZ     = C('Riz blanc, cru', 352, 7.4, 12.5, 'Riz');
const GNOCCHI = C('Gnocchi à la pomme de terre, cru', 176, 4.7, null, 'Gnocchis');
const POULET  = C('Poulet, filet, sans peau, cru', 110, 23.4, 75.1);
const STEAK   = C('Boeuf, steak haché 5% MG, cru', 130, 21.9, 74);
const GAULOIS = C('Émincés de filet de poulet rôti — Le Gaulois', 135, 23);
const HAPPY   = C('Steak végétal & gourmand — HappyVore', 237, 16);
const OEUFP   = C('Oeuf, au plat, frit, salé', 204, 14.3, 67.9);
const SAUMON  = C('Saumon, cru, élevage', 194, 20.5, 66.5);
const PORC    = C('Porc, filet, maigre, cru', 117, 21.2, 74.4);
const TENDERS = C('Tenders 100 % végétal — HappyVore', 266, 9.7);
const SACLA   = C('Sauce arrabbiata — Sacla', 282, 4.2, null, 'Sauce arrabbiata');
const HUILE   = C("Huile d'olive vierge extra", 900, 0.5, 0.1, 'Huile d’olive');
const LAIT    = C('Lait demi-écrémé, UHT', 47, 3.3, 89.4, 'Lait demi-écrémé');
const EAU     = C('Eau du robinet', 0, 0, 100, 'Eau');
const AVOINE  = C("Flocons d'avoine complets — Terres et céréales", 371, 12, null, 'Flocons d’avoine');
const BANANE  = C('Banane, pulpe, crue', 91, 1.1, 75.8, 'Banane');
const PB      = C('Pâte à tartiner cacahuète crémeux — Be Nuts! Andros', 614, 21, null, 'Beurre de cacahuète');
const MIEL    = C('Miel acacia', 327, 0.3, null, 'Miel');
const WHEY    = C('Whey (valeurs moyennes — mets celles de ton pot)', 380, 75);
const PAIN    = C('Pain de mie, complet', 262, 9.3, 35.4, 'Pain de mie complet');
const BEURRE  = C('Beurre à 82% MG, doux', 753, 0.7, 15.4, 'Beurre doux');
const SKYR    = C('Skyr nature — Pâturages', 53, 8.9, null, 'Skyr nature');
const CROUST  = C('Croustillant fruits rouges choco (bio)', 425, 9.9, null, 'Croustillant choco');
const FARINE  = C('Farine de blé tendre ou froment T45 (pour pâtisserie)', 356, 9.9, 11.3, 'Farine T45');
const OEUFC   = C('Oeuf, cru', 140, 12.7, 76.3, 'Œufs');
const SUCRE   = C('Sucre blanc', 400, 0, null, 'Sucre');

const banane1 = () => unit(BANANE, 1, 110, 'banane', 'bananes', '🍌');

/* féculents : même kcal que la 1re option (pâtes crues) ;
   protéines : même protéines que la 1re option (poulet), tenders fixes */
const feculents = gPates => [
  g(PATES, gPates, {label:'Pâtes'}),
  g(RIZ, gPates, {label:'Riz'}),
  g(GNOCCHI, gPates * 2, {label:'Gnocchis'})
];
const proteines = () => [
  g(POULET, 110, {label:'Filet de poulet'}),
  unit(STEAK, 1, 130, 'steak', 'steaks', '🥩', {label:'Steak haché'}),
  g(GAULOIS, 110, {label:'Poulet rôti'}),
  unit(HAPPY, 2, 100, 'steak', 'steaks', '🌱', {label:'Steak végé'}),
  unit(OEUFP, 4, 50, 'œuf', 'œufs', '🥚', {label:'Œufs au plat'}),
  g(SAUMON, 125, {label:'Saumon'}),
  g(PORC, 120, {label:'Filet de porc'}),
  g(TENDERS, 150, {label:'Tenders végé', fixe:true})
];

window.REPAS_PACK = {
  version: 3,
  recipes(){
    return [
      {nom:'🥡 Gamelle midi', cat:'repas',
       base:[ g(SACLA, 50), ml(HUILE, 5, 0.92) ],
       slots:[ {nom:'Féculent', match:'kcal', options:feculents(180)},
               {nom:'Protéine', match:'prot', options:proteines()} ]},
      {nom:'🍽️ Dîner maison', cat:'repas',
       base:[ ml(HUILE, 10, 0.92) ],
       slots:[ {nom:'Féculent', match:'kcal', options:feculents(150)},
               {nom:'Protéine', match:'prot', options:proteines()} ]},
      {nom:'🥤 Smoothie à emporter', cat:'matin',
       // moitié lait, moitié eau, 200 ml chacun (≈ 610 ml en tout : shaker de 700 ml) ;
       // 80 g d'avoine pour rester proche du budget de la matinée
       base:[ ml(LAIT, 200, 1.03), ml(EAU, 200, 1), g(AVOINE, 80), banane1(), g(PB, 30), g(MIEL, 20) ],
       slots:[ {nom:'Boost', match:'none', options:[ rien('Sans whey'), g(WHEY, 30, {label:'+ Whey'}) ]} ]},
      {nom:'🍞 Tartines banane', cat:'matin',
       items:[ unit(PAIN, 2, 25, 'tranche', 'tranches', '🍞'), g(BEURRE, 10), banane1() ]},
      {nom:'🥣 Bol de skyr', cat:'collation',
       items:[ g(SKYR, 200), g(AVOINE, 40), g(CROUST, 30), g(MIEL, 15) ]},
      {nom:'🥞 Crêpes œufs+ (la fournée)', cat:'collation',
       base:[ g(FARINE, 100), unit(OEUFC, 4, 50, 'œuf', 'œufs', '🥚'), ml(LAIT, 250, 1.03), ml(HUILE, 5, 0.92) ],
       slots:[ {nom:'Garniture', match:'none', options:[ rien('Nature'), g(SUCRE, 15, {label:'Sucre'}),
                                                       g(MIEL, 20, {label:'Miel'}), g(PB, 30, {label:'Cacahuète'}) ]} ]}
    ];
  }
};

})();
