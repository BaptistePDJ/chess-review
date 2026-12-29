# Entraînement des réseaux du scan

Ces scripts fabriquent `corners.onnx`, `pieces.onnx` et `real.onnx` dans `src/assets/scan/`. L'appli n'en a pas besoin : ils servent à les refaire
ou à les améliorer. Compter une dizaine de Go de disque et environ 4 h sur 4 cœurs, sans carte graphique.

```sh
python -m venv v && v/bin/pip install torch timm onnx onnxruntime opencv-python-headless pyarrow cairosvg pillow
```

À télécharger dans `raw/` (les scripts se lancent depuis le dossier qui contient `raw/`, avec un dossier `c/` vide pour les caches) :

| Dossier | Source | Licence |
| --- | --- | --- |
| `raw/hf/` | [PeterAM4/chessboard-renders](https://huggingface.co/datasets/PeterAM4/chessboard-renders) : `train/`, `test_*/` | CC BY 4.0 |
| `raw/dopaul/` | [chess-pieces-merged](https://huggingface.co/datasets/dopaul/chess-pieces-merged), [chess-board-segmentation](https://huggingface.co/datasets/dopaul/chess-board-segmentation) | CC BY 4.0 |
| `raw/ext/honi05/` | [honi05/chess-positions-cv](https://huggingface.co/datasets/honi05/chess-positions-cv) : `sample.zip` | CC0 |
| `raw/deb/x/` | paquets Debian `pychess` et `scid-data`, extraits avec `dpkg -x` | GPL |

Puis, dans l'ordre :

1. `sets.py` : jeux de pièces en deux dimensions. `build.py` : rendus en trois dimensions, écrans et pages de livre fabriqués.
   `chesscom.py` : écrans aux dessins de chess.com. `real_c.py` : photos réelles et leurs coins.
2. `train_c.py 2200 4` (coins) et `train_b.py 2600 4` (pièces) : nombre d'étapes, nombre de cœurs. Résultat : `corner.pt`, `board.pt`.
3. `real_b.py` : photos réelles et leurs pièces, étiquetées avec l'aide des deux réseaux (le jeu d'origine contient des erreurs).
4. Reprises courtes : `train_c.py 400 4 ft` et `train_b.py 700 4 ft`. Résultat : `corner2.pt`, `board2.pt`, à renommer sans le 2.
5. Facultatif, pour un échiquier précis : `train_c.py 500 2 perso` et `train_b.py 900 3 perso` repartent des versions 2 et ajoutent
   `perso.npz`, fabriqué à partir de photos personnelles (absentes du dépôt) : `L`, `Q` (photos réduites et coins), `B`, `G` (échiquiers
   redressés et pièces), `DB`, `DG` (diagrammes de livre). Résultat : `corner3.pt`, `board3.pt`. Garder des positions entières pour le test,
   pas des photos isolées. Les réseaux livrés sont la moyenne des poids avant et après cette reprise (deux reprises pour les pièces) :
   elle garde presque tout le gain sur l'échiquier personnel sans perdre sur les écrans et les livres.
6. `train_h.py 2000 4 real.pt` : lecteur de vrais échiquiers à 64 px par case (`net.HdNet`). Il attend dans `hd/` des listes `pickle` de
   `(échiquier redressé 640×704 en JPEG, grille 8×8, nom)`, où 255 marque une case à ignorer (main qui cache la pièce) : `r_*` (rendus),
   puis `perso`, `sura`, `dop` (couples entraînement, test), `t_test_iid` et `t_test_unseen_pieces`. Les images `ext_…` de surawut sont
   à écarter : vues partielles, proches des photos de test. La fenêtre de 6×6 cases tirée au hasard évite d'apprendre où les pièces
   se trouvent d'habitude.
7. `export.py ../../src/assets/scan cbh` : export ONNX, poids en demi-précision.

`common.py` et `net.py` fixent la géométrie et l'entrée des réseaux : `src/app/core/scan/geometry.ts` doit rester d'accord avec eux.
Une photo sur cinq (`real_c.garde`), trois jeux de dessins (`gen2d.HOLD`) et une image chess.com sur quatre ne servent jamais à l'entraînement.
