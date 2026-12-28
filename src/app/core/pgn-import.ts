import { Chess } from 'chess.js';
import { ChessComGame } from './models';

export interface ParsedPgn {
  games: ChessComGame[];
  errors: string[];
}

const MAX_GAMES = 200;
const SUPPORTED_VARIANTS = ['standard', 'chess', 'from position'];

export function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Résultat PGN → libellés proches de ceux de chess.com. */
function resultOf(code: string): { white: string; black: string } {
  if (code === '1-0') return { white: 'win', black: 'resigned' };
  if (code === '0-1') return { white: 'resigned', black: 'win' };
  if (code === '1/2-1/2' || code === '½-½') return { white: 'agreed', black: 'agreed' };
  return { white: 'unknown', black: 'unknown' };
}

/** « 2024.05.12 » (les « ?? » sont tolérés) → secondes Unix ; maintenant si illisible. */
function endTime(h: Record<string, string | null>): number {
  const m = /^(\d{4})\.(\d{2}|\?\?)\.(\d{2}|\?\?)$/.exec((h['UTCDate'] ?? h['Date'] ?? '').trim());
  if (!m) return Math.floor(Date.now() / 1000);
  const month = m[2] === '??' ? 0 : parseInt(m[2], 10) - 1;
  const day = m[3] === '??' ? 1 : parseInt(m[3], 10);
  return Math.floor(Date.UTC(parseInt(m[1], 10), month, day) / 1000);
}

function playerNames(h: Record<string, string | null>): [string, string] {
  const clean = (v: string | null | undefined, fallback: string) => {
    const t = (v ?? '').trim();
    return !t || t === '?' ? fallback : t;
  };
  let white = clean(h['White'], 'Blancs');
  let black = clean(h['Black'], 'Noirs');
  if (white.toLowerCase() === black.toLowerCase()) {
    white = `${white} (Blancs)`;
    black = `${black} (Noirs)`;
  }
  return [white, black];
}

function parseOne(chunk: string, index: number): ChessComGame | string {
  const label = `Partie ${index + 1}`;
  const chess = new Chess();
  try {
    chess.loadPgn(chunk);
  } catch (e) {
    return `${label} : PGN illisible (${((e as Error).message || 'format invalide').split('\n')[0]}).`;
  }
  const sans = chess.history();
  if (!sans.length) return `${label} : aucun coup trouvé.`;

  const h = chess.header();
  const variant = (h['Variant'] ?? '').trim().toLowerCase();
  if (variant && !SUPPORTED_VARIANTS.includes(variant)) return `${label} : la variante « ${h['Variant']} » n'est pas prise en charge.`;

  const [white, black] = playerNames(h);
  const code = (h['Result'] ?? /(1-0|0-1|1\/2-1\/2|\*)\s*$/.exec(chunk)?.[1] ?? '*').trim();
  const res = resultOf(code);

  return {
    url: `pgn-import:${hash(`${white}|${black}|${h['FEN'] ?? ''}|${sans.join(' ')}`)}`,
    pgn: chunk,
    rules: 'chess',
    time_class: 'pgn',
    time_control: h['TimeControl'] ?? '-',
    end_time: endTime(h),
    rated: false,
    white: { username: white, rating: parseInt(h['WhiteElo'] ?? '', 10) || 0, result: res.white },
    black: { username: black, rating: parseInt(h['BlackElo'] ?? '', 10) || 0, result: res.black },
  };
}

/** Lit un texte PGN contenant une ou plusieurs parties. */
export function parsePgnText(text: string): ParsedPgn {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!clean) return { games: [], errors: ['Colle un PGN ou choisis un fichier .pgn.'] };

  // Une nouvelle partie commence à chaque étiquette [Event ...] ; sans étiquette, tout le texte est une partie.
  const chunks = clean.split(/^(?=\[Event\s)/m).map((c) => c.trim()).filter(Boolean);
  const errors: string[] = [];
  if (chunks.length > MAX_GAMES) errors.push(`Seules les ${MAX_GAMES} premières parties sont importées.`);

  const games: ChessComGame[] = [];
  chunks.slice(0, MAX_GAMES).forEach((chunk, i) => {
    const parsed = parseOne(chunk, i);
    if (typeof parsed === 'string') errors.push(parsed);
    else games.push(parsed);
  });
  return { games, errors };
}
