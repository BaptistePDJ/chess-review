import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

const PIECES: Record<string, string> = { N: 'cavalier', B: 'fou', R: 'tour', Q: 'dame', K: 'roi' };

/** Coup en notation algébrique (SAN anglaise de chess.js) → phrase française à lire : « Cxe5+ » → « cavalier prend e5, échec ». */
export function sanToSpeech(san: string): string {
  const mate = san.includes('#');
  const check = !mate && san.includes('+');
  const s = san.replace(/[+#!?]/g, '');
  let out: string;
  if (s === 'O-O-O') out = 'grand roque';
  else if (s === 'O-O') out = 'petit roque';
  else {
    const m = /^([NBRQK])?([a-h]?[1-8]?)(x)?([a-h][1-8])(?:=([NBRQ]))?$/.exec(s);
    if (!m) return san;
    const [, piece, from, takes, to, promo] = m;
    out = [
      piece ? PIECES[piece] : takes ? `pion ${from}` : 'pion',
      piece && from ? from : '',
      takes ? 'prend' : '',
      to,
      promo ? `promotion en ${PIECES[promo]}` : '',
    ].filter(Boolean).join(' ');
  }
  return out + (mate ? ', échec et mat' : check ? ', échec' : '');
}

/** Texte nettoyé pour la synthèse vocale : sans émojis ni symboles décoratifs, coups en toutes lettres. */
export function speakable(text: string): string {
  return text
    // Seuls les coups reconnaissables sont convertis (« e5 » seul peut être une case : laissé tel quel).
    .replace(/\b(O-O-O|O-O|[NBRQK][a-h]?[1-8]?x?[a-h][1-8][+#]?|[a-h]x[a-h][1-8](?:=[NBRQ])?[+#]?|[a-h][1-8](?:=[NBRQ])[+#]?|[a-h][1-8][+#])(?=[\s.,;:)!?]|$)/g, (m) => sanToSpeech(m))
    .replace(/[\p{Extended_Pictographic}\u2190-\u21ff\u2600-\u27bf\uFE0F•★]/gu, '')
    .replace(/≈/g, 'environ')
    .replace(/(\d)\.(\d)/g, '$1,$2')
    .replace(/(?<![\w])[−-](?=\d)/g, 'moins ')
    .replace(/\s*·\s*/g, ', ')
    .replace(/\s+([.,])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Lecture à voix haute (français). Sur Android : plugin de synthèse vocale (la WebView n'a pas speechSynthesis) ;
 * dans un navigateur : Web Speech API. Une nouvelle lecture coupe la précédente.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  speaking = signal(false);
  readonly available = Capacitor.isNativePlatform() || (typeof speechSynthesis !== 'undefined');
  private token = 0;

  async speak(text: string): Promise<void> {
    const t = speakable(text);
    if (!t || !this.available) return;
    const my = ++this.token;
    await this.stop(false);
    this.speaking.set(true);
    try {
      if (Capacitor.isNativePlatform()) {
        const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
        await TextToSpeech.speak({ text: t, lang: 'fr-FR', rate: 1.0 });
      } else {
        await new Promise<void>((resolve) => {
          const u = new SpeechSynthesisUtterance(t);
          u.lang = 'fr-FR';
          const fr = speechSynthesis.getVoices().find((v) => v.lang.startsWith('fr'));
          if (fr) u.voice = fr;
          u.onend = u.onerror = () => resolve();
          speechSynthesis.speak(u);
        });
      }
    } catch {
      /* synthèse indisponible ou interrompue */
    } finally {
      if (my === this.token) this.speaking.set(false);
    }
  }

  async stop(bump = true): Promise<void> {
    if (bump) this.token++;
    this.speaking.set(false);
    try {
      if (Capacitor.isNativePlatform()) {
        const { TextToSpeech } = await import('@capacitor-community/text-to-speech');
        await TextToSpeech.stop();
      } else if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    } catch {
      /* rien à arrêter */
    }
  }
}
