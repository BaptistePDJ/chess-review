import { Component, computed, input, output } from '@angular/core';
import { ChessComGame } from '../../core/models';

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

@Component({
  selector: 'app-game-list',
  standalone: true,
  template: `
    @for (g of rows(); track g.game.url) {
      <button class="row" (click)="pick.emit(g.game)">
        <span class="result" [class]="g.outcome" [attr.title]="g.label">{{ g.symbol }}</span>
        <span class="who">
          <strong>{{ g.opponent }}</strong>
          <small>{{ g.opponentRating }} · vous {{ g.myRating }}</small>
        </span>
        <span class="meta">{{ g.game.time_class }} · {{ g.date }}</span>
      </button>
    }
  `,
  styles: [`
    :host { display: grid; gap: .4rem; }
    .row { display: grid; grid-template-columns: 2rem 1fr auto; gap: .8rem; align-items: center; text-align: left;
           padding: .7rem .9rem; background: var(--panel); }
    .result { font-weight: 700; font-size: 1.1rem; text-align: center; }
    .win { color: var(--best); } .loss { color: var(--blunder); } .draw { color: var(--muted); }
    .who { display: grid; } small, .meta { color: var(--muted); font-size: .82rem; }
  `],
})
export class GameListComponent {
  games = input.required<ChessComGame[]>();
  username = input.required<string>();
  pick = output<ChessComGame>();

  rows = computed(() =>
    this.games().map((game) => {
      const me = game.white.username.toLowerCase() === this.username() ? game.white : game.black;
      const opp = me === game.white ? game.black : game.white;
      const outcome = me.result === 'win' ? 'win' : DRAWS.includes(me.result) ? 'draw' : 'loss';
      return {
        game, outcome,
        symbol: outcome === 'win' ? '✓' : outcome === 'draw' ? '½' : '✗',
        label: me.result,
        opponent: opp.username, opponentRating: opp.rating, myRating: me.rating,
        date: new Date(game.end_time * 1000).toLocaleDateString('fr-FR'),
      };
    }),
  );
}
