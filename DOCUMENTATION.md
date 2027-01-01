# Ma salle & moi — documentation complète

Application web personnelle, **mobile-first**, sans backend ni compte à créer.
Elle réunit le suivi de la salle de sport, le suivi corporel/nutritionnel et un
espace de couple.

| | |
|---|---|
| **En ligne** | https://coversurgithub.github.io/orange-bleue-affluence/ |
| **Dépôt** | `CoverSurGitHub/orange-bleue-affluence` (public) |
| **Version** | `mshugh6g` (affichée dans ⚙️ Réglages) |
| **Stack** | HTML/CSS/JS natifs — **zéro dépendance, zéro CDN**, tout auto-hébergé |
| **Hébergement** | GitHub Pages (gratuit) |
| **Données** | `localStorage` + coffre synchronisé sur la branche `data` du dépôt |

---

## 1. Point de départ

L'application L'Orange Bleue affiche le nombre de personnes présentes **à
l'instant présent**, sans historique. Impossible de savoir si 19 h est chargé,
ou quel jour est le plus calme.

Le projet est né de là, puis s'est étendu au suivi perso (poids, repas, besoins
caloriques), aux profils multiples, et à un espace partagé à deux.

---

## 2. Les 5 sections

### 🏋️ Salle — affluence + assiduité

**Affluence en direct et historique.** Un capteur interroge l'API publique de
L'Orange Bleue toutes les 10 minutes et archive chaque relevé.

- **Onglet 📏 Mesuré** — courbe du jour choisi
  - bascule **Heures** (vue d'ensemble) / **Minutes** (graphe élargi, défilement horizontal, points bien espacés)
  - **un point par mesure** ; tap/clic → bulle avec **l'heure exacte et le nombre de visiteurs**
  - sélection du jour par **calendrier** (les jours avec données sont mis en évidence)
- **Onglet 🔀 Comparer** — courbes superposées, légende cliquable pour masquer/afficher
  - *Jours d'une semaine* — les 7 jours d'une semaine, une couleur chacun
  - *Même jour, plusieurs semaines* — tous les vendredis entre eux, par exemple
  - *Semaines entières* — axe lundi→dimanche, une courbe par semaine
- **📆 Mes séances** — assiduité personnelle
  - gros bouton **« J'y suis allé aujourd'hui »** (re-tap pour annuler)
  - calendrier mensuel : tape n'importe quel jour passé pour le marquer/démarquer
  - **vue « Régularité »** annuelle façon heatmap (une colonne = une semaine)
  - compteurs : cette semaine · ce mois · moyenne/semaine (sur 8 semaines) · **semaines d'affilée**

> Le « semaines d'affilée » plutôt que « jours d'affilée » est volontaire : les
> jours de repos font partie d'un bon entraînement.

### ⚖️ Poids

- Saisie d'une pesée, **date du jour pré-sélectionnée** mais modifiable (calendrier)
- Courbe avec **moyenne mobile 7 jours** (lisse les variations d'eau/sel)
- Écarts 7 j / 30 j, poids de départ, objectif optionnel affiché sur le graphe
- Liste des dernières pesées, suppression possible

### 🍽️ Repas — bibliothèque de plats

Conçu pour **ne rien avoir à ressaisir chaque jour**.

- **Jauges d'objectif collées en haut** de l'écran
  - 🔥 **kcal** consommées / cible, avec le restant (ou le dépassement)
  - 🥩 **protéines** : la barre se remplit par rapport au **besoin maximum**, un
    **repère** marque le minimum, et trois couleurs — bleu (sous le minimum),
    vert (dans la zone), orange (au-delà du maximum conseillé)
- **Catégories personnalisables** (Repas, Collations… renommables, ajoutables)
  contenant tes **plats** préparés à l'avance
- **Un tap sur ＋ = « je l'ai mangé »** → la jauge avance. Re-tap = ×2. Bouton − pour retirer.
- **🍴 Extra** pour un aliment ponctuel hors recette
- **Historique par date** : les valeurs sont **figées au moment du tap**, donc
  modifier une recette ne réécrit jamais les journées passées — *sauf le jour
  affiché, qui se met à jour immédiatement* (le comportement attendu quand on
  ajuste ce qu'on est en train de manger)

**Saisie des quantités — intelligente selon l'aliment :**

| Type | Saisie | Exemple |
|---|---|---|
| Par défaut | grammes | `⚖ 150 g` |
| **Œufs** | à l'unité | `🥚 3 œufs (150 g)` — entier ≈50 g, jaune ≈17 g, blanc ≈33 g |
| **Fruits unitaires** | à l'unité | `🍌 2 bananes (220 g)` — banane, pomme, poire, orange, clémentine, kiwi, pêche, nectarine, abricot, prune, fraise, cerise, tomate, avocat, datte, figue, mangue |
| **Liquides** | millilitres | `🥛 250 ml (258 g)` — converti par densité : lait 1,03 · huile 0,92 · sirop 1,32 · autres 1,00 |

Garde-fous : *jus d'orange* → ml (pas « nombre d'oranges »), *pomme de terre* →
grammes (pas une pomme), compotes/confitures/fruits secs/poudres → grammes.
**Partout**, taper `160g` force les grammes.

Chaque ingrédient affiche **kcal ET protéines**, et la puce de quantité est
cliquable pour modifier (`⚖ 150 g ✎`).

**Journée en blocs** (depuis le 20 décembre 2026) — l'écran Repas est rangé par
moments de la journée. Les catégories sont devenues des **blocs** (`mealCats` :
`emo`, `part`).

- `part` = fraction de la cible du jour (Matin 11 % · Matinée 30 % · Midi 33 % ·
  Soir 26 %). Le budget suit donc la cible quand elle change. Un bloc sans `part`
  est un bloc « en plus » (Rattrapage) : ses plats s'affichent en petites cartes
  avec un ＋ direct.
- Chaque bloc montre **un** plat : le plat habituel (`settings.blockSel`, mis à
  jour à chaque « Mangé »), son écart au budget (✅ à ±8 %, sinon +/− kcal), un
  bouton **✓ Mangé** (1 tap, avec « Annuler » dans le toast) et **🔁 Changer**.
- Le résumé en haut affiche le mangé, et « En suivant tes blocs, tu finis à… » :
  pour chaque bloc à budget, ce qui est mangé, sinon le plat habituel, plus le
  rattrapage et le hors plan.
- **Fiche d'un plat** (`openMeal`) : les autres plats du bloc en puces, le total
  (fixe en haut pendant le défilement) comparé au budget, chaque choix en tuiles
  avec icône, grammes et kcal, un stepper −/+ pour la quantité, et « ✓ J'ai mangé
  ça ».
- **Mon objectif** (carte en haut de Repas, profils qui ont des blocs à budget) :
  un seul objectif = direction + kcal **fixes** + poids visé + date de fin. Il
  vit dans `tdee` (`objectif`, `ciblePerso`, `butKg`, `butDepuis`, `butJusqua`),
  fusionné en « le plus récent gagne ». Calculs dans `tdee.js` : `BUTS`,
  `butsPour` (propositions chiffrées ; maintien et prise arrondis à la centaine
  du dessous ; aucune perte proposée vers un IMC sous 18,5), `conseilBut`
  (prise > 0,5 % du poids par semaine → stabiliser ; stabilisation finie →
  prise lente), `bilanBut`.
  - **La balance corrige, pas le journal** : noter ses repas est facultatif. Le
    bilan tombe 14 jours après le choix (pente sur 28 jours au plus, au moins
    4 pesées étalées sur 12 jours) et propose ±150 kcal si besoin.
  - **« Adapter mes quantités »** (`adapteQuantites`) : les plats fixes
    (tartines, smoothie) gardent leur recette, les plats à féculent se partagent
    le reste de la cible (`mealCats[].part` recalculées) et leur calage est
    remis. Tout changement d'objectif le fait aussi. Annulable (8 s).
  - `goalKg()` (app.js) donne le poids visé partout : `tdee.butKg`, sinon
    l'ancien `settings.objectifPoids`.
  - Le compteur du jour ne s'affiche que si quelque chose est noté, et chaque
    bloc montre les quantités à peser.
- **Scanner un produit** (`scan.js` + « Produits scannés » dans `repas.js`) :
  caméra → code-barres → fiche → « où le mettre ».
  - **Lecture** : `BarcodeDetector` du téléphone s'il existe (Android), sinon
    zxing en WebAssembly (`assets/lib/`, ~1 Mo, chargé à l'ouverture du scanner ;
    licences dans `assets/lib/LICENCES.txt`). Clé de contrôle vérifiée et même
    code lu 2 fois. Secours : photo, ou saisie des chiffres.
  - **Valeurs** : Open Food Facts (ODbL, à citer). Base participative, donc
    `doutes()` recalcule les kcal depuis les macros (et les kJ) : une fiche
    incohérente est bloquée tant qu'elle n'est pas corrigée ou confirmée.
    Aussi bloqués : kcal hors de la plage du type de produit (`PLAGES`, et
    l'alerte « very-low/high-for-category-energy » de la base), nom et
    catégories contradictoires. `repare()` recalcule des kcal mal saisies quand
    les kJ et les nutriments concordent. `fiab` : 'sur' (rien à vérifier) ou
    'moyen'. Mesuré en janvier 2027 sur 400 produits très scannés en France :
    85 % sûrs, 2 % réparés, 1 % moyens, 4 % bloqués, 7 % incomplets.
    Produit absent ou incomplet → saisie de 3 infos, mémorisée.
  - **Placement** (`placesPour`) : `nature()` déduit le rôle des catégories.
    Féculent / protéine → option du choix équivalent, quantité calculée par
    `syncFormule` (plafond 450 g, steaks en pièces). Même sorte d'ingrédient
    (avoine, skyr, huile…) → remplace les valeurs, garde la quantité. Sinon
    « en plus aujourd'hui ».
  - **Mémoire** : `foods` avec `id = 'ean' + code` (pas de doublon entre
    appareils) ; les options portent `code`, `cuisson` (pâtes/riz secs).
    `gardeProduit` répercute une correction partout où le produit sert.
  - Une mise à jour du pack garde les options scannées, mais remet les
    ingrédients fixes aux valeurs du pack.
- **Calage sur le budget** (`rec.fit`) : le 1er choix « ≈ mêmes kcal » (le
  féculent) prend la quantité qui amène le plat au budget du bloc, bornée par
  `slot.min`/`slot.max` (kcal ; 100 à 200 g de pâtes crues, `setFitBounds`,
  recalculées à chaque passage). Si la protéine choisie est trop calorique pour
  tenir le budget même avec le féculent au minimum (2 steaks végétaux, 4 œufs
  au plat…), sa portion baisse d'un cran (1 unité ou 10 g) tant que le plat
  garde au moins 25 g de protéines (`FIT_PROT_MIN`) ; seulement pour une option
  recalculée à chaque passage, jamais une quantité fixe 📌, donc rien n'est
  enregistré. Les tuiles de protéine affichent la portion qu'on obtient
  vraiment en les choisissant. Toucher le stepper du féculent (ou de la
  protéine réduite) coupe le calage ; le bouton 🎯 le remet.
- **Poids cru ⇄ cuit** : bascule dans la fiche (préférence de l'appareil,
  `ob.vueCuit`, cru par défaut), affichée seulement si le plat contient un
  aliment convertible. Affichage seul : les calculs restent sur le cru.
  Rapports poids cuit / poids cru tirés de CIQUAL 2020 (`COOK_RULES`) — par les
  kcal pour les féculents (pâtes ×2,67, complètes ×2,76, riz blanc ×2,43,
  thaï/basmati ×3,02, complet ×2,22), par les protéines pour viandes et poisson
  (poulet ×0,78, steak haché ×0,86, porc ×0,75, saumon ×0,80). Seuls les noms
  qui disent « cru(e)(s) » sont convertis ; gnocchis et aliments à l'unité non.
- Icônes déduites du nom (`EMO_RULES`), noms courts (`SHORT_RULES`) : rien à saisir.
- « Organiser mes blocs et mes plats » (repliable, en bas) : icône, nom, budget en
  kcal, ordre, plats de chaque bloc, + Plat / + Repas modulable, + Bloc.
- « Range ta journée en blocs » : carte proposée une fois au profil principal.
  Elle ajoute le pack si besoin, crée Matinée et Soir, renomme Repas → Midi et
  Collations → Rattrapage, range les plats du pack et les smoothies, et active le
  calage sur la gamelle et le dîner. Rien n'est supprimé.

**Repas modulables** (depuis le 20 décembre 2026) — un plat = une partie fixe
+ des **choix** (Féculent, Protéine, Garniture…), chacun avec plusieurs options.

- Sur l'écran Repas, les options s'affichent en boutons sous le plat : **un tap
  choisit** une option, **un 2ᵉ tap** sur l'option choisie règle sa quantité.
- **Équivalence** par choix : « ≈ mêmes kcal », « ≈ mêmes protéines » ou
  « quantités libres ». Le choix garde une valeur cible (`slot.target`) et chaque
  option prend les grammes qui la donnent : 180 g de pâtes crues → 172 g de riz
  cru → 344 g de gnocchis, tous à 605 kcal. Régler la quantité de l'option
  choisie déplace la cible pour toutes. 📌 = quantité fixe, jamais recalculée
  (ex : une boîte de tenders). Les aliments à l'unité restent entiers (œufs,
  steaks).
- Chaque combinaison mangée est une ligne du journal (`variant`, `vlabel`),
  figée au moment du tap. ＋ ajoute la combinaison affichée ; − retire la
  dernière portion. Modifier le repas ne touche pas aux portions déjà comptées.
- Côté données, `rec.items` reste **toujours** la combinaison actuelle (base +
  options choisies) : totaux, eau, synchro et export IA n'ont rien de spécial à
  faire. L'export liste en plus toutes les options, et n'applique pas le
  détecteur de dérive (les portions varient par construction).
- **Pack de départ** (`assets/pack.js`) : 6 repas proposés une fois au profil
  principal (`p1`), ajoutés seulement sur demande. Sources des valeurs en tête du
  fichier (CIQUAL 2020, étiquettes produits, Open Food Facts). Chaque aliment a
  un `label` (nom court affiché) ; le nom complet reste celui de la base.
  `REPAS_PACK.version` = 3 (v2 : noms courts, smoothie moitié lait / moitié eau
  + 80 g d'avoine, tenders 150 g ; v3 : smoothie 200 ml de lait + 200 ml d'eau,
  ≈ 610 ml pour tenir dans un shaker de 700 ml) ; `settings.packV` retient la
  version installée.
- **Repartir propre** (`cleanBase`) : carte affichée au profil qui a le pack
  (`settings.packRepas`) tant qu'il reste d'autres plats ou que le pack est
  périmé. Elle liste les anciens plats (tous cochés, décochables), puis :
  met à jour les 6 plats du pack **sur place** (même id, mêmes choix et
  réglages de calage, options perso gardées) pour que les jours notés restent
  rattachés ; marque les plats cochés `deleted` (le journal garde ses valeurs
  figées, et leurs portions restent dans leur bloc) ; range la journée si elle
  ne l'était pas ; pose `settings.basePropre`. « Annuler » (9 s) remet les
  plats, les blocs et `packV` comme avant. « Plus tard » la masque jusqu'au
  prochain chargement.
- **Médiane des 7 derniers jours** sous les jauges (jours saisis, aujourd'hui
  exclu, au moins 3 jours) : verte à partir de 98 % de la cible.

### 🔥 TDEE — besoins énergétiques

Refait le 20 octobre 2026 sur les références européennes et françaises.

**Métabolisme de base** : équations de **Henry (2005)**, dites « Oxford », avec
poids et taille. Ce sont celles que le SACN (Royaume-Uni, 2011) puis l'EFSA
(Union européenne, 2013) ont retenues, parce qu'elles prédisent le mieux le
métabolisme mesuré. Coefficients : rapport SACN 2011, tableau 18. Mifflin-St
Jeor reste affichée en comparaison, Katch-McArdle aussi si un % de masse grasse
est renseigné.

**Niveau d'activité (PAL)** : échelle de l'EFSA.

| PAL | Niveau | Repère |
|---|---|---|
| 1,4 | Peu actif | études ou travail assis, peu de marche, pas de sport régulier |
| 1,6 | Modérément actif | assis la journée, mais 3 à 4 séances de sport par semaine ou une bonne marche chaque jour |
| 1,8 | Actif | debout une bonne partie de la journée, ou sport presque tous les jours |
| 2,0 | Très actif | métier physique, ou entraînement intense tous les jours |

L'ancienne échelle (×1,2 à ×1,9) venait des manuels de musculation. Son
« sédentaire » à 1,2 correspond, selon l'EFSA, à des personnes en fauteuil qui ne
marchent pas, mesurées en chambre calorimétrique ; le plancher d'une vie
ordinaire est 1,35 à 1,4. Les profils existants sont convertis à la volée
(1,2 → 1,4 ; 1,375 et 1,55 → 1,6 ; 1,725 → 1,8 ; 1,9 → 2,0) avec un message qui
invite à vérifier.

**Objectif**, en pourcentage du maintien :

| Objectif | Écart | Source |
|---|---|---|
| Perte douce | −15 % | HAS 2011 : baisse de 15 à 30 % des apports |
| Perte | −25 % | idem, 1 à 2 kg par mois jugés réalistes |
| Maintien | 0 | |
| Prise lente | +5 % | Iraki et al. 2019, pratiquants avancés |
| Prise de masse | +10 % | Iraki et al. 2019, bas de la fourchette 10 à 20 % |

**Cible perso** (optionnelle) : un nombre de kcal/j tapé à la main remplace le
pourcentage de l'objectif. L'écart au maintien reste affiché, et l'export IA
l'indique comme « perso ». Vider le champ revient à l'objectif.

Plancher : jamais sous **1 200 kcal/j** en perte (HAS 2011 : en dessous, risque
de dénutrition et de carences). L'écran affiche le rythme attendu, en kg par mois
pour une perte, et le repère de prise de 0,25 à 0,5 % du poids par semaine.

**Poids** : la dernière pesée fait foi. Le champ « poids » n'apparaît que pour un
profil sans aucune pesée. Avant, un poids tapé à la main restait figé et pouvait
calculer la cible sur un poids vieux de plusieurs semaines.

**Protéines** : ANSES et EFSA 0,83 g/kg/j (population générale) ; sportifs 1,2 à
2,0 g/kg/j (AND, Dietitians of Canada, ACSM 2016) ; prise de masse 1,6 à 2,2 g/kg/j
(Iraki et al. 2019), affiché quand l'objectif est une prise.

> Aucune équation ne prédit exactement le métabolisme d'une personne, l'EFSA le
> dit explicitement. Le vrai juge reste la courbe de poids sur 2 à 3 semaines.

### 🤖 Exporter pour une IA

Deux entrées : **⚙️ Réglages → 🤖 Exporter pour une IA** et le bouton
**📤 Demander un avis à une IA** en bas de la page TDEE. Produit un rapport
Markdown (≈ 4 à 12 Ko) à coller dans ChatGPT, Claude ou Gemini, qui peut alors
proposer des ajustements de menus en désignant les recettes par leur nom exact.

**Réglages** : période (7 j · 30 j par défaut · 90 j · tout) · intention en un tap
(Ajuster mes menus / Faire le point / Sur mesure) · contenu détaillé (7 cases,
le profil TDEE étant toujours inclus) · recettes (mangées sur la période /
toutes / sélection manuelle) · demande libre + contraintes personnelles
(allergies, budget, temps de cuisine), mémorisées. Aperçu en direct, à droite sur
grand écran.

**Sortie**, en trois niveaux pour ne jamais tomber en panne :
presse-papiers → `execCommand` → panneau de texte brut toujours accessible.
Plus **📤 Partager** (`navigator.share`, surtout sur téléphone) et
**⬇️ Télécharger .md** (surtout sur ordinateur).

**Ce que le rapport contient** : consigne pour le modèle · mode d'emploi
anti-hallucination · profil et cibles **telles que l'app les calcule** ·
fiabilité et angles morts · tableau kcal / protéines jour par jour ·
composition de chaque journée · pesées et tendance · séances · hydratation ·
fiches recettes avec **le détail de chaque ingrédient** (grammes, kcal et
protéines pour 100 g, apport réel dans la recette) — sans ces valeurs le modèle
refuse de chiffrer un ajustement, comme la consigne le lui demande, et se met à
poser des questions au lieu de conseiller. L'affluence de la salle en est exclue :
aucune valeur nutritionnelle, et plus lourde à elle seule que tout le reste.

**Ce que le rapport ne fait jamais** :

- inventer des glucides ou des lipides — ils ne sont pas suivis, et les
  reconstruire depuis CIQUAL donnerait un total faux (les produits de marque en
  sont absents) ; le rapport le dit explicitement au modèle ;
- compter un jour ouvert dans l'app mais vide comme un jour à 0 kcal ;
- recalculer l'historique depuis les recettes actuelles (les valeurs d'une
  journée sont figées à la saisie ; le rapport signale plutôt les recettes
  modifiées depuis) ;
- imprimer une tendance de poids sans ≥ 8 pesées étalées sur ≥ 14 jours ;
- juger le niveau d'activité sur la moyenne brute de séances : deux semaines de
  vacances font tomber un rythme réel de 3/semaine à 2,1, et le modèle en déduit
  que le TDEE est surestimé puis baisse la cible. Le rapport donne le détail
  semaine par semaine, la médiane, la moyenne hors semaines vides, et interdit
  explicitement cette conclusion ;
- sortir autre chose que le **profil actif** : lecture en liste blanche dans
  `Store.data`, jamais `Store.all`, jamais `shared`, jamais un autre profil,
  et sans le prénom du profil.

### 💌 Nous — espace de couple

Espace **commun** aux profils (hors données perso), synchronisé.

- **💬 Messages** — bulles de chat, **kaomojis** `(｡♥‿♥｡)`, **stickers**,
  **GIF/images par URL collée**, **réaction ❤️**, suppression de ses propres
  messages, **pastille non-lu** sur l'onglet
- **💘 Nos dates** — proposer un rendez-vous
  - champs : **objet, date, heure, lieu, petit message**
  - l'autre **accepte 💚 ou décline**, avec un mot en retour
  - une fois accepté : **compte à rebours** J-7 … J-1 … « 💗 c'est aujourd'hui ! »
  - **📅 Calendrier** → fichier `.ics` qui s'ouvre dans le Calendrier iPhone
  - **🗺 Plans** → ouvre le lieu dans Apple Plans
  - la proposition s'annonce automatiquement dans le fil de messages

> Rafraîchi ~45 s quand la page est ouverte. C'est un **courrier privé**, pas
> une messagerie temps réel (voir §6).

---

## 3. Profils multiples

Plusieurs personnes peuvent utiliser la même app et le même coffre.

- Bouton **👤 [nom] ▾** dans l'en-tête : créer, renommer, supprimer, basculer
- **Chaque profil a ses propres** pesées, repas, plats, séances, TDEE et thème
- Le **profil sélectionné est propre à chaque appareil** (jamais synchronisé) :
  chacun reste sur le sien, même coffre partagé
- Minimum un profil ; la suppression demande confirmation
- La section 💌 Nous est **commune** à tous les profils

---

## 4. Personnalisation (⚙️ Réglages → Apparence)

Réglages **par profil** — ils suivent la personne sur tous ses appareils.

| Thème | Ambiance |
|---|---|
| 🌙 **Nuit** | sombre, bleu — par défaut |
| 🫧 **Frutiger Aero** | ciel dégradé, cartes en verre dépoli, boutons glossy |
| 🍓 **Rose bonbon** | pastel, bordures pointillées, ♡ sur les titres (vibe Neocities) |
| 🌌 **Néon pixel** | nuit arcade, textes qui glowent |

- **Couleur d'accent** libre (pipette)
- **🫧 Bulles flottantes** animées (option)
- **Compagnon** : 🐧🐸🐱🐰🍓⭐🫧🦆🐢🌸 qui se dandine au-dessus de la barre —
  **tape dessus, il envoie des cœurs** 💗
- **Curseur animé** (pingouin à la corde à sauter) sur les appareils à souris —
  auto-hébergé, désactivé sur mobile (pas de curseur sur écran tactile)

---

## 5. Collecte d'affluence

```
collect.js  →  API publique L'Orange Bleue  →  data.csv (branche data)
```

- **Endpoint live** : `GET /nox/public/v1/studios/1556401300/utilization/v2/active-checkin` → `{"value":16}`
- **Base** : `https://monespace.lorangebleue.fr/nox/public/v1`
- **En-têtes requis** : `X-Nox-Client-Type: WEB` et `X-Tenant: lob`
  *(attention : `lob`, pas `l-orange-bleue` qui ne renvoie qu'une salle de démo)*
- **Salle Orgeval** : `id = 1556401300`
- **Aucune authentification** — API entièrement publique
- **Déclenchement** : **cron-job.org** toutes les 10 min (POST `workflow_dispatch`),
  le cron GitHub natif (`2-59/5 * * * *`) restant en filet de secours

> **Pourquoi un déclencheur externe ?** Le planificateur GitHub est « best-effort » :
> retards de 5 à 60 min, runs abandonnés, et sur un dépôt neuf le premier run
> peut ne jamais partir. Constaté en vrai : aucun déclenchement après 1 h 30.
> cron-job.org tire à la minute près.

**Horodatage** : chaque mesure porte l'heure **réelle du relevé**, pas l'heure
prévue. Un retard crée un **trou** dans la courbe, jamais une heure fausse.

Historique actuel : **3 113 mesures** depuis le 17 juillet 2026.

Endpoints connexes (non utilisés dans l'app, mais disponibles) :
`utilization/v2/today` (taux horaire du jour), `utilization/v2/historic/week`
(semaine type, en pourcentages écrasés — jugée trop imprécise et retirée de
l'interface), `utilization/v2/indicator/limits` (seuils faible/normal/forte).

---

## 6. Synchronisation

### Principe

Pas de backend. Le dépôt GitHub **sert de coffre** via l'API Contents.

| | |
|---|---|
| **Fichier** | `data/perso.json` sur la branche **`data`** |
| **Écriture** | un simple **mot de passe**, vérifié par le coffre Cloudflare (voir plus bas) |
| **Lecture sans jeton** | consultation seule automatique (un proche ouvre l'URL, rien à configurer) |
| **Fusion** | *last-write-wins* **par entrée**, profil par profil |

Les données sont **publiques** (dépôt public) — choix assumé : il n'y a qu'un
poids et des repas.

### Le coffre à mot de passe (depuis le 11 novembre 2026)

Les données perso ne sont plus écrites dans GitHub : un jeton GitHub expire (30 jours
par défaut), et le 7 novembre 2026 plus aucun appareil ne pouvait enregistrer. Elles vivent
maintenant dans une base D1 chez Cloudflare, derrière un petit programme
([coffre/worker.js](coffre/worker.js)), à l'adresse
`https://coffre-salle.clashpetit133.workers.dev`.

- **Lecture publique**, comme avant : la consultation seule marche sans rien configurer.
- **Écriture avec un mot de passe**, choisi par le premier appareil connecté ; seule son
  empreinte salée est gardée. 20 essais ratés par heure et par réseau au maximum.
- L'API imite celle de GitHub pour un seul fichier (sha, conflits 409), donc la couche de
  synchro de l'app (fusion par entrée, envoi keepalive, ob.dirty) n'a pas changé.
- Les 60 dernières versions du coffre sont gardées dans la table `historique`.
- Les anciens réglages (jeton ou relais) sont retirés au démarrage ; les saisies locales
  restent marquées « à envoyer » et partent dès que le mot de passe est tapé.
- L'affluence de la salle, elle, reste sur la branche `data` de GitHub (collecteur inchangé).

Redéployer le coffre : `cd coffre` puis `npx.cmd wrangler deploy`. Oublier le mot de passe :
`npx.cmd wrangler d1 execute coffre-salle --remote --command "DELETE FROM reglages WHERE cle='mdp'"`,
puis le prochain appareil connecté en choisit un nouveau.

### Ce qui rend la sync fiable

- **Anti-cache** : l'API GitHub répond `Cache-Control: max-age=60` → toutes les
  lectures forcent `no-store` + paramètre anti-cache (sinon : copie périmée)
- **Réveils** : synchro au retour au premier plan, au focus, au retour du
  réseau, au retour de veille (bfcache iOS), et toutes les 45 s
- **Drapeau `ob.dirty` persistant** : posé **avant** l'envoi, levé seulement sur
  confirmation du serveur → une modif survit à la fermeture de l'app, réessais
  automatiques avec backoff
- **Envoi de dernière chance** (`fetch keepalive`) quand l'app passe en arrière-plan
- **Conflits 409** : pull + fusion + renvoi, jusqu'à 3 tentatives
- **Aucune synchro pendant qu'une fenêtre d'édition est ouverte**

### Indicateur (à côté du titre, cliquable)

| Badge | Sens |
|---|---|
| ☁️✓ | tout est enregistré dans le coffre |
| ☁️↑ | modifications **en attente d'envoi** |
| ☁️… | synchro en cours |
| ☁️⚠️ | erreur (détail dans ⚙️ Réglages) |
| 👁 | consultation seule |
| 📵 | **cet appareil n'est pas synchronisé** — données locales uniquement |

### Latence — honnêtement

Ce n'est **pas** du temps réel. Compte de quelques secondes à ~45 s pour qu'un
changement apparaisse sur l'autre appareil ouvert (ou immédiatement au retour
sur l'app / bouton 🔄). Suffisant pour du poids, des repas et des petits mots.

---

## 7. Architecture technique

```
index.html               structure + chargement (assets versionnés ?v=…)
assets/styles.css        styles mobile-first + 4 thèmes (variables CSS)
assets/cursor.css        curseur animé auto-hébergé (data: URI, @media pointer:fine)
assets/app.js            NOYAU : navigation, calendrier commun, Store, Sync, profils, apparence
assets/salle.js          affluence (courbes, comparaisons)
assets/gym.js            séances (calendrier + heatmap annuelle)
assets/poids.js          pesées
assets/repas.js          plats, journal, base CIQUAL, saisies unités/ml
assets/tdee.js           calculateur TDEE
assets/nous.js           messages + demandes de date
data/ciqual.min.json     2 298 aliments (ANSES CIQUAL 2020)
collect.js               capteur d'affluence
bump.js                  incrémente la version des assets avant déploiement
server.js                serveur local de test → http://localhost:8123
```

### Modèle de données (`schemaVersion: 2`)

```jsonc
{
  "schemaVersion": 2,
  "updatedAt": "…",
  "profiles": {
    "<id>": {
      "id", "nom", "createdAt", "updatedAt", "deleted?",
      "data": {
        "weights":  { "2026-08-06": { "kg": 57.3, "updatedAt": "…" } },
        "gym":      { "2026-08-06": { "go": true, "updatedAt": "…" } },
        "foods":    [ /* aliments perso */ ],
        "recipes":  [ /* plats : {id,nom,cat,items[],updatedAt} — repas modulable : + kind:"formule", base[], slots[{id,nom,match,target,sel,options[]}] */ ],
        "journal":  { "2026-08-06": { "eaten": [ /* … */ ], "updatedAt": "…" } },
        "mealCats": [ {"id":"mc1","nom":"Repas"} ],
        "tdee":     { "sexe","age","taille","activite","objectif","poidsManuel","pctMG" },
        "settings": { "objectifPoids", "appearance": {"theme","accent","pet","bubbles"} }
      }
    }
  },
  "shared": { "messages": [ /* … */ ], "dates": [ /* … */ ] }
}
```

**Astuce clé** : `Store.data` est un **getter** vers le profil actif — tout le
code des sections fonctionne sans savoir que les profils existent.

### Clés `localStorage`

| Clé | Rôle | Synchronisée |
|---|---|---|
| `ob.perso.v1` | le conteneur complet | ✔ (via le coffre) |
| `ob.activeProfile` | profil sélectionné | ✘ *(propre à l'appareil)* |
| `ob.sync.cfg` | `{relay, code}` ou `{owner, repo, token}` | ✘ **jamais** |
| `ob.dirty` | modifications en attente | ✘ |
| `ob.nousSeen` | dernier passage sur 💌 Nous | ✘ |
| `ob.optOutRO` | cet appareil tient son propre suivi | ✘ |
| `ob.lastPage` | dernière section ouverte | ✘ |
| `ob.export.v1` | réglages de l'export IA | ✘ *(hors du coffre public)* |

---

## 8. Sources scientifiques

Règle du projet : **sources officielles uniquement**.

- **Aliments** — table **CIQUAL 2020, ANSES** (via data.gouv.fr)
  énergie selon règlement UE 1169/2011, protéines N×6,25
- **BMR** — Mifflin-St Jeor (*Am J Clin Nutr*, 1990) ; Harris-Benedict révisée
  (Roza & Shizgal, 1984) ; Katch-McArdle
- **Protéines** — ANSES : RNP 0,83 g/kg/j ; sportifs 1,2–2,0 g/kg/j
  (position commune **AND / DC / ACSM**, 2016)
- **Poids unitaires** (œufs, fruits) — poids comestibles moyens, ajustables à la main

### Regénérer la base CIQUAL

Télécharger le zip XML CIQUAL sur data.gouv.fr, puis extraire les constituants
328 (kcal UE), 25003/25000 (protéines), 31000 (glucides), 40000 (lipides)
vers `data/ciqual.min.json` — format : `{foods:[[nom,kcal,prot,glu,lip],…]}`.

---

## 9. Déployer une modification

```bash
node bump.js                        # nouvelle version des assets (anti-cache appareils)
git add -A && git commit -m "…"
git pull --rebase --autostash origin main
git push
```

Puis vérifier la mise en ligne :

```bash
curl -s "https://coversurgithub.github.io/orange-bleue-affluence/?cb=$(date +%s)" | grep -o 'v=[a-z0-9]*' | head -1
```

### ⚠️ Règle d'or : `main` = code, `data` = données

Le capteur commite **139 fois par jour**. Chaque commit sur `main` déclenche une
republication GitHub Pages **qui annule la précédente** — pendant des heures,
plus aucune version ne sortait et les appareils restaient bloqués sur du vieux
code. D'où la séparation :

| Branche | Contenu | Déclenche une publication |
|---|---|---|
| `main` | le code de l'app | ✔ (rarement, seulement quand on déploie) |
| `data` | `data.csv` + `data/perso.json` | ✘ |

**Ne jamais faire commiter le capteur ou le coffre sur `main`.**

---

## 10. Pièges rencontrés (et pourquoi le code est écrit ainsi)

| Symptôme | Cause réelle | Parade |
|---|---|---|
| « Le site ne se met plus à jour » | builds Pages annulées par les commits du capteur | données sur la branche `data` |
| « Ma modif de recette a disparu » | une synchro remplaçait `Store.all` (clone profond) → l'éditeur ouvert mutait un **objet orphelin** | éditer une **copie**, réécrire **par id**, re-résoudre au clic, pas de pull pendant une fenêtre ouverte |
| « Des fois ça synchro, des fois non » | cache HTTP de l'API GitHub (60 s) | `no-store` + anti-cache |
| Une donnée reste figée pour toujours | comparaison avec une date manquante → toujours fausse → le local gagne indéfiniment | date absente traitée comme `""` |
| Sauvegardes silencieusement refusées | `autoRO` restait actif après la pose du jeton | un jeton d'écriture prime toujours |
| L'utilisateur croit être synchronisé | badge **vide** quand la sync n'est pas configurée | badge **📵** explicite et cliquable |
| Le cron ne part jamais | planificateur GitHub best-effort | déclencheur externe cron-job.org |
| Le calendrier ne changeait pas de mois | listeners posés sur des nœuds recréés à chaque rendu | délégation d'événements sur le conteneur persistant |

> **Règle générale retenue** : ne jamais garder une référence vers le store
> entre l'affichage et l'action — toujours re-résoudre au moment du clic.

---

## 11. Dépannage

**Un appareil affiche une version périmée**
1. ⚙️ Réglages → vérifier le **numéro de version** en haut
2. Fermer complètement l'app et rouvrir (iOS garde les fichiers en cache)

**Un appareil n'a pas les bonnes données**
1. ⚙️ Réglages → comparer **« Cet appareil »** et **« Le coffre »**
2. Si l'appareil est en retard → **⬇️ Tout recharger depuis le coffre**
3. Si le badge affiche **☁️↑**, une modif n'est pas partie → **🔄 Synchroniser**

**Repartir de zéro sur un appareil** : ⚙️ Réglages → Export JSON (sécurité), puis
effacer les données du site, recoller le jeton, laisser le coffre se recharger.

**Partager l'app avec quelqu'un** : lui envoyer l'URL, c'est tout. Sans jeton,
il verra les données publiées en **consultation seule** (badge 👁), sans rien
pouvoir modifier.

---

## 12. Idées non réalisées

- Vrai temps réel pour le chat (nécessiterait un backend type Supabase/Firebase)
- Notifications push (impossible sans backend)
- Badges d'assiduité en pixel art, compteur « ensemble depuis »
- Mini-blog partagé façon Neocities
- Corrélation entre séances, poids et apports
