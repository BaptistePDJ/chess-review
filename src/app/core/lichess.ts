import { ChessComGame } from './models';

/**
 * Parties Lichess : l'export PGN de l'API publique (`/api/games/user/<pseudo>`) est converti au format des parties
 * chess.com utilisé partout dans l'appli. Le nom d'ouverture de Lichess devient un en-tête ECOUrl, ce qui permet aux
 * statistiques par ouverture de fonctionner à l'identique.
 */
export const LICHESS = 'https://lichess.org';

const SPEED: Record<string, string> = {
  ultrabullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily',
};

/** Cadence d'après l'en-tête Event (« Rated Blitz game ») ou, à défaut, d'après la pendule (règle de Lichess). */
function timeClass(h: Record<string, string>): string {
  const ev = /(UltraBullet|Bullet|Blitz|Rapid|Classical|Correspondence)/i.exec(h['Event'] ?? '')?.[1];
  if (ev) return SPEED[ev.toLowerCase()];
  const m = /^(\d+)\+(\d+)$/.exec(h['TimeControl'] ?? '');
  if (!m) return 'daily';
  const t = +m[1] + 40 * +m[2];
  return t < 180 ? 'bullet' : t < 480 ? 'blitz' : t < 1500 ? 'rapid' : 'classical';
}

function headersOf(chunk: string): Record<string, string> {
  const h: Record<string, string> = {};
  for (const m of chunk.matchAll(/^\[(\w+) "((?:[^"\\]|\\.)*)"\]$/gm)) h[m[1]] = m[2];
  return h;
}

/** Libellés de résultat proches de ceux de chess.com (le perdant : « timeout », « resigned »…). */
function results(h: Record<string, string>): { white: string; black: string } {
  const r = h['Result'];
  const term = (h['Termination'] ?? '').toLowerCase();
  const lose = term.includes('time') ? 'timeout' : term.includes('abandon') ? 'abandoned' : 'resigned';
  if (r === '1-0') return { white: 'win', black: lose };
  if (r === '0-1') return { white: lose, black: 'win' };
  if (r === '1/2-1/2') return { white: 'agreed', black: 'agreed' };
  return { white: 'unknown', black: 'unknown' };
}

/** Convertit un export PGN Lichess (plusieurs parties) ; ignore les variantes et les parties sans coups. */
export function lichessGamesFromPgn(text: string): ChessComGame[] {
  const chunks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n(?=\[Event )/).map((c) => c.trim()).filter(Boolean);
  const out: ChessComGame[] = [];
  for (let chunk of chunks) {
    const h = headersOf(chunk);
    const variant = (h['Variant'] ?? 'Standard').toLowerCase();
    if (variant !== 'standard' && variant !== 'from position') continue;
    const moves = chunk.replace(/^\[.*\]$/gm, '').trim();
    if (!/\d\.\s*\S/.test(moves)) continue;
    if (h['Opening'] && !h['ECOUrl']) {
      const slug = h['Opening'].replace(/[:,']/g, '').replace(/\s+/g, '-');
      chunk = chunk.replace(/^(\[Event [^\n]*\])/, `$1\n[ECOUrl "${LICHESS}/openings/${slug}"]`);
    }
    const date = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(h['UTCDate'] ?? h['Date'] ?? '');
    const time = /^(\d{2}):(\d{2}):(\d{2})$/.exec(h['UTCTime'] ?? '');
    const end = date ? Date.UTC(+date[1], +date[2] - 1, +date[3], +(time?.[1] ?? 0), +(time?.[2] ?? 0), +(time?.[3] ?? 0)) / 1000 : Date.now() / 1000;
    const res = results(h);
    out.push({
      url: h['Site'] || `${LICHESS}/${h['GameId'] ?? Math.random().toString(36).slice(2)}`,
      pgn: chunk,
      rules: 'chess',
      time_class: timeClass(h),
      time_control: h['TimeControl'] ?? '-',
      end_time: Math.floor(end),
      rated: /rated/i.test(h['Event'] ?? ''),
      white: { username: h['White'] ?? 'Blancs', rating: parseInt(h['WhiteElo'] ?? '', 10) || 0, result: res.white },
      black: { username: h['Black'] ?? 'Noirs', rating: parseInt(h['BlackElo'] ?? '', 10) || 0, result: res.black },
    });
  }
  return out.sort((a, b) => b.end_time - a.end_time);
}

/** Mois (début, fin en ms) depuis la création du compte jusqu'à maintenant, du plus ancien au plus récent. */
export function monthWindows(createdAt: number, now = Date.now()): [number, number][] {
  const out: [number, number][] = [];
  const d = new Date(createdAt);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  for (;;) {
    const start = Date.UTC(y, m, 1);
    if (start > now) break;
    const end = Date.UTC(y, m + 1, 1);
    out.push([start, end]);
    m++;
    if (m === 12) { m = 0; y++; }
  }
  return out;
}
