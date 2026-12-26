import { Chess } from 'chess.js';
import { PositionEval, Side } from './models';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const A_PIECE: Record<string, string> = { p: 'un pion', n: 'un cavalier', b: 'un fou', r: 'une tour', q: 'la dame', k: 'le roi' };
const THE_PIECE: Record<string, string> = { p: 'le pion', n: 'le cavalier', b: 'le fou', r: 'la tour', q: 'la dame', k: 'le roi' };

export const pieceName = (type: string): string => A_PIECE[type] ?? 'une pièce';

interface MoveInfo {
  san: string; piece: string; captured?: string; check: boolean; mate: boolean;
  promo: boolean; castle: boolean; from: string; to: string; after: string;
}

function describe(fen: string, uci: string): MoveInfo {
  const g = new Chess(fen);
  const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return {
    san: m.san, piece: m.piece, captured: m.captured, check: g.inCheck(), mate: g.isCheckmate(),
    promo: !!m.promotion, castle: m.flags.includes('k') || m.flags.includes('q'),
    from: m.from, to: m.to, after: g.fen(),
  };
}

const joinFr = (a: string[]) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} et ${a[a.length - 1]}` : (a[0] ?? ''));
const moverWin = (cp: number, color: Side) => {
  const c = Math.max(-1000, Math.min(1000, cp));
  const w = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
  return color === 'w' ? w : 100 - w;
};

/** Mat annoncé du point de vue du joueur : >0 il mate, <0 il est maté ; null sinon. */
function moverMate(e: PositionEval, color: Side): number | null {
  if (e.mate === null || e.mate === 0) return null;
  return color === 'w' ? e.mate : -e.mate;
}

export function evalText(e: PositionEval, color: Side): string {
  if (e.mate === 0) return 'mat';
  const m = moverMate(e, color);
  if (m !== null) return m > 0 ? `mat en ${m}` : `mat subi en ${-m}`;
  const pawns = (color === 'w' ? e.cp : -e.cp) / 100;
  return (pawns >= 0 ? '+' : '−') + Math.abs(pawns).toFixed(1);
}

function balance(g: Chess, color: Side): number {
  let s = 0;
  for (const row of g.board()) for (const sq of row) if (sq) s += (sq.color === color ? 1 : -1) * VALUE[sq.type];
  return s;
}

/** Variation de matériel (pour `color`) le long d'une variante, entre la version tronquée d'un coup et complète. */
function materialRange(fen: string, pv: string[] | undefined, color: Side): [number, number] {
  if (!pv?.length) return [0, 0];
  const g = new Chess(fen);
  const start = balance(g, color);
  const out: number[] = [];
  for (const uci of pv.slice(0, 8)) {
    try {
      g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    out.push(balance(g, color) - start);
  }
  const last = out[out.length - 1] ?? 0;
  const prev = out.length > 1 ? out[out.length - 2] : 0;
  return [Math.min(last, prev), Math.max(last, prev)];
}

/** Plus grosse menace de capture contre les pièces de `victim` (échange défavorable, hors roi). */
function strongestThreat(fen: string, victim: Side): { square: string; piece: string; net: number } | null {
  try {
    const attacker: Side = victim === 'w' ? 'b' : 'w';
    if (new Chess(fen).inCheck()) return null;
    const parts = fen.split(' ');
    if (parts[1] !== attacker) {
      parts[1] = attacker;
      parts[3] = '-';
    }
    const g = new Chess(parts.join(' '));
    let best: { square: string; piece: string; net: number } | null = null;
    for (const cap of g.moves({ verbose: true }).filter((m) => m.captured && m.captured !== 'k')) {
      const h = new Chess(g.fen());
      h.move(cap.san);
      const recapture = h.moves({ verbose: true }).some((m) => m.to === cap.to && m.captured);
      const net = VALUE[cap.captured!] - (recapture ? VALUE[cap.piece] : 0);
      if (!best || net > best.net) best = { square: cap.to, piece: cap.captured!, net };
    }
    return best;
  } catch {
    return null;
  }
}

interface BestCtx { fen: string; color: Side; bestUci: string; evalBefore: PositionEval }

/** Pourquoi le meilleur coup est le meilleur. */
export function explainBest(p: BestCtx): string[] {
  const d = describe(p.fen, p.bestUci);
  const lines = [`Le meilleur coup était ${d.san}.`];
  const mate = moverMate(p.evalBefore, p.color);

  if (d.mate) lines.push('Il met mat immédiatement.');
  else if (mate !== null && mate > 0) lines.push(`Il mène à un mat en ${mate}.`);
  else {
    const reasons: string[] = [];
    if (d.captured) reasons.push(`capture ${A_PIECE[d.captured]}`);
    if (d.check) reasons.push('donne échec');
    if (d.promo) reasons.push('promeut un pion');
    if (d.castle) reasons.push('met votre roi en sécurité');
    const before = strongestThreat(p.fen, p.color);
    if (before && before.net >= 2) {
      const after = strongestThreat(d.after, p.color);
      if (!after || after.net < 2) reasons.push(`répond à la menace sur ${THE_PIECE[before.piece]} en ${before.square}`);
    }
    if (reasons.length) lines.push(`Ce coup ${joinFr(reasons)}.`);

    const gain = materialRange(p.fen, p.evalBefore.pv, p.color)[0];
    if (gain >= 2) lines.push(`Dans la suite principale du moteur, vous gagnez environ ${gain} points de matériel.`);
  }

  if (p.evalBefore.secondCp != null) {
    const gap = moverWin(p.evalBefore.cp, p.color) - moverWin(p.evalBefore.secondCp, p.color);
    if (gap >= 15) {
      lines.push(`C'était pratiquement le seul bon coup : l'option suivante fait perdre environ ${Math.round(gap)} % de chances de gain.`);
    }
  }
  if (lines.length === 1) {
    lines.push(`C'est le coup qui conserve le mieux votre position (évaluation : ${evalText(p.evalBefore, p.color)}).`);
  }
  return lines;
}

interface AttemptCtx { fen: string; color: Side; attemptUci: string; evalBefore: PositionEval; evalAfter: PositionEval }

/** Pourquoi le coup tenté est insuffisant. */
export function explainAttempt(p: AttemptCtx): string[] {
  const d = describe(p.fen, p.attemptUci);
  const lines = [`${d.san} fait passer l'évaluation de ${evalText(p.evalBefore, p.color)} à ${evalText(p.evalAfter, p.color)}.`];

  const reply = p.evalAfter.bestMove;
  const mate = moverMate(p.evalAfter, p.color);
  if (reply) {
    try {
      const r = describe(d.after, reply);
      if (mate !== null && mate < 0) {
        lines.push(`Il permet à l'adversaire de jouer ${r.san}, avec un mat en ${-mate}.`);
      } else if (r.captured) {
        const taken = r.to === d.to ? ' : la pièce que vous venez de jouer est prise' : '';
        lines.push(`Il permet à l'adversaire de jouer ${r.san} et de prendre ${A_PIECE[r.captured]}${taken}.`);
      } else if (r.check) {
        lines.push(`L'adversaire peut répondre ${r.san} avec échec, et prend l'initiative.`);
      } else {
        // Coup manqué, par exemple : l'avantage a fondu, mais l'adversaire n'est pas mieux pour autant.
        const stillFine = (p.color === 'w' ? p.evalAfter.cp : -p.evalAfter.cp) >= -50;
        lines.push(stillFine
          ? `L'adversaire peut répondre ${r.san} et limiter les dégâts.`
          : `L'adversaire peut répondre ${r.san}, qui lui donne une position nettement meilleure.`);
      }
    } catch {
      /* variante illisible : on ignore */
    }
  }

  const threat = strongestThreat(p.fen, p.color);
  if (threat && threat.net >= 2) {
    const still = strongestThreat(d.after, p.color);
    if (still && still.net >= 2 && still.square === threat.square) {
      lines.push(`La menace sur ${THE_PIECE[threat.piece]} en ${threat.square} n'est pas parée.`);
    }
  }

  const loss = materialRange(d.after, p.evalAfter.pv, p.color)[1];
  if (loss <= -2) lines.push(`Dans la suite principale du moteur, vous perdez environ ${-loss} points de matériel.`);
  return lines;
}

export type FaultKind = 'mate-allowed' | 'mate-missed' | 'hung' | 'unprotected' | 'other';
export const FAULT_LABELS: Record<FaultKind, string> = {
  'mate-allowed': 'Mat permis',
  'mate-missed': 'Mat manqué',
  hung: 'Pièce jouée laissée en prise',
  unprotected: 'Autre pièce laissée sans défense',
  other: 'Mauvais plan ou tactique manquée',
};

/** Type de faute (pour repérer tes fautes typiques) : d'après la meilleure réponse adverse au coup joué. */
export function faultKind(p: { fen: string; color: Side; playedUci: string; evalBefore: PositionEval; evalAfterPlayed: PositionEval }): FaultKind {
  const after = moverMate(p.evalAfterPlayed, p.color);
  if (after !== null && after < 0) return 'mate-allowed';
  const before = moverMate(p.evalBefore, p.color);
  if (before !== null && before > 0) return 'mate-missed';
  const reply = p.evalAfterPlayed.bestMove;
  if (!reply) return 'other';
  try {
    const d = describe(p.fen, p.playedUci);
    const r = describe(d.after, reply);
    if (r.captured && VALUE[r.captured] >= 3) return r.to === d.to ? 'hung' : 'unprotected';
  } catch {
    /* coup illisible */
  }
  return 'other';
}
