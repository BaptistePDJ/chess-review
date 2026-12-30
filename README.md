# Bilan de partie (chess.com-like)

Angular 19 · chess.js · chessground · Stockfish WASM (Web Worker) · API publique chess.com

## Démarrage

```bash
npm install      # copie aussi Stockfish dans src/assets/stockfish (postinstall)
npm start        # http://localhost:4200
```

Si le postinstall ne trouve pas le build Stockfish, copie à la main un `*-lite-single*.js` + son `.wasm`
dans `src/assets/stockfish/` et crée `engine.json` : `{ "js": "nom-du-fichier.js" }`.

## Tests

`npm test` lance les tests unitaires de la logique d'échecs (classement des coups, précision, Elo estimé, import PGN,
explications, phases et ouvertures) avec le testeur intégré de Node, sans navigateur ni moteur.

## Explorateur

Une fois l'analyse terminée, joue un coup sur l'échiquier depuis n'importe quelle position : le mode exploration démarre.
Chaque coup joué est évalué par Stockfish (évaluation, classement, meilleur coup). Tu peux naviguer dans la variante
(◀ ▶ ou flèches du clavier) ; la barre d'évaluation à gauche du plateau suit la position explorée. « Reprendre » (ou Échap) revient à la position de la partie d'où tu es parti.

Clavier (ordinateur) : ← → coups, Début / Fin, Espace lecture automatique, F retourner l'échiquier, B flèche du meilleur
coup, T menace de l'adversaire, Échap reprendre la partie.

## Structure

```
src/app/core/
  chesscom.service.ts   archives + parties (API publique, CORS ok)
  engine.service.ts     Worker Stockfish, UCI, file d'attente, annulation
  review.service.ts     évaluation de chaque position, classification, précision
  models.ts
src/app/features/
  board/        plateau (chessground, lecture seule)
  eval-graph/   courbe d'avantage cliquable
  game-list/    liste des parties
  review/       bilan : plateau, résumé, commentaire, liste des coups
```

## Méthode

- Probabilité de gain : `50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)` (cp borné à ±1000)
- Perte = baisse de la probabilité de gain du joueur entre la position avant et après son coup
- Brillant : coup (quasi) parfait qui sacrifie une pièce (bilan matériel d'au moins −2 après l'échange), position pas déjà gagnée (< 85 %) et toujours jouable après (≥ 45 %)
- Grand coup : coup du moteur dont la 2e meilleure ligne (MultiPV 2) vaut au moins 15 points de % de moins
- Classes : meilleur (coup du moteur) · excellent ≤ 2 % · bon ≤ 5 % · imprécision ≤ 10 % · erreur ≤ 20 % · gaffe > 20 %
- Coup manqué : remplace « erreur » ou « gaffe » (perte > 10 %) quand l'adversaire venait d'offrir au moins 10 points de %, que le joueur
  était à 60 % ou plus et laisse filer l'avantage sans se mettre en danger (≥ 40 % après son coup, et pas plus de 5 points sous son niveau
  d'avant le cadeau) ; ou quand un mat forcé est manqué mais que la position reste gagnante (≥ 70 %). À ne pas confondre avec « Mes ratés »
  (les exercices à revoir)
- Précision par coup : `103.1668 * exp(-0.04354 * perte%) - 3.1669`, moyennée par joueur

## Pastille d'évaluation, Elo estimé, outils

- Pastille sur la case d'arrivée du dernier coup (★ meilleur, !! brillant, ! grand coup, ?! imprécision, ✕ coup manqué, ? erreur, ?? gaffe)
- Elo estimé par joueur : `2500 − 1040 · ln(ACPL / 20)` (ACPL = perte moyenne en centipions par coup, bornée à ±1000, hors 5 premiers coups de chaque camp), borné entre 300 et 3000, puis tiré vers le classement réel quand la partie est courte (poids de l'estimation ≤ 70 %). Les points d'ancrage (≈ 85 d'ACPL vers 1000 Elo, 55 vers 1500, 33 vers 2000, 20 vers 2500) sont des ordres de grandeur à ajuster dans `review.service.ts`
- Retourner l'échiquier ; sauter à ton erreur précédente / suivante

## Entraînement (onglet « Entraînement »)

1. Récupère les 10 / 15 / 20 dernières parties du joueur, quel que soit le résultat (archives chess.com, jusqu'à 6 mois en arrière).
2. Balayage rapide de chaque partie (MultiPV 1 ; profondeur 8 / 10 / 10 selon le réglage Rapide / Équilibrée / Précise), repère les erreurs et gaffes du joueur (hors positions déjà perdues), garde les 8 pires par partie et en propose 4 au plus.
   Le type à travailler se choisit (toutes, gaffes, erreurs, coups manqués) ; il vaut aussi pour les ratés à revoir et les fautes typiques.
3. Vérification en profondeur (10 / 12 / 14 selon le réglage, « Rapide » par défaut) : meilleur coup fiable + confirmation de la faute.
4. Problèmes mélangés : on joue sur l'échiquier ; le coup est comparé au meilleur coup, sinon évalué par le moteur
   (coup alternatif aussi bon accepté). En cas d'échec : explication (évaluation avant/après, réfutation de l'adversaire,
   matériel perdu, menace non parée), indice, nouvel essai ou solution commentée.
   Chaque exercice rappelle le coup joué en partie et son type (gaffe, erreur, coup manqué) avec les chances de gain perdues ;
   une fois résolu, il explique pourquoi c'était une faute et compare les coups possibles (meilleur, autres coups du moteur
   en MultiPV 4, tes essais, ta partie) : toucher un coup le montre sur l'échiquier.
5. Les parties analysées sont mises en cache dans `localStorage` (clé par pseudo et profondeurs).
6. Problèmes ratés (solution affichée, passés ou trouvés après plusieurs essais) mémorisés par pseudo : « Revoir mes ratés »
   les repropose en révision espacée : un raté revient tout de suite, un problème trouvé du premier coup revient 1 jour
   puis 3 jours plus tard, et sort de la liste après trois réussites (le badge ne compte que ceux à revoir aujourd'hui).
7. « Tes fautes typiques » : toutes les erreurs et gaffes déjà repérées sont classées (mat permis, mat manqué, pièce jouée
   laissée en prise, autre pièce sans défense, autre) d'après la meilleure réponse adverse, en pourcentage ; toucher
   une ligne lance une séance sur ces positions (12 au plus, les plus récentes).

« Finales de tes parties » : la première position de finale (6 pièces ou moins hors rois et pions, à ton tour, sans
retard de plus de 2 points de matériel) de chacune de tes 12 parties les plus récentes qui en ont une, rejouée contre
Stockfish (profondeur 14). Objectif selon l'évaluation de départ : gagner si tu es nettement mieux (+1,5), sinon tenir la
nulle ; verdict au mat, à la nulle, ou d'après l'évaluation après 25 coups. Indice (flèche du meilleur coup), résultat
✓ / ✗ gardé pour chaque finale.

## Jouer contre Stockfish

Depuis une position scannée ou enregistrée, n'importe quel coup d'un bilan, une de tes fautes (« Joue la position d'avant »)
ou un exercice résolu : choix du camp et du niveau, puis vraie partie avec reprise de coup, indice (toujours à pleine force)
et abandon. L'objectif (gagner, ou tenir la nulle) suit la même règle que les finales. La partie interrompue se reprend
depuis l'accueil ; une fois finie, elle s'ouvre en bilan, sans compter dans l'onglet Progrès.

Niveaux (`opponent.service.ts`) : à partir de 1500, `UCI_Elo` de Stockfish. En dessous de son minimum (1320), recherche à
profondeur 5 où chaque coup reçoit une erreur de jugement aléatoire ; les écarts-types (150, 250, 400 centipions) sont
réglés par des matchs entre niveaux, environ 300 points d'écart entre deux voisins. L'échelle est celle de Stockfish, pas
celle de chess.com.

« Problème du jour » : le puzzle quotidien de chess.com (`/pub/puzzle`), joué sur l'échiquier (réponses de l'adversaire automatiques, tout mat accepté).

Les explications sont générées par règles (chess.js + variante principale du moteur), sans IA externe.

## Import PGN (onglet « Parties »)

« Importer un PGN » : coller un PGN ou choisir / déposer un fichier `.pgn` (une ou plusieurs parties, jusqu'à 200).
Commentaires, variantes et annotations sont tolérés (seule la ligne principale est analysée) ; les positions de départ
personnalisées (en-tête `FEN`) sont gérées ; les variantes (Chess960, etc.) sont refusées avec un message.
Le « point de vue » détermine ton camp (orientation, tes erreurs, Elo) : automatique = ton pseudo chess.com s'il figure dans la partie, sinon les Blancs.
Les analyses sont mises en cache comme les autres parties. Le parseur est dans `core/pgn-import.ts`.

## Saisir une partie jouée en vrai (onglet « Parties »)

« Saisir une partie » : on rejoue sur l'échiquier les coups des deux camps, puis « Analyser la partie » ouvre le même bilan
que pour une partie en ligne (`core/otb-games.service.ts`, `features/otb/`).

- Enregistrée dès le premier coup dans « Mes parties saisies » (`localStorage`, 500 au plus ; incluses dans la sauvegarde et la
  synchronisation) : on peut s'arrêter et reprendre plus tard
- Corriger un coup : revenir à la position d'avant et jouer le bon. La suite est gardée tant qu'elle reste possible ;
  « ↶ Annuler » remet les coups retirés. « ✎ Corriger les coups » est aussi proposé dans le bilan : la partie corrigée est réanalysée
- Résultat demandé (déduit du mat, du pat ou du matériel insuffisant), adversaire facultatif, date du jour par défaut
- Comptée dans « Progrès » (cadence « Sur échiquier »), sauf dans la précision selon l'heure, inconnue ici.
  Supprimer la partie supprime aussi ses statistiques

## Scanner un échiquier (onglet « Parties »)

« Scanner un échiquier » : photo (vrai échiquier, livre, écran) ou image de la galerie → position → analyse. On peut
aussi placer les pièces à la main.

Sur Android, « Partager » une image ou une capture d'écran depuis une autre appli, puis « Scanner l'échiquier », ouvre
directement le scan sur cette image (`ShareTargetPlugin.java` côté natif, `core/share-target.service.ts` côté web).

1. **Cadre** : l'appli cherche les quatre coins. Si elle n'est pas sûre d'elle, elle montre le cadre à ajuster (loupe sous le doigt).
2. **Vérification** : les cases lues sans certitude sont entourées en orange ; « 👁 Photo » montre l'échiquier photographié
   à la même place ; toucher une case puis une pièce la corrige. « ⇅ Côtés » et « ⟳ 90° » corrigent le sens.
3. **Trait** : à indiquer (une photo ne le dit pas). Roques supposés possibles si roi et tour sont chez eux, à décocher sinon.
   Une position impossible (roi manquant, camp adverse en échec…) est expliquée et ne s'analyse pas.
4. **Analyse** : évaluation, meilleur coup, trois meilleures lignes, exploration libre ou contre le moteur, comme dans un bilan.
   « 💾 Enregistrer » garde la position affichée (celle du scan ou celle atteinte en explorant) dans « Mes positions »
   (`localStorage`, 200 au plus ; incluses dans la sauvegarde et la synchronisation).

Tout tourne sur le téléphone (`core/scan/`) : trois petits réseaux (`src/assets/scan/`, 33 Mo) exécutés par onnxruntime-web,
chargés au premier scan. `corners.onnx` trouve les coins ; l'échiquier est redressé (320×352) ; `pieces.onnx` lit les 64 cases
d'un coup, avec leur voisinage, et dit si c'est un dessin ou un vrai échiquier. Pour un vrai échiquier, `real.onnx` relit les cases
deux fois plus grandes (640×704) et l'appli garde la moyenne des deux avis. Les scripts d'entraînement sont dans `scripts/scan/`.

**Fiabilité mesurée** (code de l'appli, images jamais vues à l'entraînement) :

| Cas | Images | Échiquier trouvé | Cases justes | Positions lues sans aucune faute |
| --- | --- | --- | --- | --- |
| Écran, dessins de chess.com (appris, sur d'autres images) | 60 | 56 | 99,97 % | 57 |
| Écran, dessins de pièces inconnus | 50 | 47 | 99,3 % | 46 |
| Livre, dessins de pièces inconnus | 50 | 47 | 99,7 % | 43 |
| Vrai échiquier, pièces jamais vues (photos) | 31 | 31 | 98,8 % | 17 (une ou deux cases à corriger sur les autres) |
| Vrai échiquier de l'utilisateur, positions gardées pour le test (téléphone, une table et un sol) | 9 | 9 | 99,1 % | 4 (une case à corriger sur les autres) |
| Rendus 3D, pièces jamais vues | 50 | 47 | 94,7 % | 16 (en général 2 cases à corriger) |

- Écrans et livres sont des images fabriquées (perspective, flou, moiré, ombres), pas de vraies photos : à confirmer à l'usage.
  Les échiquiers mal cadrés sont surtout ceux qui sortent de l'image.
- Les 31 photos montrent un seul jeu (Staunton en plastique, tapis vert), sous un seul angle. Un jeu fantaisie, ou une prise de vue
  rasante qui cache des pièces, se lira nettement moins bien.
- L'échiquier de l'utilisateur : 38 photos de 8 positions, prises au téléphone. Six positions ont servi à l'entraînement, deux jamais
  (5 cases fausses sur 576, toutes entourées en orange ; 33 au départ, 24 avec `pieces.onnx` réentraîné mais sans `real.onnx`). Ses pages de livre sont lues
  sans faute (8 sur 8, dont 2 jamais vues). Les photos ne sont pas dans le dépôt.
- Sur un vrai échiquier inconnu, environ 8 fautes sur 10 sont entourées en orange : relire toute la position reste nécessaire.

Données d'entraînement : [Chessboard renders](https://huggingface.co/datasets/PeterAM4/chessboard-renders) (Peter A. Massih, CC BY 4.0) ;
[photos annotées](https://huggingface.co/datasets/dopaul/chess-pieces-merged) et [contours](https://huggingface.co/datasets/dopaul/chess-board-segmentation)
(dopaul, via Roboflow, CC BY 4.0) ; [pièces](https://huggingface.co/datasets/surawut/chess-pieces-dataset-yolo) et
[coins](https://huggingface.co/datasets/surawut/chessboard-dataset-yolo) de parties filmées (surawut, CC BY 4.0) ; écrans et diagrammes fabriqués avec les dessins de pièces de PyChess et Scid.
Photos de test : [chess-pieces-mjzgj](https://universe.roboflow.com/roboflow-100/chess-pieces-mjzgj) (Roboflow 100, CC BY 4.0).
Base des réseaux : RegNetX-400MF de `pycls` (MIT), via timm.

## Ouvertures (onglet « Ouvertures »)

Données : base [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (domaine public, CC0), 3 865 lignes
nommées en 149 familles, transformée en `src/assets/openings.json` par `scripts/build-openings.py`
(`pip install chess && python3 scripts/build-openings.py` pour régénérer).

- Chaque famille (ex. « Sicilian Defense ») devient un arbre de coups ; le poids d'un coup = nombre de lignes nommées qui passent par lui
  (proxy de son importance théorique). La ligne principale suit toujours le coup le plus lourd
- **Étudier** : parcourir une ligne, nom et code ECO à chaque coup, idée du coup (règles simples), continuations possibles et leurs noms
- **S'entraîner** : tu joues le camp choisi, l'adversaire joue des coups de théorie (tirés au hasard, pondérés par le poids et par tes
  erreurs passées) ; tout coup du livre est accepté ; hors livre : coups attendus, réessayer ou montrer ; le moteur nuance les coups hors livre
  qui restent corrects. Points faibles mémorisés dans `localStorage`
- Dans le bilan d'une partie : nom de l'ouverture reconnue et fin de la théorie
- **Plans après l'ouverture** : pour 38 familles (et leurs variantes), structure de pions typique, tes plans de
  milieu de jeu et ceux de l'adversaire ; dans l'étude d'une ouverture et sous le nom de l'ouverture dans le bilan
- **Ton répertoire** : tes premiers coups avec les Blancs et tes réponses avec les Noirs (parties, score), sur tes parties chargées
- **Tes sorties de théorie fréquentes** : sur tes parties chargées (sans analyse), les positions du livre où tu quittes
  le plus souvent la ligne principale (coup joué, nombre de fois, score, coup de la théorie) ; un toucher ouvre l'étude à cette position

Limites : la base donne noms et coups, pas de statistiques de popularité ni de plans expliqués.

## Progrès (onglet « Progrès »)

Chaque analyse terminée enregistre un résumé de la partie pour ton pseudo (`localStorage`, 2000 parties max ; les analyses complètes sont gardées en cache, jusqu'à 5000 parties) :
précision, gaffes, résultat, cadence, ouverture (famille du livre ou en-tête ECOUrl de chess.com), précision par phase
(ouverture = 10 premiers coups de chaque camp, finale = 6 pièces ou moins hors rois et pions, milieu de jeu sinon ;
moyenne des précisions par coup, formule Lichess).
- « Analyser N parties » : analyse rapide (profondeur 12) des parties chargées pas encore analysées (l'écran reste allumé
  pendant la série, comme pendant la recherche d'exercices de l'Entraînement ; une estimation du temps restant s'affiche après quelques secondes)
- Bilan des 7 derniers jours (parties, V/N/D, score comparé à la semaine d'avant) et courbe du classement chess.com par cadence, tirés des parties chargées (visible même sans analyse) : dernier
  classement, évolution sur la période, glisser sur la courbe pour voir chaque partie ; score selon le niveau de
  l'adversaire (plus fort, même niveau, moins fort à 100 points près)
- Tuiles (précision moyenne et tendance sur les 10 dernières, gaffes par partie, score, niveau de jeu estimé sur les
  10 dernières comparé à ton classement), courbe de précision partie
  après partie (touche un point pour ouvrir la partie), phase la plus faible, tableaux par cadence et par ouverture
- « Après la théorie » : évolution moyenne de tes chances dans les 5 coups qui suivent la sortie du livre, coup moyen
  de sortie et part des parties où c'est toi qui en sors le premier
- Précision selon le moment de la journée (matin, après-midi, soirée, nuit), avec ton meilleur créneau
- Onglet « Paramètres » (⚙ sur téléphone) : apparence, échiquier, sons et vibrations, précision, pré-analyse des dernières parties, moteurs en parallèle,
  place occupée sur le téléphone (avec « Vider le cache » des analyses, en deux touchers), notifications, et « Synchroniser avec un autre appareil » : « 📤 Envoyer mes données » partage un fichier JSON de
  toutes les données de l'appli hors caches recalculables (feuille de partage du téléphone : Drive, mail, message…) ;
  « 📥 Fusionner un fichier » le réunit avec les données de l'autre appareil sans rien écraser (parties analysées,
  exercices ratés avec leur révision la plus avancée, finales réussies, série de jours, répétition des ouvertures ;
  les réglages restent ceux de l'appareil). Aussi par copier-coller. Pas de serveur : rien ne quitte tes appareils

## Fidélité de l'analyse (précision, barre d'évaluation, Elo)

Constats après comparaison avec chess.com :
- **Moteur et profondeur** : chess.com analyse côté serveur avec Stockfish 18 et son réseau NNUE complet (source : support chess.com),
  à une profondeur d'environ 18 à 26 selon le réglage (valeurs de la communauté, non officielles). Notre ancienne analyse
  (Stockfish 16, profondeur 12) donnait des évaluations plus bruitées : d'où des écarts sur la barre d'évaluation.
  Désormais : Stockfish 19 « lite » uniquement (≈ 2 Mo, petit réseau de neurones) et profondeur par défaut 16. Le build complet (≈ 95 Mo)
  a été retiré pour alléger l'appli : il est plus fort, donc un écart un peu plus grand avec chess.com est normal. Comparaison sur
  28 positions à la profondeur 16 : même meilleur coup 18 fois, écart médian de 1,7 point de probabilité de gain (20,6 au plus),
  0,28 s par position contre 0,48 s (Node, un cœur). L'info-bulle de l'évaluation affiche la profondeur atteinte.
  Les parties déjà analysées avec le build complet gardent leurs évaluations (vider le cache dans Réglages pour les refaire)
- **Précision** : on utilisait une moyenne simple des coups, qui noie les gaffes (une gaffe sur 30 coups ne retirait que ~2 points).
  On applique maintenant l'algorithme documenté de Lichess : moyenne de (moyenne pondérée par la volatilité) et (moyenne harmonique), + bonus d'incertitude de 1 point.
  Chess.com utilise CAPS2, dont la formule n'est pas publique : l'écart ne disparaîtra pas totalement
- **Elo de partie** : chess.com le calcule en comparant la qualité des coups à ce qu'on attend d'un joueur de ton classement (il dépend donc de ton classement).
  On fait de même à partir de l'ACPL : ACPL attendu par niveau (statistiques publiques, ancrées sur l'échelle Lichess puis converties vers l'échelle Chess.com),
  corrigé par un **facteur de calibrage appris sur tes parties analysées** (rapport ACPL observé / attendu des deux joueurs, médiane, à partir de 3 parties).
  Une partie reste un petit échantillon : l'estimation est rapprochée de ton classement (poids ≤ 80 %)
- La classification des coups de chess.com dépend aussi du classement du joueur (modèle « Expected Points ») ; nous utilisons les mêmes seuils (0 / 0,02 / 0,05 / 0,10 / 0,20)
  avec une courbe de gain unique (celle de Lichess)

## Performance de l'analyse

- Pool de moteurs Stockfish en parallèle (Web Workers) : les positions d'une partie sont indépendantes, donc ~×3 sur un
  processeur 4 cœurs. Réglable dans « Moteurs en parallèle » (défaut : cœurs − 1, max 4). Chaque moteur occupe de la mémoire (build WASM + réseau)
- Analyse en MultiPV 1 (≈ 2× plus rapide que MultiPV 2) ; la meilleure alternative (`secondCp`, pour les « grands coups ») n'est cherchée
  (`go searchmoves`, profondeur − 2) que là où le joueur a joué le coup du moteur
- La partie est découpée en tronçons (deux par moteur), chacun parcouru à rebours sur le même moteur : la table de hachage remplie
  par la position suivante accélère la recherche. Mesuré sur une partie de 64 positions, profondeur 16, 3 moteurs (Chromium) :
  19,4 s → 10,3 s, avec un écart moyen à une analyse de référence (profondeur 22) identique (19,5 → 18,7 cp)
- Aperçu immédiat : une passe rapide (profondeur 10) affiche le bilan en ≈ 2 s, puis l'analyse précise le remplace
  (barre « analyse précise » discrète) ; on peut déjà naviguer et explorer pendant ce temps
- L'exploration d'une variante passe devant les analyses en attente
- Chaque recherche est plafonnée en temps (2,5 s ; 4 s à partir de la profondeur 14) pour éviter les positions pathologiques
- Évaluations de chaque partie mises en cache dans IndexedDB (jusqu'à 5000 analyses, les moins récemment ouvertes
  libérées au-delà ; l'ancien cache `localStorage` est repris automatiquement) : rouvrir une partie est instantané
- Moteur préchauffé au lancement ; un moteur qui ne répond plus est remplacé automatiquement
- Démarrage : sans zone.js (détection des changements par signaux) et écran de bilan chargé à la demande :
  code initial 406 → 277 ko (118 → 80 ko compressés)
- Entraînement : balayage et vérification en parallèle, cache par partie

## Bilan d'une partie (écran de revue)

- Aperçu en ≈ 2 s puis analyse précise ; commentaire sous l'échiquier : pourquoi un coup est une faute (réponse adverse,
  matériel perdu, menace non parée), meilleur coup, **meilleure suite** du moteur rejouable pas à pas
- « Réviser cette ouverture » : ouvre l'étude de la famille reconnue, avec ta couleur
- Sortie de la théorie repérée (coup joué et suite principale du livre), aussi dans le résumé de la partie
- Coups **théoriques** (livre d'ouvertures) marqués 📖 ; **moments clés** (tes 5 fautes les plus coûteuses) ; lecture
  automatique (▷ ou barre d'espace) ; sons de coups (désactivables) ; choix de la pièce de **promotion**
- **Pendules** et temps passé sur chaque coup (commentaires `[%clk]` des PGN chess.com) ; pièces prises et avance matérielle
- Graphique du temps passé par coup (Blancs au-dessus, Noirs en dessous, fautes en couleur ; toucher pour y aller) et
  résumé : temps moyen, plus longue réflexion, fautes jouées vite
- « 🔈 Écouter le bilan » : précision, fautes et résumé lus à voix haute ; « 🗣 Commentaire vocal » lit le verdict et
  l'explication de chaque coup où tu t'arrêtes (coups en toutes lettres : « cavalier prend e5, échec ») ; synthèse vocale
  du téléphone (plugin `@capacitor-community/text-to-speech` sur Android)
- « Copier le PGN annoté » : symboles (!!, !, ?!, ?, ??), `[%eval]` et meilleur coup en commentaire (importable sur Lichess)
- « Analyser cette position » : 3 meilleures lignes (MultiPV 3, profondeur + 4), chacune rejouable
- « ⚠ Que menace l'adversaire ? » : coup que jouerait l'adversaire s'il pouvait rejouer (flèche rouge), menace de mat
  signalée ; « pas de menace sérieuse » si ce coup ne change presque rien
- « Le moteur répond » : en exploration, Stockfish joue contre toi depuis n'importe quelle position, au niveau choisi
  (Maximum, Fort ≈ 2000, Club ≈ 1500, Débutant ≈ 1000 : en dessous du maximum il choisit au hasard parmi ses coups
  qui ne perdent pas plus d'une certaine marge, sans jamais rater un mat)
- En exploration, un coup faible est expliqué comme dans la partie (réponse adverse, pièce perdue, mat)
- Bouton retour d'Android : revient à l'onglet Parties depuis les autres onglets, puis à la liste
  depuis un bilan ; « ‹ Plus récente / Plus ancienne › » passe d'une partie à l'autre
- Résumé en clair de ta partie : phase réussie / difficile, **tournant** (ta faute la plus coûteuse, avec tes chances avant
  et après), **coup manqué** (faute adverse non punie) ; courbe d'évaluation annotée (fautes, grands coups, début du
  milieu de jeu et de la finale),
  qu'on parcourt en glissant le doigt
- 🔥 Série de jours d'entraînement et exercices réussis du jour (problèmes, problème du jour, « retrouve un meilleur coup »)
- Petit carillon et vibration au verdict des exercices (désactivables avec les sons) ; lecture automatique stoppée
  quand l'appli passe en arrière-plan ; animations désactivées si le téléphone demande moins de mouvement
- « ＋ Ajouter mes fautes à l'entraînement » : les erreurs et gaffes de la partie rejoignent « Revoir mes ratés »
- « 🎯 Retrouve un meilleur coup » sur chacune de tes fautes : la position d'avant s'affiche, tu joues, le moteur juge
  (solution masquée jusqu'à ce que tu la demandes), puis « Erreur suivante »
- Glisser le doigt à gauche / à droite sur le commentaire : coup suivant / précédent
- Ta précision comparée à ta moyenne (▲ / ▼, dès 3 autres parties analysées) et 🏆 quand c'est ton record
- Bilan contre l'adversaire sur les parties chargées ; « ↗ Partager le bilan » (partage du téléphone ou presse-papiers)
- « Copier la position » (FEN), liens vers la position sur Lichess et vers la partie sur chess.com

## Apparence

Bouton ☾ / ☀ / ◐ dans l'en-tête : thème sombre (par défaut), clair, ou selon le réglage du téléphone.
Cinq thèmes d'échiquier et sons de coups dans les réglages du bilan.

## Liste des parties

- **chess.com ou Lichess** : choix du site au-dessus du pseudo (gardé pour les fois suivantes). Lichess : export PGN de
  l'API publique (`/api/games/user/<pseudo>`, pendules comprises), découpé par mois comme les archives chess.com ; le nom
  d'ouverture de Lichess alimente les statistiques par ouverture ; parties en variantes ignorées

- Les 120 dernières parties sont gardées sur le téléphone : affichage instantané au lancement, puis actualisation ;
  sans réseau, la liste enregistrée reste consultable (bandeau « Hors ligne » avec « Réessayer »)
- Tirer la liste vers le bas (en haut de page) pour l'actualiser
- Recherche par adversaire ou par ouverture, filtres par cadence, résultat, « À analyser » et couleur (♔ / ♚ ; le bilan
  V/N/D suit la cadence et la couleur choisies)
- Notification « Bilan prêt » (précision, résultat) si tu as quitté l'appli pendant une pré-analyse ; aussi à la fin
  d'une analyse en série (Progrès) et d'une recherche d'exercices (Entraînement). La toucher ouvre la partie ou l'onglet.
  Désactivable dans les Paramètres (plugin `@capacitor/local-notifications` sur Android)
- Pré-analyse : les 3 dernières parties (jouées il y a moins de 48 h) sont analysées en arrière-plan après le chargement
  (étiquette « Analyse… ») ; leur bilan s'ouvre ensuite instantanément et l'onglet Progrès les compte déjà.
  Désactivable dans les Paramètres
- Raccourcis en tête de liste : reprendre le dernier bilan ouvert, exercices ratés à revoir

## Préparer un adversaire

Accueil → « Préparer un adversaire » (ou « Préparer la revanche » dans le bilan d'une partie). Entre un pseudo chess.com ou
Lichess (selon le site choisi) : ses parties publiques récentes sont lues (au moins 120 si possible, 12 mois et 300 parties au plus).

- **Ton plan** : parmi les premiers coups que tu joues déjà, celui contre lequel il marque le moins, et sa réaction habituelle
- **Ses points faibles** : ouvertures où il marque nettement moins que d'habitude (au moins 4 parties, écart ramené vers sa
  moyenne quand il y a peu de parties), camp, défaites au temps, mats rapides, parties courtes ou longues, sorties de théorie
- **Phase la plus faible** : à la demande, Stockfish analyse ses 10 dernières parties et compare sa précision à celle de ses
  adversaires dans les mêmes parties
- **Ses ouvertures** : explorateur coup par coup (13 premiers coups) avec ses fréquences, ses résultats et ses parties

## Pistes suivantes

- Synchronisation automatique (nécessiterait un serveur ou un compte en ligne)
