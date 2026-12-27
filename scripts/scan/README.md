# Entraînement des réseaux du scan

Ces scripts fabriquent `src/assets/scan/corners.onnx` et `pieces.onnx`. L'appli n'en a pas besoin : ils servent à les refaire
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

1. `sets.py` : jeux de pièces en deux dimensions. `real.py` : photos réelles étiquetées.
2. `build.py` : rendus en trois dimensions, écrans et pages de livre fabriqués. `chesscom.py` : écrans aux dessins de chess.com.
3. `train_c.py 2200 4` (coins) et `train_b.py 2600 4` (pièces) : nombre d'étapes, nombre de cœurs.
4. `export.py ../../src/assets/scan cb` : export ONNX, poids en demi-précision.

`common.py` et `net.py` fixent la géométrie et l'entrée des réseaux : `src/app/core/scan/geometry.ts` doit rester d'accord avec eux.
Une photo sur cinq (`data.real_split`), trois jeux de dessins (`gen2d.HOLD`) et une image chess.com sur quatre ne servent jamais à l'entraînement.
