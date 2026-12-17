import { Injectable, signal } from '@angular/core';

const KEY = 'chess-review:sound';

/** Petits sons de coups synthétisés (Web Audio) : aucun fichier à embarquer. */
@Injectable({ providedIn: 'root' })
export class SoundService {
  readonly enabled = signal(this.read());
  private ctx?: AudioContext;

  toggle(): void {
    this.enabled.set(!this.enabled());
    try {
      localStorage.setItem(KEY, this.enabled() ? '1' : '0');
    } catch {
      /* stockage indisponible */
    }
  }

  /** Joue le son d'un coup d'après sa notation (prise, échec, mat). */
  move(san: string): void {
    if (!this.enabled() || !san) return;
    if (san.includes('#')) this.tone([520, 660, 880], 0.09, 0.12);
    else if (san.includes('+')) this.tone([700, 940], 0.06, 0.1);
    else if (san.includes('x')) this.knock(0.16, 2);
    else this.knock(0.1, 1);
  }

  /** Réponse à un exercice : petit carillon montant (réussi) ou note grave (raté), avec une vibration sur téléphone. */
  feedback(ok: boolean): void {
    if (!this.enabled()) return;
    if (ok) this.tone([660, 880, 1175], 0.08, 0.1);
    else this.tone([220, 196], 0.1, 0.12);
    try {
      navigator.vibrate?.(ok ? 30 : [60, 60, 60]);
    } catch {
      /* vibration indisponible */
    }
  }

  private audio(): AudioContext | null {
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch {
      return null;
    }
  }

  /** Bruit filtré très court : un « toc » de pièce posée (deux pour une prise). */
  private knock(volume: number, count: number): void {
    const ctx = this.audio();
    if (!ctx) return;
    for (let k = 0; k < count; k++) {
      const t = ctx.currentTime + k * 0.07;
      const len = Math.floor(ctx.sampleRate * 0.05);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = k ? 900 : 1400;
      filter.Q.value = 1.2;
      const gain = ctx.createGain();
      gain.gain.value = volume * 6;
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(t);
    }
  }

  private tone(freqs: number[], step: number, volume: number): void {
    const ctx = this.audio();
    if (!ctx) return;
    freqs.forEach((f, k) => {
      const t = ctx.currentTime + k * step;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(volume, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  private read(): boolean {
    try {
      return localStorage.getItem(KEY) !== '0';
    } catch {
      return true;
    }
  }
}
