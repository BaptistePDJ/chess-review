#!/usr/bin/env python3
"""
Génère src/assets/openings.json à partir du jeu de données lichess-org/chess-openings (CC0).
  pip install chess
  python3 scripts/build-openings.py
Chaque entrée : [eco, nom, coups UCI séparés par des espaces, position (FEN sans compteurs de coups)].
"""
import csv, io, json, sys, urllib.request
import chess

BASE = "https://raw.githubusercontent.com/lichess-org/chess-openings/master/"
OUT = "src/assets/openings.json"

entries, seen = [], set()
for letter in "abcde":
    raw = urllib.request.urlopen(f"{BASE}{letter}.tsv").read().decode("utf-8")
    for row in csv.DictReader(io.StringIO(raw), delimiter="\t"):
        board, ucis = chess.Board(), []
        for token in row["pgn"].replace(".", ". ").split():
            if token.endswith(".") or token[0].isdigit():
                continue
            move = board.parse_san(token)
            ucis.append(move.uci())
            board.push(move)
        key = (row["name"], " ".join(ucis))
        if key in seen:
            continue
        seen.add(key)
        entries.append([row["eco"], row["name"], " ".join(ucis), " ".join(board.fen().split(" ")[:3])])

with open(OUT, "w", encoding="utf-8") as f:
    json.dump({"source": "lichess-org/chess-openings (CC0)", "openings": entries}, f, ensure_ascii=False, separators=(",", ":"))
print(f"{len(entries)} ouvertures écrites dans {OUT}", file=sys.stderr)
