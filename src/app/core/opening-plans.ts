/**
 * Plans de jeu typiques après l'ouverture (milieu de jeu), par famille d'ouvertures du livre.
 * Idées générales tirées de la théorie classique : structure de pions, cases et cibles, ruptures de pions.
 */
export interface OpeningPlan {
  /** Structure de pions ou caractère de la position. */
  structure: string;
  w: string[];
  b: string[];
}

const PLANS: Record<string, OpeningPlan> = {
  'Sicilian Defense': {
    structure: 'Position déséquilibrée : les Noirs échangent leur pion c contre le pion d blanc et gardent deux pions centraux.',
    w: [
      "Profiter de l'avance de développement : pièces actives au centre, attaque sur l'aile roi (f4-f5, g4-g5 si les rois sont roqués de côtés opposés).",
      'Le cavalier en d4 est central mais exposé : le protéger ou le recentrer après …Cxd4.',
      'La case d5 est un avant-poste clé : un cavalier ou un fou installé en d5 gêne beaucoup les Noirs.',
    ],
    b: [
      "Contre-jeu sur l'aile dame par la colonne c semi-ouverte : tour en c8, …b5-b4 pour chasser le cavalier c3.",
      'La rupture …d5 libère le jeu noir : si elle passe sans perte, la position est souvent égale.',
      'Les pions centraux d6-e6 (ou d6-e5) sont un atout en finale : ne pas se presser de les échanger.',
    ],
  },
  'Ruy Lopez': {
    structure: 'Centre fermé ou semi-fermé avec les pions e4/e5 ; manœuvres lentes de part et d’autre.',
    w: [
      'Préparer d4 avec c3 et h3 (contre …Fg4), puis manœuvre classique du cavalier Cb1-d2-f1-g3 vers l’aile roi.',
      'Le fou espagnol (b3/c2) vise le roque noir : il faut le conserver.',
      'Si le centre se ferme après d5, attaquer à l’aile roi ; s’il s’ouvre, occuper la colonne d.',
    ],
    b: [
      "Expansion à l'aile dame (…a6, …b5, …c5) pour gagner de l'espace et chasser le fou.",
      'Défendre e5 solidement et chercher la rupture …d5 ou …f5 au bon moment.',
      'La paire de fous compense souvent une légère passivité : éviter de l’échanger sans raison.',
    ],
  },
  'Italian Game': {
    structure: 'Centre ouvert ou semi-ouvert ; dans le Giuoco Pianissimo (d3), jeu lent et manœuvrier.',
    w: [
      'Avec c3 et d4 : construire un centre de pions et pousser e5 pour chasser le cavalier f6.',
      'Avec d3 : manœuvre Cb1-d2-f1-g3 et rupture d4 préparée ; a4 pour garder le fou en b3/a2.',
      'Le fou c4 vise f7 : surveiller les tactiques sur cette case et sur la diagonale a2-g8.',
    ],
    b: [
      'Garder le fou c5 actif (retraite en b6 si attaqué) et répondre à d4 par …exd4 au bon moment.',
      'La rupture …d5 égalise si elle est bien préparée.',
      'Échanger le fou c4 par …Ca5 ou …Fe6 réduit la pression sur f7.',
    ],
  },
  'French Defense': {
    structure: 'Chaîne de pions d4-e5 contre d5-e6 : le fou c8 noir est bloqué derrière ses pions.',
    w: [
      "Espace à l'aile roi : attaque avec f4-f5, Dg4 ou le fou en d3 contre h7.",
      'Défendre la base de la chaîne (d4) avec c3 et Cf3 : c’est la cible principale des Noirs.',
      'Échanger le « bon » fou noir n’est pas prioritaire ; garder le fou d3 pour l’attaque.',
    ],
    b: [
      'Attaquer la base de la chaîne : …c5, …Cc6, …Db6 contre d4, puis …f6 contre e5.',
      'Activer le fou c8 (…b6 et …Fa6, ou …Fd7-b5) ou l’échanger.',
      'Le roque peut attendre : le jeu se passe souvent à l’aile dame.',
    ],
  },
  'Caro-Kann Defense': {
    structure: 'Structure solide c6-d5 ; souvent le fou c8 sort avant …e6.',
    w: [
      "Gagner de l'espace (e5 dans la variante d'avance, h4-h5 contre le fou f5/g6).",
      'Exploiter l’avance de développement avant que les Noirs ne finissent leur sortie.',
      'Dans les structures avec la case e5, un cavalier en e5 est un atout.',
    ],
    b: [
      'Sortir le fou c8 avant …e6, puis jouer …c5 pour attaquer le centre.',
      'Rupture …c5 et pression sur d4 ; le roque peut se faire des deux côtés.',
      'Les finales sont souvent favorables grâce à la bonne structure de pions.',
    ],
  },
  "Queen's Gambit Declined": {
    structure: 'Centre d4-d5 ; la structure Carlsbad (pions c-d échangés) est fréquente.',
    w: [
      'Attaque de minorité : b4-b5 pour créer une faiblesse en c6 dans la structure Carlsbad.',
      'Ou bien e4 au centre préparé par f3, quand les pièces sont prêtes.',
      'Pression sur la colonne c et sur le pion d5.',
    ],
    b: [
      'Libérer le jeu par …c5 ou …e5 au bon moment.',
      'Activer le fou c8 (…b6 et …Fb7, ou après …dxc4 et …e5).',
      'Dans la structure Carlsbad, contre-jeu à l’aile roi (…Ce4, …f5).',
    ],
  },
  "Queen's Gambit Accepted": {
    structure: 'Les Noirs rendent le centre contre un développement libre ; souvent pion isolé blanc en d4.',
    w: [
      'Avec le pion isolé d4 : pièces actives, avant-poste e5, attaque sur le roi et poussée d5.',
      'Récupérer le pion c4 rapidement (e3 et Fxc4).',
    ],
    b: [
      'Bloquer le pion isolé en d5 et échanger les pièces : en finale, il devient une faiblesse.',
      '…c5 et …a6/…b5 pour gagner de l’espace à l’aile dame.',
    ],
  },
  'Slav Defense': {
    structure: 'Structure c6-d5 solide, le fou c8 sort avant …e6.',
    w: ['e4 au centre si possible ; sinon jeu sur l’aile dame avec a4 et b4.', 'Viser les cases faibles laissées par …b5 (variantes avec …dxc4).'],
    b: ['Sortir le fou c8 (f5 ou g4) puis …e6, …Cbd7, …c5 ou …e5 pour libérer le jeu.', 'Si les Blancs jouent mollement, …dxc4 et …b5 pour garder le pion.'],
  },
  'Semi-Slav Defense': {
    structure: 'Triangle c6-d5-e6 très solide ; positions riches et souvent tranchantes.',
    w: ['Préparer e4 (Dc2, Fd3) pour ouvrir le centre.', 'Attaque à l’aile roi si les Noirs roquent tôt.'],
    b: ['Rupture …dxc4 puis …b5, …c5 ou …e5 pour libérer le fou c8.', 'Contre-jeu rapide à l’aile dame.'],
  },
  "King's Indian Defense": {
    structure: 'Les Noirs laissent un grand centre aux Blancs puis l’attaquent ; souvent chaîne d5-e4 contre d6-e5.',
    w: [
      "Si le centre se ferme (d5), attaquer à l'aile dame : c5, b4, Cd2-c4 pour ouvrir la colonne c.",
      'Rapidité : chaque temps compte, les Noirs attaquent à l’aile roi.',
    ],
    b: [
      "Centre fermé : attaque à l'aile roi par …Ce8, …f5, …f4, …g5-g4.",
      'Centre ouvert : pression sur d4 avec le fou g7 et les pièces lourdes sur la colonne e.',
    ],
  },
  'Nimzo-Indian Defense': {
    structure: 'Le fou b4 cloue le cavalier c3 ; les Noirs acceptent souvent de donner la paire de fous contre des pions doublés.',
    w: ['Garder la paire de fous et ouvrir la position (e4, f3).', 'Pions doublés en c : les utiliser pour contrôler le centre (c4, d4, e4).'],
    b: ['Bloquer la position (…d6, …e5, …c5) pour que les cavaliers soient meilleurs que les fous.', 'Attaquer les pions doublés c3-c4 (…Ca5, …Fa6, …Tc8).'],
  },
  "Queen's Indian Defense": {
    structure: 'Les Noirs contrôlent la case e4 avec le fou b7.',
    w: ['Fianchetto g3/Fg2 pour contester la grande diagonale ; poussée d5 si elle est possible.', 'Prendre de l’espace au centre avec e4 préparé.'],
    b: ['Contrôle de e4 (…Fb7, …Ce4), puis …d5 ou …c5.', 'Positions solides : chercher à égaliser par échanges.'],
  },
  'English Opening': {
    structure: 'Ouverture souple, souvent une Sicilienne inversée ; le jeu se passe à l’aile dame et au centre.',
    w: ['Fianchetto g3/Fg2 vers la grande diagonale, puis b4-b5 à l’aile dame.', 'Contrôle de la case d5 avec Cc3 et le fou g2.'],
    b: ['Occuper le centre (…e5 ou …d5) tant que les Blancs jouent sur les ailes.', 'Contre-attaque à l’aile roi si les Blancs s’étendent à l’aile dame.'],
  },
  "King's Gambit Accepted": {
    structure: 'Les Blancs donnent le pion f pour ouvrir la colonne f et contrôler le centre.',
    w: ['Développement rapide, roque et pression sur f7 par la colonne f ouverte.', 'Reprendre le pion f4 si possible ; le centre e4-d4 vaut le pion.'],
    b: ['Garder le pion avec …g5 ou le rendre par …d5 pour se développer.', 'Le roi blanc est exposé : viser la diagonale e1-h4.'],
  },
  "King's Gambit Declined": {
    structure: 'Les Noirs refusent le pion, souvent avec …Fc5 qui empêche le petit roque blanc.',
    w: ['Préparer fxe5 ou f5 pour gagner de l’espace ; c3 et d4 au centre.'],
    b: ['Fou en c5 sur la diagonale a7-g1 : empêche le roque blanc.', 'Développement rapide et …d5 au bon moment.'],
  },
  'Scotch Game': {
    structure: 'Centre ouvert dès le 4e coup ; le cavalier d4 blanc est central.',
    w: ['Jeu actif des pièces, pression sur la colonne e ; e5 pour chasser le cavalier f6.'],
    b: ['Pression sur e4 et pièces actives ; …d5 libérateur.', 'Après …Cxd4 Dxd4, gagner des temps sur la dame blanche.'],
  },
  "Petrov's Defense": {
    structure: 'Position symétrique et très solide ; jeu ouvert sur la colonne e.',
    w: ['Petite initiative grâce au trait : c4 pour attaquer le cavalier e4, ou grand roque et attaque.'],
    b: ['Maintenir le cavalier en e4 soutenu par …d5, finir le développement et égaliser.'],
  },
  'Four Knights Game': {
    structure: 'Développement symétrique, centre e4/e5 ; souvent positions équilibrées.',
    w: ['Le clouage Fb5 et d4 au bon moment donnent un léger avantage d’espace.'],
    b: ['Rupture …d5 ou contre-clouage …Fb4 pour égaliser.'],
  },
  'Scandinavian Defense': {
    structure: 'La dame noire sort tôt (…Dxd5) ; structure c6-e6 solide ensuite.',
    w: ['Gagner des temps en attaquant la dame (Cc3, Cf3, Fd2) et prendre l’espace au centre avec d4.'],
    b: ['Placer la dame en a5 ou d6, sortir le fou c8 avant …e6, puis …c6 : position solide.'],
  },
  'Alekhine Defense': {
    structure: 'Les Noirs provoquent l’avance des pions blancs pour les attaquer ensuite.',
    w: ['Garder le grand centre (e5, d4, c4) sans le surétendre ; développement rapide.'],
    b: ['Saper le centre par …d6, …c5 ou …f6 ; les pions avancés deviennent des cibles.'],
  },
  'Pirc Defense': {
    structure: 'Fianchetto noir (…g6, …Fg7) face à un centre e4-d4.',
    w: ['Attaque directe : f4, Fe3, Dd2 et grand roque, puis h4-h5.'],
    b: ['Frapper le centre par …e5 ou …c5 ; le fou g7 doit rester actif.'],
  },
  'Modern Defense': {
    structure: 'Comme la Pirc mais encore plus souple : les Noirs retardent …Cf6.',
    w: ['Occuper le centre et attaquer à l’aile roi (Fe3, Dd2, h4).'],
    b: ['Contre-attaque au centre avec …c5, …d6 et …e5 ; jeu sur les cases noires.'],
  },
  'Dutch Defense': {
    structure: 'Pion f5 noir : contrôle de e4 et ambitions à l’aile roi, au prix d’un roi un peu exposé.',
    w: ['Fianchetto g3/Fg2, contrôle de e4 et rupture e4 ; cibler la case e6 affaiblie.'],
    b: ['Attaque à l’aile roi (…De8-h5, …f4) ou structure Stonewall avec un cavalier en e4.'],
  },
  'Benoni Defense': {
    structure: 'Majorité blanche au centre (d5, e4) contre majorité noire à l’aile dame.',
    w: ['Rupture e5 au centre ; bloquer l’aile dame avec a4.'],
    b: ['Expansion …a6, …b5 à l’aile dame ; fou g7 sur la grande diagonale ; case e5 pour un cavalier.'],
  },
  'Grünfeld Defense': {
    structure: 'Les Noirs détruisent le centre blanc par …d5 et …c5 et le visent avec le fou g7.',
    w: ['Grand centre c3-d4-e4 mobile : pousser d5 au bon moment, attaque possible à l’aile roi.'],
    b: ['Pression maximale sur d4 (…c5, …Cc6, …Fg4) ; majorité à l’aile dame en finale.'],
  },
  'Catalan Opening': {
    structure: 'Fou g2 sur la grande diagonale vers b7 et l’aile dame noire.',
    w: ['Pression à long terme sur l’aile dame ; récupérer le pion c4 si les Noirs l’ont pris.'],
    b: ['Libérer le fou c8 (…b6/…Fb7 ou …dxc4 et …b5) ; …c5 pour contester le centre.'],
  },
  'London System': {
    structure: 'Système Fd3/Ff4, pions c3-d4-e3 : solide et facile à jouer.',
    w: ['Cavalier en e5 soutenu par f4 et attaque à l’aile roi ; ou rupture e4 préparée.'],
    b: ['…c5 et pression sur d4 avec …Db6 sur b2 ; échanger le fou f4 par …Ch5 ou …Fd6.'],
  },
  "Queen's Pawn Game": {
    structure: 'Ouvertures de pion dame sans plan fixe : souvent proches du système de Londres ou du Colle.',
    w: ['Construire un centre solide (c3, d4, e3) puis e4 ou Ce5 et attaque à l’aile roi.'],
    b: ['Prendre sa part du centre (…d5, …c5) et développer les fous avant de fermer avec …e6.'],
  },
  'Vienna Game': {
    structure: 'Cc3 prépare souvent f4 : un gambit du roi retardé.',
    w: ['f4 pour ouvrir la colonne f ; fou c4 contre f7.'],
    b: ['…d5 au bon moment pour frapper le centre ; …Fc5 contre la diagonale du roi blanc.'],
  },
  "Bishop's Opening": {
    structure: 'Le fou c4 sort avant le cavalier : souple, souvent transposition vers l’Italienne.',
    w: ['Pression sur f7, d3 et Cf3, puis c3 et d4.'],
    b: ['…Cf6 et …d5 pour frapper le centre ; …c6 prépare …d5.'],
  },
  'Philidor Defense': {
    structure: 'Les Noirs défendent e5 avec …d6 : solide mais passif.',
    w: ['Exploiter l’espace : pièces actives, f4 ou attaque à l’aile roi.'],
    b: ['Garder le point e5, roquer et chercher …c6/…b5 ou …exd4 et pression sur e4.'],
  },
  "King's Pawn Game": {
    structure: '1.e4 e5 sans ouverture nommée : principes généraux.',
    w: ['Développer vite les pièces mineures, roquer, et pousser d4 pour ouvrir le centre.'],
    b: ['Tenir e5, développer et répondre à d4 par …exd4 ou …d6.'],
  },
  'Réti Opening': {
    structure: 'Les Blancs attaquent le centre à distance (Cf3, c4, g3).',
    w: ['Pression sur d5 et sur la grande diagonale ; b3/Fb2 pour un double fianchetto.'],
    b: ['Occuper le centre avec …d5, …e5 si possible ; ne pas se laisser étouffer.'],
  },
  'Zukertort Opening': {
    structure: 'Après 1.Cf3, ouverture souple : transposition fréquente vers d’autres ouvertures.',
    w: ['Choisir sa structure selon la réponse noire (Réti, Catalane, Londres).'],
    b: ['Prendre le centre (…d5) et développer harmonieusement.'],
  },
  'Bird Opening': {
    structure: 'Pion f4 blanc : comme une Hollandaise avec un temps de plus.',
    w: ['Contrôle de e5, cavalier en e5 et attaque à l’aile roi.'],
    b: ['…d5 et …g6 pour viser la grande diagonale ; le gambit …e5 est une option.'],
  },
  'Nimzowitsch Defense': {
    structure: 'Après …Cc6, les Noirs invitent les Blancs à prendre le centre.',
    w: ['Prendre l’espace (d4, d5) et chasser le cavalier.'],
    b: ['…d5 ou …e5 pour contester le centre ; développement rapide.'],
  },
  'Tarrasch Defense': {
    structure: 'Les Noirs acceptent souvent un pion isolé en d5 contre un jeu libre.',
    w: ['Bloquer et attaquer le pion isolé d5 ; fianchetto g3/Fg2.'],
    b: ['Pièces actives, …d4 pour gagner de l’espace ; éviter les finales où le pion isolé est faible.'],
  },
  'Bogo-Indian Defense': {
    structure: 'Le fou b4 échec force un choix aux Blancs ; positions solides.',
    w: ['Garder la paire de fous et prendre le centre avec e4.'],
    b: ['…d5 ou …d6 et …e5 ; échanger le fou b4 si nécessaire.'],
  },
};

/** Familles du livre rattachées à un plan existant. */
const ALIASES: Record<string, string> = {
  'London System, with Bd3': 'London System',
  'London System, with Be2': 'London System',
  'Indian Defense': "Queen's Pawn Game",
  'Neo-Grünfeld Defense': 'Grünfeld Defense',
  'Blackmar-Diemer Gambit Accepted': "Queen's Pawn Game",
  'Blackmar-Diemer Gambit Declined': "Queen's Pawn Game",
  'Colle System': "Queen's Pawn Game",
  'Torre Attack': "Queen's Pawn Game",
  'Trompowsky Attack': "Queen's Pawn Game",
  'Richter-Veresov Attack': "Queen's Pawn Game",
  'Three Knights Opening': 'Four Knights Game',
  'Center Game': "King's Pawn Game",
  'Danish Gambit': "King's Pawn Game",
  'Ponziani Opening': "King's Pawn Game",
  'Robatsch Defense': 'Modern Defense',
  'Mieses Opening': "Queen's Pawn Game",
};

/** Plan de jeu d'une famille du livre (ou d'une famille apparentée), s'il est connu. */
export function planFor(family: string): OpeningPlan | null {
  return PLANS[family] ?? PLANS[ALIASES[family] ?? ''] ?? null;
}

/** Nombre de familles couvertes (pour les tests). */
export const PLAN_FAMILIES = Object.keys(PLANS);
