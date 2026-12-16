import { Chess } from 'chess.js';
import { pieceName } from './explain';

/** Courtes explications de principe sur un coup d'ouverture (règles simples, sans moteur). */
export function ideasOf(fen: string, uci: string): string[] {
  try {
    const g = new Chess(fen);
    const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    const moveNo = parseInt(fen.split(' ')[5], 10) || 1;
    const ideas: string[] = [];

    if (m.flags.includes('k') || m.flags.includes('q')) {
      ideas.push('Roque : le roi se met à l’abri et la tour entre en jeu.');
    } else if (m.piece === 'p') {
      if (m.captured === 'p') ideas.push('Échange de pions : change la structure et ouvre des lignes.');
      else if (m.captured) ideas.push(`Le pion capture ${pieceName(m.captured)}.`);
      else if (['d4', 'e4', 'd5', 'e5'].includes(m.to)) ideas.push('Occupe le centre avec un pion.');
      else if (['c4', 'c5', 'f4', 'f5'].includes(m.to)) ideas.push('Pousse un pion de flanc pour contester le centre.');
      else if (['b3', 'g3', 'b6', 'g6'].includes(m.to)) ideas.push('Prépare le fianchetto du fou.');
      else ideas.push('Gagne de l’espace ou prépare le développement des pièces.');
    } else if (m.piece === 'n' || m.piece === 'b') {
      const backRank = m.color === 'w' ? '1' : '8';
      if (m.piece === 'b' && ['b2', 'g2', 'b7', 'g7'].includes(m.to)) {
        ideas.push('Fianchetto : le fou surveille la grande diagonale.');
      } else if (m.from[1] === backRank) {
        ideas.push(m.piece === 'n' ? 'Développe un cavalier.' : 'Développe un fou.');
      } else {
        ideas.push(m.piece === 'n' ? 'Replace le cavalier sur une meilleure case.' : 'Replace le fou sur une meilleure diagonale.');
      }
    } else if (m.piece === 'q') {
      ideas.push(moveNo <= 5 ? 'Sortie précoce de la dame : puissante, mais exposée aux attaques de pièces.' : 'Active la dame.');
    } else if (m.piece === 'r') {
      ideas.push('Place la tour sur une colonne utile.');
    } else if (m.piece === 'k') {
      ideas.push('Déplace le roi (le droit au roque est perdu).');
    }

    if (m.captured && m.piece !== 'p') ideas.push(`Capture ${pieceName(m.captured)}.`);
    if (g.inCheck()) ideas.push('Donne échec.');
    return ideas;
  } catch {
    return [];
  }
}
