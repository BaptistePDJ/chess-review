import { Component, ElementRef, HostListener, OnDestroy, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Chess } from 'chess.js';
import {
  ChessComGame, ExploredMove, ExploreState, GameReview, MOVE_LABELS, MOVE_LABELS_PLURAL, MoveClass, PositionEval, ReviewedMove, TrainingProblem, isFault, Side,
} from '../../core/models';
import { POSITION, SavedPositionsService } from '../../core/saved-positions.service';
import { EngineService } from '../../core/engine.service';
import { SettingsService } from '../../core/settings.service';
import { SoundService } from '../../core/sound.service';
import { SpeechService } from '../../core/speech';
import { StreakService } from '../../core/streak.service';
import { BOARD_THEMES, BoardThemeService } from '../../core/board-theme.service';
import { PHASE_LABELS, Phase, StatsService, phaseOf } from '../../core/stats.service';
import { explainAttempt, explainBest } from '../../core/explain';
import { OpeningBookService } from '../../core/opening-book.service';
import { Calibration, calibration, gameRating, recordCalibration } from '../../core/elo';
import { ReviewService, winPct } from '../../core/review.service';
import { BoardComponent } from '../board/board.component';
import { MoveIconComponent } from '../pixel/pixel-art';
import { OpeningPlanComponent } from '../openings/opening-plan.component';
import { EvalBarComponent } from '../eval-bar/eval-bar.component';
import { EvalGraphComponent } from '../eval-graph/eval-graph.component';

const QUICK_DEPTH = 10;
const ENGINE_LEVEL_KEY = 'chess-review:engine-level';
function readEngineLevel(): number {
  const n = parseInt(globalThis.localStorage?.getItem(ENGINE_LEVEL_KEY) ?? '', 10);
  return n >= 0 && n <= 3 ? n : 0;
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function formatEval(e: PositionEval | null | undefined): string {
  if (!e) return '…';
  if (e.mate === 0) return 'Mat';
  if (e.mate !== null) return `#${Math.abs(e.mate)}`;
  return (e.cp >= 0 ? '+' : '−') + (Math.abs(e.cp) / 100).toFixed(2);
}

@Component({
  selector: 'app-review',
  standalone: true,
  imports: [BoardComponent, EvalBarComponent, EvalGraphComponent, OpeningPlanComponent, MoveIconComponent],
  template: `
    <div class="layout">
      <section class="left">
        @if (opening(); as o) {
          <p class="opening"><strong>{{ o.name }}</strong> <small>{{ o.eco }} · théorie jusqu'au coup {{ o.move }}</small>
            @if (isPlayer()) { <button class="link study" (click)="studyOpening.emit({ family: o.family, color: userColor() })">Réviser cette ouverture</button> }</p>
        }
        <header class="players">
          <span class="who">{{ top().username }} @if (top().rating) { <small>{{ top().rating }}</small> }
            <span class="caps">{{ material()[topSide()].pieces }}@if (material()[topSide()].diff > 0) { <b>+{{ material()[topSide()].diff }}</b> }</span>
          </span>
          @if (clocks(); as c) { <span class="clock" [class.run]="toMove() === topSide()">{{ c[topSide()] }}</span> }
        </header>

        <div class="board-row">
          <app-eval-bar [win]="winNow()" [label]="evalLabel()" [orientation]="orientation()" />
          <app-board
            [fen]="fen()" [orientation]="orientation()" [lastMove]="lastMove()"
            [interactive]="interactive()" [dests]="dests()" [arrow]="arrow()" [threat]="threatArrow()" [badge]="badge()" (moved)="onUserMove($event)" />
        </div>

        <header class="players">
          <span class="who">{{ bottom().username }} @if (bottom().rating) { <small>{{ bottom().rating }}</small> }
            <span class="caps">{{ material()[bottomSide()].pieces }}@if (material()[bottomSide()].diff > 0) { <b>+{{ material()[bottomSide()].diff }}</b> }</span>
          </span>
          @if (clocks(); as c) { <span class="clock" [class.run]="toMove() === bottomSide()">{{ c[bottomSide()] }}</span> }
          @else { <span class="eval" [attr.title]="depthLabel()">{{ evalLabel() }}</span> }
        </header>

        <div class="controls">
          <button (click)="nav(0)" [disabled]="!review()" aria-label="Début">⏮</button>
          <button (click)="navBy(-1)" [disabled]="!review()" aria-label="Précédent">◀</button>
          <button (click)="toggleAutoplay()" [disabled]="!review()" [class.on]="autoplay()"
                  [attr.aria-label]="autoplay() ? 'Pause' : 'Lecture automatique'"><span class="play">{{ autoplay() ? '❚❚' : '▷' }}</span></button>
          <button (click)="navBy(1)" [disabled]="!review()" aria-label="Suivant">▶</button>
          <button (click)="nav(999)" [disabled]="!review()" aria-label="Fin">⏭</button>
        </div>

        @if (isPosition()) {
          @if (review()) {
            <div class="tools two">
              <button class="toggle" [class.on]="showBest()" (click)="showBest.set(!showBest())" [attr.aria-pressed]="showBest()">➚ Meilleur coup</button>
              <button (click)="flipped.set(!flipped())">⇅ Retourner</button>
              <button (click)="editPosition.emit({ fen: fen(), bottom: bottomSide() })">✎ Modifier</button>
              <button class="save" [disabled]="isSaved()" (click)="save()">{{ isSaved() ? '✓ Enregistrée' : '💾 Enregistrer' }}</button>
            </div>
            @if (!explore()) {
              <p class="hint">Joue un coup sur l'échiquier pour explorer
                <button class="toggle small-t" [class.on]="vsEngine()" (click)="vsEngine.set(!vsEngine())" [attr.aria-pressed]="vsEngine()"
                        title="Stockfish répond à chacun de tes coups">🤖 {{ vsEngine() ? 'le moteur répondra' : 'ou joue contre le moteur' }}</button></p>
            }
          }
        } @else if (review()) {
          <div class="tools">
            <button class="toggle" [class.on]="showBest()" (click)="showBest.set(!showBest())" [attr.aria-pressed]="showBest()">
              ➚ Meilleur
            </button>
            <button (click)="flipped.set(!flipped())">⇅ Retourner</button>
            <button (click)="jumpMistake(-1)" [disabled]="!keyPlies().length" title="Votre erreur précédente">◀ Erreur</button>
            <button (click)="jumpMistake(1)" [disabled]="!keyPlies().length" title="Votre erreur suivante">Erreur ▶</button>
          </div>
          @if (!explore()) {
            <p class="hint">Joue un coup sur l'échiquier pour explorer une variante
              <button class="toggle small-t" [class.on]="vsEngine()" (click)="vsEngine.set(!vsEngine())" [attr.aria-pressed]="vsEngine()"
                      title="Stockfish répond à chacun de tes coups">🤖 {{ vsEngine() ? 'le moteur répondra' : 'ou joue contre le moteur' }}</button></p>
          }
        }

        <!-- Sous les boutons : ils ne bougent pas quand on commence une variante. -->
        @if (explore(); as ex) {
          <div class="explore">
            <div class="explore-head">
              <span><strong>Exploration</strong> depuis {{ baseLabel() }}</span>
              <button class="toggle small-t" [class.on]="vsEngine()" (click)="vsEngine.set(!vsEngine())" [attr.aria-pressed]="vsEngine()"
                      title="Stockfish répond à chacun de tes coups">🤖 Le moteur répond</button>
              @if (vsEngine()) {
                <select class="lvl" [value]="engineLevel()" (change)="setEngineLevel(+$any($event.target).value)" aria-label="Niveau du moteur">
                  @for (l of engineLevels; track l.id) { <option [value]="l.id" [selected]="l.id === engineLevel()">{{ l.label }}</option> }
                </select>
              }
              <button class="primary" (click)="resume()">Reprendre</button>
            </div>
            @if (ex.moves.length) {
              <div class="line">
                @for (m of ex.moves; track $index) {
                  <button class="mv" [class.active]="$index + 1 === ex.index" (click)="nav($index + 1)">
                    @if (m.cls) { <app-move-icon [cls]="m.cls" /> } @else { <i class="dot"></i> }{{ m.san }}
                  </button>
                }
              </div>
            }
          </div>
        }

        @if (review()) {
          <div class="coach" aria-live="polite" (touchstart)="swipeStart($event)" (touchend)="swipeEnd($event)">
            @if (retryState(); as rs) {
              <div class="retry" [class]="rs.status">
                @switch (rs.status) {
                  @case ('waiting') { <span>🎯 Trouve mieux que <b>{{ rs.san }}</b> : joue ton coup sur l'échiquier.</span> }
                  @case ('checking') { <span>Vérification de ton coup…</span> }
                  @case ('solved') { <span>✓ Bien trouvé{{ rs.played === rs.bestSan ? '' : ' (le moteur jouait ' + rs.bestSan + ')' }} !</span> }
                  @case ('wrong') { <span>✗ {{ rs.played }} n'est pas assez bon. Réessaie !</span> }
                }
                <span class="retry-actions">
                  @if (rs.status === 'wrong') { <button class="small" (click)="retryAgain()">Réessayer</button> }
                  @if (rs.status !== 'solved') { <button class="small" (click)="revealRetry()">Solution</button> }
                  @if (rs.status === 'solved' && rs.next) { <button class="small" (click)="goUser(rs.next)">Erreur suivante ▶</button> }
                  <button class="small ghost" (click)="retry.set(null)" aria-label="Quitter l'exercice">✕</button>
                </span>
              </div>
            }
            @if (explore()) {
              @if (exploredCurrent(); as m) {
                <div class="coach-head">
                  @if (m.cls; as cls) {
                    <span class="badge"><app-move-icon [cls]="cls" />{{ labels[cls] }}</span>
                    <strong>{{ m.san }}</strong>
                    @if (badClasses.includes(cls) && !retryState()) {
                      <span>— le moteur préférait {{ m.bestSan }}</span>
                    }
                  } @else {
                    <strong>{{ m.san }}</strong>
                    <span class="muted">Analyse en cours…</span>
                  }
                </div>
                @if (!retryState()) {
                  @for (l of exploreLines(); track $index) { <p class="coach-line">{{ l }}</p> }
                }
              } @else {
                <span class="muted">Position d'origine de la variante</span>
              }
            } @else if (retryState()) {
              <span class="muted">Position avant ta faute : à toi de jouer.</span>
            } @else {
              @if (current(); as m) {
                <div class="coach-head">
                  <!-- recréé à chaque coup pour rejouer la petite animation du badge -->
                  @for (k of [ply()]; track k) { <span class="badge"><app-move-icon [cls]="m.cls" />{{ labels[m.cls] }}</span> }
                  <strong>{{ moveNumber(ply()) }} {{ m.san }}</strong>
                  <span class="coach-eval">{{ evalLabel() }}</span>
                </div>
                @if (spent(); as t) { <p class="coach-time">⏱ {{ t }}</p> }
                @if (bookExit(); as bx) {
                  @if (bx.ply === ply() && bx.mainSan) {
                    <p class="coach-line book-exit">📖 Sortie de la théorie : la ligne principale continuait par <b>{{ bx.mainSan }}</b>@if (bx.mainLabel) { ({{ bx.mainLabel }})}.</p>
                  }
                }
                @if (canRetry()) { <button class="small try" (click)="startRetry()">🎯 Retrouve un meilleur coup</button> }
                @for (l of coachLines(); track $index) { <p class="coach-line">{{ l }}</p> }
                @if (bestLine(); as bl) {
                  <div class="coach-pv">
                    <span class="muted">{{ bl.label }}</span>
                    <span class="pv">{{ bl.text }}</span>
                    <button class="small" (click)="playLine(bl.basePly, bl.fen, bl.pv)">▶ Rejouer la suite</button>
                  </div>
                }
              } @else {
                @if (isPosition()) {
                  <div class="coach-head"><strong>{{ positionVerdict() }}</strong><span class="coach-eval">{{ evalLabel() }}</span></div>
                } @else {
                  <span class="muted">Position de départ. Avance avec ▶ ou touche un coup de la liste.</span>
                }
              }
            }
            <div class="deep">
              @if (deep(); as d) {
                @if (d.fen === fen()) {
                  @if (d.lines.length) {
                    <span class="muted">Analyse approfondie (profondeur {{ d.depth }}) :</span>
                    @for (l of d.lines; track $index) {
                      <button class="deep-line" (click)="playLine(d.basePly, d.fen, l.pv, d.ev)">
                        <b>{{ l.eval }}</b> <span class="pv">{{ l.text }}</span>
                      </button>
                    }
                  } @else {
                    <span class="muted">Analyse approfondie en cours…</span>
                  }
                } @else {
                  <button class="small" (click)="deepAnalyze()">🔍 Analyser cette position (3 lignes)</button>
                }
              } @else {
                <button class="small" (click)="deepAnalyze()">🔍 Analyser cette position (3 lignes)</button>
              }
              @if (threat(); as t) {
                @if (t.fen === fen()) {
                  <p class="threat" [class.none]="!t.arrow">{{ t.text }}</p>
                } @else {
                  <button class="small" (click)="showThreat()">⚠ Que menace l'adversaire ?</button>
                }
              } @else {
                <button class="small" (click)="showThreat()">⚠ Que menace l'adversaire ?</button>
              }
            </div>
          </div>
        }

        @if (gameReview(); as r) {
          <app-eval-graph [label]="graphLabel()" [points]="graph()" [current]="ply()" [marks]="graphMarks()" [phases]="phaseBounds()" (select)="goUser($event)" />
          @if (timeUse(); as tu) {
            <div class="time-use">
              <svg viewBox="0 0 100 24" preserveAspectRatio="none" role="img" (click)="pickTime($event)"
                   [attr.aria-label]="'Temps passé sur chaque coup ; ' + tu.summary">
                <line x1="0" x2="100" y1="12" y2="12" class="mid" />
                @for (bar of tu.bars; track bar.ply) {
                  <rect [attr.x]="bar.x" [attr.width]="bar.w" [attr.y]="bar.y" [attr.height]="bar.h" [attr.class]="bar.cls" [class.cur]="bar.ply === ply()" />
                }
              </svg>
              <p class="tu-sum">⏱ {{ tu.summary }}</p>
            </div>
          }
        }
      </section>

      <section class="right">
        @if (progress(); as p) {
          <div class="progress" role="status">
            <p>Analyse en cours : position {{ p.done }} sur {{ p.total }}</p>
            <progress [value]="p.done" [max]="p.total" aria-label="Progression de l'analyse"></progress>
            <button (click)="cancel()">Annuler</button>
          </div>
        }
        @if (error()) { <p class="error">{{ error() }}</p> }
        @if (refining(); as p) {
          <div class="refine" role="status">
            <span>Aperçu rapide affiché · analyse précise (profondeur {{ depth() }}) : {{ p.done }}/{{ p.total }}</span>
            <progress [value]="p.done" [max]="p.total"></progress>
          </div>
        }

        @if (gameReview(); as r) {
          <div class="summary">
            @for (side of sides(); track side.key) {
              <div class="card">
                <span class="name">{{ side.name }}</span>
                <span class="acc">{{ r.accuracy[side.key].toFixed(1) }}<small> %</small></span>
                <span class="acc-l">précision
                  @if (game().accuracies; as ga) { <small class="cc" title="Précision calculée par chess.com">· chess.com {{ (side.key === 'w' ? ga.white : ga.black).toFixed(1) }}</small> }
                </span>
                @if (myAverage(); as avg) {
                  @if (side.key === userColor()) {
                    @let d = r.accuracy[side.key] - avg;
                    <span class="avg-cmp" [class.up]="d >= 0" [class.down]="d < 0">{{ d >= 0 ? '▲' : '▼' }} {{ abs(d).toFixed(1) }} vs ta moyenne ({{ avg.toFixed(1) }})</span>
                    @if (isRecord()) { <span class="record">🏆 Ta meilleure précision</span> }
                  }
                }
                <span class="elo">≈ {{ elo(side.key) }} <small>Elo estimé</small></span>
                <span class="chips">
                  @for (c of chipClasses; track c) {
                    @if (r.counts[side.key][c] > 0 || badClasses.includes(c)) {
                      <span class="chip"><app-move-icon [cls]="c" />{{ r.counts[side.key][c] }} {{ chipLabel(c, r.counts[side.key][c]) }}</span>
                    }
                  }
                </span>
              </div>
            }
          </div>

          <p class="hint">Elo estimé d'après la perte moyenne de centipions, comparée à celle attendue à ton niveau ({{ calibNote() }}). Indicatif : chess.com n'utilise pas la même méthode.</p>

          @if (story().length) {
            <ul class="story" aria-label="Résumé de ta partie">
              @for (line of story(); track $index) {
                <li [class]="line.tone">
                  {{ line.text }}
                  @if (line.ply) { <button class="link" (click)="goUser(line.ply)">Voir</button> }
                </li>
              }
            </ul>
          }

          @if (isPlayer() && opening(); as o) { <app-opening-plan class="op-plan" [family]="o.family" [color]="userColor()" /> }

          @if (keyMoments().length) {
            <div class="moments">
              <span class="moments-t">Tes moments clés
                @if (faultProblems().length) {
                  <button class="small add-train" (click)="addToTraining()" [disabled]="addedToTraining()">
                    {{ addedToTraining() ? '✓ Ajoutées à l’entraînement' : '＋ Ajouter mes fautes à l’entraînement (' + faultProblems().length + ')' }}
                  </button>
                }
              </span>
              @for (k of keyMoments(); track k.ply) {
                <button class="moment" [class.active]="k.ply === ply() && !explore()" (click)="goUser(k.ply)">
                  <app-move-icon [cls]="$any(k.cls)" />{{ k.label }} <small>{{ k.drop }}</small>
                </button>
              }
            </div>
          }

          <ol class="moves" #moveList>
            @for (row of rows(); track row.n) {
              <li>
                <span class="n">{{ row.n }}.</span>
                @for (cell of row.cells; track cell.ply) {
                  <button class="mv" [class.active]="cell.ply === ply()" (click)="goUser(cell.ply)"
                          [attr.aria-current]="cell.ply === ply() ? 'step' : null" [attr.aria-label]="cell.m.san + ', ' + labels[cell.m.cls]">
                    <app-move-icon [cls]="cell.m.cls" />{{ cell.m.san }}
                  </button>
                }
              </li>
            }
          </ol>
        }

        <div class="options">
          <span class="hint">Analyse : profondeur {{ depth() }} <small>(à régler dans Paramètres)</small></span>
          <label>Échiquier
            <select [value]="boardTheme.theme()" (change)="boardTheme.set($any($event.target).value)">
              @for (t of boardThemes; track t.id) { <option [value]="t.id" [selected]="t.id === boardTheme.theme()">{{ t.label }}</option> }
            </select>
          </label>
          <button class="toggle" [class.on]="sound.enabled()" (click)="sound.toggle()" [attr.aria-pressed]="sound.enabled()">
            {{ sound.enabled() ? '🔊 Sons' : '🔇 Sons' }}
          </button>
          @if (speech.available) {
            <button class="toggle" [class.on]="voice()" (click)="toggleVoice()" [attr.aria-pressed]="voice()"
                    title="Lit à voix haute le commentaire de chaque coup">🗣 Commentaire vocal</button>
          }
          <div class="actions">
          @if (!isPosition()) {
          <button (click)="copyPgn()" [disabled]="!review()">{{ copied() ? '✓ PGN copié' : 'Copier le PGN annoté' }}</button>
          @if (speech.available) {
            <button (click)="listen()" [disabled]="!review()">{{ speech.speaking() ? '■ Arrêter la lecture' : '🔈 Écouter le bilan' }}</button>
          }
          <button (click)="share()" [disabled]="!review()">{{ shared() ? '✓ Bilan copié' : '↗ Partager le bilan' }}</button>
          }
          <button (click)="copyFen()">{{ fenCopied() ? '✓ Position copiée' : 'Copier la position' }}</button>
          <a class="ext" [href]="lichessUrl()" target="_blank" rel="noopener">Position sur Lichess ↗</a>
          @if (game().url.startsWith('https://www.chess.com/')) {
            <a class="ext" [href]="game().url" target="_blank" rel="noopener">Partie sur chess.com ↗</a>
          } @else if (game().url.startsWith('https://lichess.org/')) {
            <a class="ext" [href]="game().url" target="_blank" rel="noopener">Partie sur Lichess ↗</a>
          }
          <button (click)="run()" [disabled]="!!progress()">Relancer l'analyse</button>
          </div>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .study { background: none; box-shadow: none; border: none; padding: 0 .3rem; min-height: 0; color: var(--accent-ink); text-decoration: underline; font-size: .8rem; cursor: pointer; }
    .book-exit { color: var(--book); }
    .time-use { margin-top: .4rem; }
    .time-use svg { display: block; width: 100%; height: 44px; background: var(--panel); border-radius: 12px; cursor: pointer; }
    .time-use .mid { stroke: var(--line); stroke-width: 1; vector-effect: non-scaling-stroke; }
    .time-use rect.tw { fill: var(--chalk); opacity: .5; } .time-use rect.tb { fill: var(--muted); opacity: .8; }
    .time-use rect.inaccuracy { fill: var(--inaccuracy); } .time-use rect.miss { fill: var(--miss); } .time-use rect.mistake { fill: var(--mistake); } .time-use rect.blunder { fill: var(--blunder); }
    .time-use rect.cur { fill: var(--accent); opacity: 1; stroke: var(--accent); stroke-width: 2; vector-effect: non-scaling-stroke; }
    .tu-sum { margin: .25rem 0 0; font-size: .78rem; color: var(--muted); }
    .lvl { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: .2rem .3rem; font-size: .8rem; max-width: 9.5rem; }
    .threat { margin: .3rem 0 0; font-size: .85rem; color: var(--loss-ink); animation: fade-up 200ms ease-out; }
    .threat.none { color: var(--muted); }
    .cc { color: var(--muted); font-size: .75rem; }
    .avg-cmp { font-size: .75rem; }
    .record { font-size: .75rem; font-weight: 600; color: var(--accent-ink); animation: pop-in 220ms ease-out; } .avg-cmp.up { color: var(--win-ink); } .avg-cmp.down { color: var(--loss-ink); }
    .add-train { margin-left: .5rem; font-size: .78rem; padding: .2rem .5rem; min-height: 0; }
    .summary .card, .story, .moments { animation: fade-up 260ms ease-out both; }
    .summary .card:nth-child(2) { animation-delay: 60ms; } .story { animation-delay: 120ms; } .moments { animation-delay: 160ms; }
    .coach .badge { animation: pop-in 160ms ease-out; }
    .retry { animation: pop-in 180ms ease-out; }
    .retry { display: flex; flex-wrap: wrap; gap: .4rem .6rem; align-items: center; justify-content: space-between; padding: .5rem .6rem;
             border-radius: 12px; background: rgba(233, 196, 106, .12); border: 1px solid rgba(233, 196, 106, .35); font-size: .9rem; }
    .retry.solved { background: rgba(127, 176, 105, .15); border-color: var(--best); }
    .retry.wrong { background: rgba(209, 69, 59, .12); border-color: var(--blunder); }
    .retry-actions { display: flex; gap: .3rem; }
    .ghost { background: none; box-shadow: none; border-color: transparent; }
    .try { justify-self: start; }
    .story { list-style: none; margin: 0; padding: .6rem .8rem; display: grid; gap: .35rem; background: var(--panel); border-radius: var(--radius); font-size: .9rem; }
    .story li { padding-left: 1rem; position: relative; line-height: 1.35; }
    .story li::before { content: ''; position: absolute; left: 0; top: .45em; width: .45rem; height: .45rem; border-radius: 50%; background: var(--muted); }
    .story li.good::before { background: var(--best); } .story li.bad::before { background: var(--mistake, #e58f2a); }
    .story .link { background: none; box-shadow: none; border: none; padding: 0 .2rem; min-height: 0; color: var(--accent-ink); text-decoration: underline; font: inherit; cursor: pointer; }
    .actions { flex-basis: 100%; display: grid; grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr)); gap: .4rem; }
    .actions > * { font-size: .9rem; text-align: center; }
    .ext { display: inline-flex; align-items: center; justify-content: center; padding: .5rem .9rem; border: 1px solid var(--line); border-radius: 12px; background: var(--panel-2); color: inherit; text-decoration: none; }
    .layout { display: grid; grid-template-columns: minmax(0, 560px) minmax(280px, 1fr); gap: 1.5rem; align-items: start; }
    @media (max-width: 860px) { .layout { grid-template-columns: minmax(0, 1fr); } }
    .left { display: grid; grid-template-columns: minmax(0, 1fr); gap: .6rem; min-width: 0; }
    .opening { margin: 0; font-size: .9rem; }
    .op-plan { display: block; }
    .board-row { display: grid; grid-template-columns: 1.5rem minmax(0, 1fr); gap: .5rem; align-items: stretch; }
    .players { display: flex; justify-content: space-between; align-items: center; gap: .6rem; font-weight: 700; min-height: 2.1rem; }
    .who { display: flex; align-items: baseline; gap: .4rem; flex-wrap: wrap; min-width: 0; }
    .caps { font-weight: 400; color: var(--muted); font-size: 1rem; letter-spacing: -.12em; font-family: "DejaVu Sans", "Segoe UI Symbol", "Noto Sans Symbols 2", serif; }
    .caps b { letter-spacing: 0; font: 600 .8rem var(--sans); margin-left: .35rem; }
    .clock { font-variant-numeric: tabular-nums; background: var(--panel); border-radius: 10px; padding: .2rem .6rem; font-size: .95rem; font-weight: 700; color: var(--muted); }
    .clock.run { background: var(--accent); color: var(--on-accent); }
    small { color: var(--muted); font-weight: 400; }
    .eval { font-variant-numeric: tabular-nums; color: var(--accent-ink); }
    .controls { display: grid; grid-template-columns: repeat(5, 1fr); gap: .45rem; }
    .controls button { min-height: 3rem; border-radius: 16px; font-size: 1.05rem; }
    .controls button:nth-child(3) { background: var(--pop); color: var(--on-pop); box-shadow: 0 3px 0 var(--pop-deep); }
    .controls .play { font-size: 1.05rem; line-height: 1; }
    .controls button.on { background: var(--accent); border-color: var(--accent); color: var(--on-accent); box-shadow: 0 3px 0 var(--accent-deep); }
    .tools { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .4rem; }
    .tools.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .tools button { padding: .45rem .3rem; font-size: .88rem; white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    @media (max-width: 360px) { .tools button { font-size: .76rem; padding-inline: .15rem; } }
    .coach { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .7rem .8rem; display: grid; gap: .35rem; min-height: 3.2rem; }
    .coach-head { display: flex; gap: .55rem; align-items: center; flex-wrap: wrap; }
    .coach-eval { margin-left: auto; color: var(--accent-ink); font-variant-numeric: tabular-nums; font-size: .9rem; }
    .deep { display: grid; gap: .3rem; border-top: 1px solid var(--line); padding-top: .45rem; justify-items: start; }
    /* Une colonne : hauteur réservée, pour que la suite de la page ne bouge pas à chaque coup ; boutons d'analyse calés en bas. */
    @media (max-width: 860px) {
      .coach { display: flex; flex-direction: column; min-height: 19rem; }
      .deep { margin-top: auto; }
      .try { align-self: start; }
    }
    .deep-line { display: flex; gap: .6rem; align-items: baseline; background: transparent; box-shadow: none; border: 0; padding: .2rem 0; text-align: left; min-height: 0; }
    .deep-line b { font-variant-numeric: tabular-nums; min-width: 3.2rem; color: var(--accent-ink); }
    .coach-time { margin: 0; font-size: .8rem; color: var(--muted); }
    .coach-line { margin: 0; font-size: .9rem; line-height: 1.35; }
    .coach-pv { display: flex; gap: .4rem .6rem; align-items: center; flex-wrap: wrap; font-size: .85rem; border-top: 1px solid var(--line); padding-top: .4rem; }
    .pv { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .82rem; }
    .small { padding: .25rem .6rem; font-size: .82rem; min-height: 0; }
    .hint { color: var(--muted); font-size: .85rem; margin: 0; }
    .elo { font-size: 1.05rem; font-variant-numeric: tabular-nums; }
    .small-t { padding: .2rem .6rem; font-size: .8rem; min-height: 0; margin-left: .3rem; }
    .toggle.on { background: var(--best); border-color: var(--best); color: #11161d; font-weight: 600; }
    .right { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; min-width: 0; }
    .explore { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border: 1px solid var(--accent); border-radius: var(--radius); padding: .8rem; display: grid; gap: .6rem; }
    .explore-head { display: flex; justify-content: space-between; align-items: center; gap: .6rem; flex-wrap: wrap; }
    .line { display: flex; flex-wrap: wrap; gap: .2rem; }
    .summary { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .6rem; }
    .card { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .8rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: .3rem; min-width: 0; }
    .name { color: var(--muted); font-size: .85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .acc { font-family: var(--serif); font-weight: 800; font-size: 2rem; line-height: 1.1; color: var(--gold); }
    .acc-l { color: var(--muted); font-size: .8rem; margin-top: -.3rem; }
    .chips { display: grid; gap: .15rem; font-size: .8rem; }
    .dot { background: var(--muted); }
    .chip { display: flex; align-items: center; gap: .4rem; }
    .muted { color: var(--muted); }
    .badge { display: inline-flex; align-items: center; gap: .4rem; padding: .2rem .6rem .2rem .35rem; border-radius: 10px;
             background: var(--panel-2); color: var(--chalk); font-weight: 700; font-size: .85rem; }
    .badge app-move-icon { font-size: 1.15rem; }
    .brilliant { --c: var(--brilliant); } .great { --c: var(--great); } .best { --c: var(--best); } .excellent { --c: var(--excellent); } .good { --c: var(--good); } .book { --c: var(--book); }
    .inaccuracy { --c: var(--inaccuracy); } .miss { --c: var(--miss); } .mistake { --c: var(--mistake); } .blunder { --c: var(--blunder); }
    .moves { position: relative; list-style: none; margin: 0; padding: 0; max-height: 340px; overflow: auto; display: grid; gap: .1rem; }
    .moves .mv { min-height: 2.1rem; }
    .moves li { display: grid; grid-template-columns: 2.4rem 1fr 1fr; align-items: center; }
    .n { color: var(--muted); font-size: .85rem; }
    .mv { background: transparent; box-shadow: none; border: 0; text-align: left; padding: .3rem .5rem; display: flex; align-items: center; gap: .45rem; }
    .mv.active { background: var(--panel-2); outline: 2px solid var(--pop); border-radius: 10px; }
    .dot { width: .55rem; height: .55rem; border-radius: 50%; display: inline-block; }
    .refine { display: grid; gap: .3rem; font-size: .82rem; color: var(--muted); }
    .refine progress { height: 4px; }
    .moments { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; }
    .moments-t { font-size: .8rem; color: var(--muted); width: 100%; }
    .moment { display: inline-flex; align-items: center; gap: .4rem; padding: .3rem .6rem; font-size: .85rem; border-radius: 999px; min-height: 0; }
    .moment small { color: var(--muted); font-variant-numeric: tabular-nums; }
    .moment.active { outline: 2px solid var(--pop); }
    .progress { background: var(--panel); box-shadow: 0 4px 0 var(--depth); border-radius: var(--radius); padding: .8rem; display: grid; gap: .5rem; }
    progress { width: 100%; accent-color: var(--accent); }
    .options { display: flex; gap: .8rem; align-items: center; justify-content: space-between; flex-wrap: wrap; }
    .options label { max-width: 100%; min-width: 0; } .options select { max-width: 100%; min-width: 0; }
    select { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: .35rem .5rem; margin-left: .4rem; }
    .error { color: var(--blunder); }
  `],
})
export class ReviewComponent implements OnDestroy {
  game = input.required<ChessComGame>();
  username = input.required<string>();
  /** « Étudier cette ouverture » : ouvre l'onglet Ouvertures sur la famille reconnue. */
  studyOpening = output<{ family: string; color: 'w' | 'b' }>();

  /** « Modifier » une position scannée : retour à l'écran de correction. */
  editPosition = output<{ fen: string; bottom: Side }>();

  private saved = inject(SavedPositionsService);
  /** Position seule (scannée ou enregistrée), sans partie autour. */
  isPosition = computed(() => this.game().time_class === POSITION);
  gameReview = computed(() => (this.isPosition() ? null : this.review()));
  isSaved = computed(() => this.saved.has(this.fen()));

  /** Enregistre la position affichée : celle du scan, ou celle atteinte en explorant. */
  save(): void {
    const date = Date.now();
    const name = `Position du ${new Date(date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
    if (!this.saved.save({ fen: this.fen(), name, date, bottom: this.bottomSide() })) {
      this.error.set("Impossible d'enregistrer la position (stockage plein ?).");
    }
  }

  /** Qui est mieux et qui joue, en une phrase. */
  positionVerdict = computed(() => {
    const e = this.review()?.evals[0];
    if (!e) return '';
    const who = this.toMove() === 'w' ? 'Trait aux Blancs' : 'Trait aux Noirs';
    const side = e.cp > 0 ? 'Blancs' : 'Noirs';
    if (e.mate) return `${who} : les ${side} matent en ${Math.abs(e.mate)}.`;
    const a = Math.abs(e.cp);
    if (a < 50) return `${who} : position équilibrée.`;
    return `${who} : ${a < 150 ? 'léger avantage aux' : a < 400 ? 'net avantage aux' : 'position gagnante pour les'} ${side}.`;
  });

  private reviews = inject(ReviewService);
  private settings = inject(SettingsService);
  readonly engine = inject(EngineService);
  private book = inject(OpeningBookService);
  private el = inject<ElementRef<HTMLElement>>(ElementRef);
  private ctrl?: AbortController;
  private exploreCtrl?: AbortController;

  readonly labels = MOVE_LABELS;
  readonly badClasses: MoveClass[] = ['inaccuracy', 'miss', 'mistake', 'blunder'];
  readonly chipClasses: MoveClass[] = ['brilliant', 'great', 'inaccuracy', 'miss', 'mistake', 'blunder'];

  chipLabel(c: MoveClass, n: number): string {
    return n > 1 ? MOVE_LABELS_PLURAL[c] : MOVE_LABELS[c].toLowerCase();
  }

  readonly sound = inject(SoundService);
  private streakService = inject(StreakService);
  readonly boardTheme = inject(BoardThemeService);
  readonly boardThemes = BOARD_THEMES;
  private stats = inject(StatsService);
  /** Profondeur de l'analyse en cours, reprise du réglage de l'onglet Paramètres à chaque lancement. */
  depth = signal(this.settings.depth());
  autoplay = signal(false);
  /** Stockfish répond automatiquement aux coups joués en exploration. */
  vsEngine = signal(false);
  /** Analyse complète en cours derrière l'aperçu rapide. */
  refining = signal<{ done: number; total: number } | null>(null);
  private autoTimer?: ReturnType<typeof setInterval>;

  toggleAutoplay(): void {
    if (this.autoplay()) return this.stopAutoplay();
    const ex = this.explore();
    const atEnd = ex ? ex.index >= ex.moves.length : this.ply() >= (this.review()?.moves.length ?? 0);
    if (atEnd) this.nav(0);
    this.autoplay.set(true);
    this.autoTimer = setInterval(() => {
      const e = this.explore();
      const end = e ? e.index >= e.moves.length : this.ply() >= (this.review()?.moves.length ?? 0);
      if (end) this.stopAutoplay();
      else this.step(1);
    }, 1100);
  }

  private stopAutoplay(): void {
    clearInterval(this.autoTimer);
    this.autoplay.set(false);
  }
  calib = signal<Calibration>({ factor: 1, games: 0 });
  ply = signal(0);
  review = signal<GameReview | null>(null);
  progress = signal<{ done: number; total: number } | null>(null);
  error = signal('');
  /** Non nul quand l'utilisateur explore une variante hors de la partie. */
  explore = signal<ExploreState | null>(null);
  /** Affiche la flèche du meilleur coup du moteur pour la position courante. */
  showBest = signal(false);

  /** Camp de l'utilisateur dans cette partie. */
  userColor = computed<'w' | 'b'>(() => (this.game().white.username.toLowerCase() === this.username() ? 'w' : 'b'));
  flipped = signal(false);
  orientation = computed<'white' | 'black'>(() => {
    const mine = this.userColor() === 'w' ? 'white' : 'black';
    return this.flipped() ? (mine === 'white' ? 'black' : 'white') : mine;
  });
  top = computed(() => (this.orientation() === 'white' ? this.game().black : this.game().white));
  bottom = computed(() => (this.orientation() === 'white' ? this.game().white : this.game().black));

  fen = computed(() => {
    const ex = this.explore();
    if (ex) return ex.index === 0 ? ex.baseFen : ex.moves[ex.index - 1].fenAfter;
    return this.review()?.fens[this.ply()] ?? START_FEN;
  });
  current = computed<ReviewedMove | null>(() => (this.ply() > 0 ? (this.review()?.moves[this.ply() - 1] ?? null) : null));
  exploredCurrent = computed<ExploredMove | null>(() => {
    const ex = this.explore();
    return ex && ex.index > 0 ? ex.moves[ex.index - 1] : null;
  });
  /** Pourquoi un coup joué en exploration est une faute (réponse adverse, matériel perdu…). */
  exploreLines = computed<string[]>(() => {
    const ex = this.explore();
    const m = this.exploredCurrent();
    if (!ex || !m || !m.cls || !this.badClasses.includes(m.cls)) return [];
    const before = ex.evals[ex.index - 1];
    const after = ex.evals[ex.index];
    if (!before || !after) return [];
    try {
      return explainAttempt({ fen: m.fenBefore, color: m.color, attemptUci: m.uci, evalBefore: before, evalAfter: after });
    } catch {
      return [];
    }
  });
  lastMove = computed<[string, string] | null>(() => {
    const m = this.explore() ? this.exploredCurrent() : this.current();
    return m ? [m.from, m.to] : null;
  });
  graphMarks = computed(() => {
    const me = this.isPlayer() ? this.userColor() : null;
    return (this.review()?.moves ?? [])
      .map((m, i) => ({ ply: i + 1, cls: m.cls as string, mine: m.color === me }))
      .filter((m) => ['blunder', 'mistake', 'miss', 'brilliant', 'great'].includes(m.cls) || (m.mine && m.cls === 'inaccuracy'));
  });
  graphLabel = computed(() => `Courbe d'évaluation, coup ${this.ply()} sur ${this.review()?.moves.length ?? 0}, ${this.evalLabel()}`);
  graph = computed(() => this.review()?.evals.map((e) => winPct(e.cp)) ?? []);
  evalLabel = computed(() => {
    const ex = this.explore();
    return formatEval(ex ? ex.evals[ex.index] : this.review()?.evals[this.ply()]);
  });
  baseLabel = computed(() => {
    const ex = this.explore();
    const m = ex && ex.basePly > 0 ? this.review()?.moves[ex.basePly - 1] : null;
    if (!ex || !m) return this.isPosition() ? "la position d'origine" : 'la position de départ';
    return `${Math.ceil(ex.basePly / 2)}${ex.basePly % 2 ? '.' : '...'} ${m.san}`;
  });

  // ---------- lecture à voix haute ----------
  readonly speech = inject(SpeechService);
  voice = signal(readFlag('chess-review:voice'));

  toggleVoice(): void {
    const on = !this.voice();
    this.voice.set(on);
    try { localStorage.setItem('chess-review:voice', on ? '1' : '0'); } catch { /* ignoré */ }
    if (on) this.speakMove();
    else void this.speech.stop();
  }

  /** « Écouter le bilan » : précision, fautes et résumé de la partie ; un second toucher arrête la lecture. */
  listen(): void {
    if (this.speech.speaking()) {
      void this.speech.stop();
      return;
    }
    const lines = this.summaryLines().filter((l) => !l.startsWith('http')).map((l) => l.replace(/\(\d+ \/ \d+\)/, ''));
    void this.speech.speak(lines.join('. ').replace(/\.\./g, '.'));
  }

  /** Commentaire vocal du coup affiché : numéro, coup, verdict et explication. */
  private speakMove(): void {
    const m = this.current();
    if (!m) return;
    const n = Math.ceil(this.ply() / 2);
    const lines = this.coachLines();
    void this.speech.speak(`${n}. ${m.san}. ${this.labels[m.cls]}. ${lines.join(' ')}`);
  }

  moveNumber(ply: number): string {
    return `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'}`;
  }

  /** Commentaire du coup affiché : pourquoi c'est une faute, ou pourquoi c'était le seul coup. */
  coachLines = computed<string[]>(() => {
    const m = this.current();
    const r = this.review();
    if (!m || !r) return [];
    const i = this.ply() - 1;
    const before = r.evals[i];
    const after = r.evals[i + 1];
    try {
      // Les explications détaillées parlent au joueur (« vous ») : réservées à ses propres coups.
      const mine = m.color === this.userColor();
      if (this.badClasses.includes(m.cls)) {
        const lines = explainAttempt({ fen: m.fenBefore, color: m.color, attemptUci: m.uci, evalBefore: before, evalAfter: after });
        const best = m.bestUci ? explainBest({ fen: m.fenBefore, color: m.color, bestUci: m.bestUci, evalBefore: before }) : [];
        const out = mine ? [...lines, ...best] : [lines[0], best[0]];
        if (mine && m.cls === 'miss') {
          const given = i > 0 && isFault(r.moves[i - 1].cls);
          out.unshift(given
            ? `L'adversaire venait de se tromper avec ${r.moves[i - 1].san} : l'occasion est passée, mais votre position reste jouable.`
            : "L'occasion est passée, mais votre position reste jouable.");
        }
        return out.filter((l) => !!l && !l.startsWith("C'est le coup qui conserve"));
      }
      if (m.cls === 'book') {
        const o = this.book.identify(r.fens.slice(0, this.ply() + 1));
        return [o ? `Coup de la théorie : ${o.entry.name} (${o.entry.eco}).` : 'Coup de la théorie.'];
      }
      if (!mine) return [];
      if (m.cls === 'great' || m.cls === 'brilliant') {
        const lines = explainBest({ fen: m.fenBefore, color: m.color, bestUci: m.uci, evalBefore: before }).slice(1);
        if (m.cls === 'brilliant') lines.unshift('Un sacrifice de matériel qui tient : bien vu !');
        return lines;
      }
      if (m.cls === 'good' && m.bestSan) return [`Correct. Le moteur jouait ${m.bestSan}.`];
    } catch {
      /* position illisible : pas de commentaire */
    }
    return [];
  });

  /** Variante principale du moteur depuis la position avant le coup affiché (meilleure suite). */
  bestLine = computed(() => {
    const m = this.current();
    const r = this.review();
    if (!m || !r) return null;
    const i = this.ply() - 1;
    const pv = r.evals[i]?.pv ?? [];
    if (pv.length < 2 || pv[0] === m.uci) {
      // Coup joué = coup du moteur : on montre plutôt la suite après le coup.
      const next = r.evals[i + 1]?.pv ?? [];
      if (next.length < 2) return null;
      return { label: 'Suite attendue :', basePly: this.ply(), fen: m.fenAfter, pv: next, text: this.pvText(m.fenAfter, next, this.ply()) };
    }
    return { label: 'Meilleure suite :', basePly: i, fen: m.fenBefore, pv, text: this.pvText(m.fenBefore, pv, i) };
  });

  private pvText(fen: string, pv: string[], ply: number): string {
    const g = new Chess(fen);
    const out: string[] = [];
    // Les demi-coups impairs sont ceux des Blancs : décalage quand la position de départ est aux Noirs.
    if (this.review()?.fens[0].split(' ')[1] === 'b') ply++;
    for (const [k, u] of pv.slice(0, 6).entries()) {
      try {
        const mv = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        const p = ply + k + 1;
        out.push(p % 2 ? `${Math.ceil(p / 2)}. ${mv.san}` : k === 0 ? `${p / 2}... ${mv.san}` : mv.san);
      } catch {
        break;
      }
    }
    return out.join(' ');
  }

  /** Analyse MultiPV 3 plus profonde de la position affichée (à la demande). */
  deep = signal<{
    fen: string; basePly: number; depth: number; ev?: PositionEval; lines: { eval: string; text: string; pv: string[] }[];
  } | null>(null);
  private deepCtrl?: AbortController;

  async deepAnalyze(): Promise<void> {
    const fen = this.fen();
    const ex = this.explore();
    // Ligne rejouée depuis la position affichée : en exploration, depuis la position de la variante.
    const basePly = ex ? -1 : this.ply();
    const depth = Math.min(22, this.depth() + 4);
    this.deepCtrl?.abort();
    const ctrl = (this.deepCtrl = new AbortController());
    this.deep.set({ fen, basePly, depth, lines: [] });
    try {
      const ev = await this.engine.evaluate(fen, depth, ctrl.signal, { multiPv: 3, priority: true });
      if (ctrl.signal.aborted || this.deep()?.fen !== fen) return;
      const ply = ex ? ex.basePly + ex.index : this.ply();
      const lines = (ev.lines ?? [{ cp: ev.cp, mate: ev.mate, pv: ev.pv ?? [] }]).map((l) => ({
        eval: formatEval({ cp: l.cp, mate: l.mate, bestMove: '' }),
        text: this.pvText(fen, l.pv, ply),
        pv: l.pv,
      }));
      this.deep.set({ fen, basePly: ex ? ex.basePly : basePly, depth, ev, lines });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.error.set((e as Error).message || "L'analyse a échoué.");
    }
  }

  // ---------- menace : le coup que jouerait l'adversaire s'il rejouait (« coup nul ») ----------
  threat = signal<{ fen: string; text: string; arrow: [string, string] | null } | null>(null);
  private threatCtrl?: AbortController;
  threatArrow = computed(() => {
    const t = this.threat();
    return t && t.fen === this.fen() ? t.arrow : null;
  });

  async showThreat(): Promise<void> {
    const fen = this.fen();
    this.threatCtrl?.abort();
    const ctrl = (this.threatCtrl = new AbortController());
    const parts = fen.split(' ');
    const them = parts[1] === 'w' ? 'b' : 'w';
    const name = them === 'w' ? 'les Blancs' : 'les Noirs';
    if (new Chess(fen).inCheck()) {
      this.threat.set({ fen, arrow: null, text: 'Le roi est en échec : il faut d\'abord parer l\'échec.' });
      return;
    }
    // Même position, mais c'est à l'adversaire de jouer (prise en passant impossible).
    const nullFen = [parts[0], them, parts[2], '-', '0', parts[5] ?? '1'].join(' ');
    this.threat.set({ fen, arrow: null, text: 'Recherche de la menace…' });
    try {
      const depth = 14;
      const [now, ifThey] = await Promise.all([
        this.reviews.evaluate(fen, depth, ctrl.signal, { multiPv: 1, priority: true }),
        this.reviews.evaluate(nullFen, depth, ctrl.signal, { multiPv: 1, priority: true }),
      ]);
      if (ctrl.signal.aborted) return;
      const sign = them === 'w' ? 1 : -1;
      const gain = winPct(sign * ifThey.cp) - winPct(sign * now.cp);
      const best = ifThey.bestMove;
      if (!best || best.length < 4) {
        this.threat.set({ fen, arrow: null, text: 'Aucune menace.' });
        return;
      }
      const san = this.reviews.sanOf(nullFen, best);
      const mate = ifThey.mate != null && Math.sign(ifThey.mate) === sign;
      const text = mate
        ? `⚠ Menace de mat : si ${name} pouvaient rejouer, ${Math.abs(ifThey.mate!) === 1 ? `${san} serait mat` : `${san} mènerait au mat en ${Math.abs(ifThey.mate!)} coups`}.`
        : gain >= 12
          ? `⚠ Menace : ${san} (flèche rouge). Si ${name} pouvaient rejouer, leurs chances de gain gagneraient ${Math.round(gain)} points.`
          : `Pas de menace sérieuse. S'ils pouvaient rejouer, ${name} joueraient ${san}.`;
      this.threat.set({ fen, arrow: mate || gain >= 12 ? [best.slice(0, 2), best.slice(2, 4)] : null, text });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.threat.set({ fen, arrow: null, text: 'Impossible de calculer la menace.' });
    }
  }

  /** Rejoue une variante du moteur en mode exploration (chaque coup est ensuite évalué). */
  async playLine(basePly: number, fen: string, pv: string[], baseEval?: PositionEval): Promise<void> {
    const r = this.review();
    if (!r || this.progress()) return;
    this.stopExplore();
    const g = new Chess(fen);
    const moves: ExploredMove[] = [];
    for (const u of pv.slice(0, 8)) {
      try {
        const before = g.fen();
        const mv = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
        moves.push({ san: mv.san, uci: u, from: mv.from, to: mv.to, color: mv.color, fenBefore: before, fenAfter: mv.after, cls: null, bestSan: '' });
      } catch {
        break;
      }
    }
    if (!moves.length) return;
    this.explore.set({ basePly, baseFen: fen, moves, evals: [baseEval ?? r.evals[basePly], ...moves.map(() => null)], index: 1 });
    for (let k = 0; k < moves.length; k++) {
      if (this.explore()?.moves[k] !== moves[k]) return;
      await this.evaluateExplored(moves[k], k + 1);
    }
  }

  /** Le joueur fait-il partie de la partie (sinon pas de résumé personnalisé) ? */
  /** Débuts du milieu de jeu et de la finale (mêmes règles que les statistiques par phase). */
  phaseBounds = computed(() => {
    const r = this.review();
    if (!r) return [];
    const out: { ply: number; label: string }[] = [];
    const mid = r.fens.findIndex((f, i) => phaseOf(f, i) === 'middlegame');
    const end = r.fens.findIndex((f, i) => phaseOf(f, i) === 'endgame');
    if (mid > 0) out.push({ ply: mid, label: 'Milieu' });
    if (end > 0) out.push({ ply: end, label: 'Finale' });
    return out;
  });

  private otherStats = computed(() => {
    if (!this.isPlayer() || !this.review()) return [];
    const id = this.game().url;
    return this.stats.forUser(this.username()).filter((s) => s.id !== id);
  });
  /** Précision moyenne du joueur sur ses autres parties analysées (au moins 3). */
  myAverage = computed(() => {
    const others = this.otherStats();
    return others.length < 3 ? null : others.reduce((a, s) => a + s.accuracy, 0) / others.length;
  });
  /** Meilleure précision jamais obtenue (sur au moins 5 autres parties analysées). */
  isRecord = computed(() => {
    const others = this.otherStats();
    const r = this.review();
    if (!r || others.length < 5 || this.refining()) return false;
    return r.accuracy[this.userColor()] > Math.max(...others.map((s) => s.accuracy));
  });
  abs = Math.abs;

  isPlayer = computed(() => {
    const u = this.username();
    const g = this.game();
    return !!u && (g.white.username.toLowerCase() === u || g.black.username.toLowerCase() === u);
  });

  /** Résumé de la partie en quelques phrases : phases, tournant, coup manqué. */
  story = computed(() => {
    const r = this.review();
    if (!r || !this.isPlayer() || r.moves.length < 10) return [];
    const me = this.userColor();
    const g = this.graph();
    const mine = (ply: number) => (me === 'w' ? g[ply] : 100 - g[ply]);
    const lines: { text: string; tone: 'good' | 'bad' | 'neutral'; ply?: number }[] = [];
    const acc = (loss: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669));

    // Phases : précision moyenne de mes coups dans chaque phase (au moins 3 coups).
    const ph: Record<Phase, number[]> = { opening: [], middlegame: [], endgame: [] };
    r.moves.forEach((m, i) => { if (m.color === me) ph[phaseOf(m.fenBefore, i)].push(acc(m.loss)); });
    const phases = (Object.keys(ph) as Phase[])
      .filter((k) => ph[k].length >= 3)
      .map((k) => ({ k, a: ph[k].reduce((x, y) => x + y, 0) / ph[k].length }));
    if (phases.length >= 2) {
      const best = phases.reduce((a, b) => (b.a > a.a ? b : a));
      const worst = phases.reduce((a, b) => (b.a < a.a ? b : a));
      if (best.a - worst.a >= 8) {
        lines.push({ text: `${PHASE_LABELS[best.k]} réussie (${best.a.toFixed(0)} %), ${PHASE_LABELS[worst.k].toLowerCase()} plus difficile (${worst.a.toFixed(0)} %).`, tone: 'neutral' });
      } else {
        lines.push({ text: `Niveau régulier sur toute la partie (de ${worst.a.toFixed(0)} à ${best.a.toFixed(0)} % selon la phase).`, tone: 'neutral' });
      }
    }

    // Tournant : ma faute qui a le plus fait chuter mes chances.
    let turn = -1;
    r.moves.forEach((m, i) => {
      if (m.color === me && isFault(m.cls) && (turn < 0 || m.loss > r.moves[turn].loss)) turn = i;
    });
    if (turn >= 0) {
      const ply = turn + 1;
      const m = r.moves[turn];
      lines.push({
        text: `Tournant : ${this.moveNumber(ply)} ${m.san} a fait passer tes chances de ${mine(turn).toFixed(0)} % à ${mine(ply).toFixed(0)} %` +
          (m.bestSan ? ` (${m.bestSan} était meilleur).` : '.'),
        tone: 'bad', ply,
      });
    }

    // Coup manqué : l'adversaire se trompe, je ne punis pas (déjà raconté si c'est le tournant).
    const missed = r.moves.findIndex((m, i) =>
      m.color === me && i > 0 && i !== turn && m.cls === 'miss');
    if (missed >= 0) {
      const m = r.moves[missed];
      lines.push({
        text: `Coup manqué : après ${r.moves[missed - 1].san}, ${m.bestSan || 'un autre coup'} te donnait ${mine(missed).toFixed(0)} % de chances ; ${m.san} les a ramenées à ${mine(missed + 1).toFixed(0)} %.`,
        tone: 'bad', ply: missed + 1,
      });
    }

    const bx = this.bookExit();
    if (bx?.byMe && bx.mainSan && bx.ply <= 30) {
      lines.unshift({ text: `Sortie de la théorie au coup ${this.moveNumber(bx.ply)} ${bx.played} (la ligne principale : ${bx.mainSan}).`, tone: 'neutral', ply: bx.ply });
    }

    const c = r.counts[me];
    if (!c.miss && !c.mistake && !c.blunder) {
      lines.push({ text: c.inaccuracy ? 'Aucune erreur grave, seulement quelques imprécisions : solide !' : 'Aucune erreur : partie très propre !', tone: 'good' });
    } else if ((c.brilliant ?? 0) + (c.great ?? 0) > 0) {
      const n = (c.brilliant ?? 0) + (c.great ?? 0);
      lines.push({ text: `Et ${n} coup${n > 1 ? 's' : ''} remarquable${n > 1 ? 's' : ''} (!! ou !) à ton actif.`, tone: 'good' });
    }
    return lines;
  });

  /** Premier coup hors du livre d'ouvertures (en suivant l'arbre de la famille reconnue) et la suite principale de la théorie. */
  bookExit = computed(() => {
    const r = this.review();
    if (!r || !this.book.ready()) return null;
    const o = this.book.identify(r.fens);
    if (!o) return null;
    let node = this.book.nodeAt(o.entry.family, []);
    let k = 0;
    while (node && k < r.moves.length) {
      const next = node.children.find((c) => c.uci === r.moves[k].uci);
      if (!next) break;
      node = next;
      k++;
    }
    if (!node?.children.length || k >= r.moves.length || k < 2) return null;
    const main = node.children[0];
    return {
      ply: k + 1,
      played: r.moves[k].san,
      mainSan: this.reviews.sanOf(r.fens[k], main.uci),
      mainLabel: main.label,
      byMe: this.isPlayer() && r.moves[k].color === this.userColor(),
    };
  });

  /** Mes erreurs et gaffes de cette partie, sous forme d'exercices « retrouve le bon coup ». */
  faultProblems = computed<TrainingProblem[]>(() => {
    const r = this.review();
    if (!r || !this.isPlayer() || this.refining()) return [];
    const g = this.game();
    const me = this.userColor();
    const opponent = me === 'w' ? g.black.username : g.white.username;
    return r.moves.flatMap((m, i) => {
      if (m.color !== me || !isFault(m.cls) || !m.bestUci) return [];
      const prev = r.moves[i - 1];
      return [{
        id: `${g.url}#${i + 1}`, gameUrl: g.url, gameEndTime: g.end_time, opponent, ply: i + 1, color: me,
        fen: m.fenBefore, lastMove: prev ? [prev.from, prev.to] as [string, string] : null,
        playedSan: m.san, playedUci: m.uci, cls: m.cls, bestUci: m.bestUci, bestSan: m.bestSan,
        evalBefore: r.evals[i], evalAfterPlayed: r.evals[i + 1],
      }];
    });
  });
  addedToTraining = signal(false);

  addToTraining(): void {
    const key = `chess-review:training:missed:${this.username()}`;
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? '[]') as TrainingProblem[];
      const ids = new Set(list.map((p) => p.id));
      const merged = [...list, ...this.faultProblems().filter((p) => !ids.has(p.id))].slice(-60);
      localStorage.setItem(key, JSON.stringify(merged));
      window.dispatchEvent(new Event('chess-review-missed'));
      this.addedToTraining.set(true);
    } catch {
      this.error.set("Impossible d'enregistrer les exercices (stockage plein ?).");
    }
  }

  /** Les fautes les plus coûteuses du joueur (jusqu'à 5), dans l'ordre de la partie. */
  keyMoments = computed(() => {
    const moves = this.review()?.moves ?? [];
    const me = this.userColor();
    return moves
      .map((m, i) => ({ m, ply: i + 1 }))
      .filter(({ m }) => m.color === me && (isFault(m.cls) || m.cls === 'inaccuracy'))
      .sort((a, b) => b.m.loss - a.m.loss)
      .slice(0, 5)
      .sort((a, b) => a.ply - b.ply)
      .map(({ m, ply }) => ({
        ply, cls: m.cls,
        label: `${this.moveNumber(ply)} ${m.san}${m.cls === 'blunder' ? '??' : isFault(m.cls) ? '?' : '?!'}`,
        drop: `−${Math.round(m.loss * 100)} %`,
      }));
  });

  copied = signal(false);

  /** PGN de la partie annoté : symboles (!!, !, ?!, ?, ??), évaluations et meilleur coup en commentaire. */
  async copyPgn(): Promise<void> {
    const r = this.review();
    if (!r) return;
    const g = this.game();
    const nag: Partial<Record<MoveClass, string>> = { brilliant: ' $3', great: ' $1', inaccuracy: ' $6', miss: ' $2', mistake: ' $2', blunder: ' $4' };
    const tags = [
      ['Event', 'Bilan de partie'], ['White', g.white.username], ['Black', g.black.username],
      ['Result', /\[Result "([^"]+)"\]/.exec(g.pgn)?.[1] ?? '*'],
    ];
    const fen = r.fens[0];
    if (!fen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) tags.push(['SetUp', '1'], ['FEN', fen]);
    const parts: string[] = [];
    r.moves.forEach((m, i) => {
      const num = m.color === 'w' ? `${Math.ceil((i + 1) / 2)}. ` : i === 0 ? `${Math.ceil((i + 1) / 2)}... ` : '';
      const e = r.evals[i + 1];
      const ev = e.mate !== null && e.mate !== 0 ? `#${e.mate}` : (e.cp / 100).toFixed(2);
      let comment = `[%eval ${ev}]`;
      if (this.badClasses.includes(m.cls) && m.bestSan) comment += ` ${MOVE_LABELS[m.cls]}. Meilleur : ${m.bestSan}.`;
      parts.push(`${num}${m.san}${nag[m.cls] ?? ''} { ${comment} }`);
    });
    const result = tags[3][1];
    const text = `${tags.map(([k, v]) => `[${k} "${v}"]`).join('\n')}\n\n${parts.join(' ')} ${result}\n`;
    await this.copyText(text);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  shared = signal(false);

  /** Résumé texte du bilan (précision, fautes, tournant, lien) : partage natif sur téléphone, sinon presse-papiers. */
  /** Lignes du résumé du bilan (partage et lecture à voix haute). */
  private summaryLines(): string[] {
    const r = this.review();
    if (!r) return [];
    const g = this.game();
    const side = this.isPlayer() ? this.userColor() : 'w';
    const name = side === 'w' ? g.white.username : g.black.username;
    const opp = side === 'w' ? g.black.username : g.white.username;
    const c = r.counts[side];
    const faults = [c.blunder ? `${c.blunder} gaffe${c.blunder > 1 ? 's' : ''}` : '', c.mistake ? `${c.mistake} erreur${c.mistake > 1 ? 's' : ''}` : '',
      c.miss ? `${c.miss} coup${c.miss > 1 ? 's' : ''} manqué${c.miss > 1 ? 's' : ''}` : '',
      c.inaccuracy ? `${c.inaccuracy} imprécision${c.inaccuracy > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ') || 'aucune faute';
    const lines = [
      `♞ Bilan de ${name} contre ${opp}${g.white.rating || g.black.rating ? ` (${g.white.rating} / ${g.black.rating})` : ''}`,
      `Précision ${r.accuracy[side].toFixed(1)} % (≈ ${this.elo(side)} Elo estimé) · ${faults}`,
      ...this.story().map((l) => '• ' + l.text),
      g.url.startsWith('https://') ? g.url : '',
    ].filter(Boolean);
    return lines;
  }

  async share(): Promise<void> {
    const lines = this.summaryLines();
    if (!lines.length) return;
    const text = lines.join('\n');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Bilan de partie', text });
        return;
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return; // partage annulé par l'utilisateur
    }
    await this.copyText(text);
    this.shared.set(true);
    setTimeout(() => this.shared.set(false), 2000);
  }

  fenCopied = signal(false);

  async copyFen(): Promise<void> {
    await this.copyText(this.fen());
    this.fenCopied.set(true);
    setTimeout(() => this.fenCopied.set(false), 2000);
  }

  /** Lien vers l'analyse Lichess de la position affichée (pour la creuser avec d'autres outils). */
  lichessUrl = computed(() => `https://lichess.org/analysis/standard/${this.fen().replace(/ /g, '_')}`);

  private async copyText(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Repli : zone de texte temporaire (anciens WebView).
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  topSide = computed<'w' | 'b'>(() => (this.orientation() === 'white' ? 'b' : 'w'));
  bottomSide = computed<'w' | 'b'>(() => (this.orientation() === 'white' ? 'w' : 'b'));
  toMove = computed(() => this.fen().split(' ')[1] as 'w' | 'b');

  /** Pièces prises par chaque camp (symboles) et avance matérielle, pour la position affichée. */
  material = computed(() => {
    const board = this.fen().split(' ')[0];
    const count = (c: string) => board.split(c).length - 1;
    const start: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
    const glyph: Record<string, string> = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛' };
    const whiteGlyph: Record<string, string> = { p: '♙', n: '♘', b: '♗', r: '♖', q: '♕' };
    let score = 0; // avance des Blancs
    const taken = { w: '', b: '' }; // pièces adverses capturées par chaque camp
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const whiteMissing = Math.max(0, start[t] - count(t.toUpperCase()));
      const blackMissing = Math.max(0, start[t] - count(t));
      taken.b += whiteGlyph[t].repeat(whiteMissing);
      taken.w += glyph[t].repeat(blackMissing);
      score += (count(t.toUpperCase()) - count(t)) * value[t];
    }
    return { w: { pieces: taken.w, diff: score }, b: { pieces: taken.b, diff: -score } };
  });

  /** Temps restant après chaque demi-coup, lu dans les commentaires [%clk] du PGN (chess.com). */
  private clockList = computed<number[] | null>(() => {
    if (this.game().time_class === 'daily') return null;
    const pgn = this.game().pgn;
    const all = [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3]);
    const n = this.review()?.moves.length;
    return n && all.length === n ? all : null;
  });

  private fmtClock(t: number): string {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = t % 60;
    const ss = t < 20 ? sec.toFixed(1).padStart(4, '0') : String(Math.floor(sec)).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  /** Pendules des deux camps à la position affichée (hors exploration). */
  clocks = computed(() => {
    const list = this.clockList();
    if (!list || this.explore()) return null;
    const ply = this.ply();
    const base = parseInt(this.game().time_control?.split('+')[0] ?? '', 10);
    const last = (color: 'w' | 'b') => {
      // Dernier coup joué par ce camp jusqu'à la position affichée.
      for (let i = ply - 1; i >= 0; i--) if ((i % 2 === 0) === (color === this.firstColor())) return list[i];
      return Number.isFinite(base) ? base : null;
    };
    const w = last('w');
    const b = last('b');
    return w == null || b == null ? null : { w: this.fmtClock(w), b: this.fmtClock(b) };
  });

  private firstColor = computed<'w' | 'b'>(() => this.review()?.moves[0]?.color ?? 'w');

  /** Temps passé sur le coup affiché (avec l'incrément de la cadence). */
  spent = computed(() => {
    const list = this.clockList();
    const i = this.ply() - 1;
    if (!list || i < 0) return '';
    const [base, inc] = (this.game().time_control ?? '').split('+').map((x) => parseInt(x, 10));
    const before = i >= 2 ? list[i - 2] : Number.isFinite(base) ? base : NaN;
    const t = before - list[i] + (inc || 0);
    if (!Number.isFinite(t) || t < 0) return '';
    const left = this.fmtClock(list[i]);
    return `Joué en ${t < 10 ? t.toFixed(1) : Math.round(t)} s (reste ${left})`;
  });

  /**
   * Temps passé sur chaque coup (barres : Blancs au-dessus, Noirs en dessous ; fautes en couleur) et résumé pour
   * le joueur : temps moyen, plus longue réflexion, et fautes jouées vite.
   */
  timeUse = computed(() => {
    const list = this.clockList();
    const r = this.review();
    if (!list || !r || list.length < 10) return null;
    const [base, inc] = (this.game().time_control ?? '').split('+').map((x) => parseInt(x, 10));
    const spent = list.map((left, i) => {
      const before = i >= 2 ? list[i - 2] : base;
      const t = before - left + (inc || 0);
      return Number.isFinite(t) && t >= 0 ? t : 0;
    });
    const max = Math.max(1, ...spent);
    const n = spent.length;
    const bars = spent.map((t, i) => {
      const m = r.moves[i];
      const h = Math.max(0.4, (t / max) * 11.5);
      return {
        ply: i + 1, x: (i / n) * 100 + 0.08, w: Math.max(0.2, 100 / n - 0.16), h,
        y: m.color === 'w' ? 12 - h : 12,
        cls: this.badClasses.includes(m.cls) ? m.cls : m.color === 'w' ? 'tw' : 'tb',
      };
    });
    const me = this.isPlayer() ? this.userColor() : null;
    const mine = r.moves.map((m, i) => ({ m, i, t: spent[i] })).filter((x) => !me || x.m.color === me);
    const avg = mine.reduce((a, x) => a + x.t, 0) / Math.max(1, mine.length);
    const longest = mine.reduce((a, x) => (x.t > a.t ? x : a), mine[0]);
    const fmt = (t: number) => (t < 10 ? `${t.toFixed(1)} s` : t < 120 ? `${Math.round(t)} s` : `${Math.floor(t / 60)} min ${String(Math.round(t % 60)).padStart(2, '0')}`);
    const quickFaults = mine.filter((x) => isFault(x.m.cls) && x.t < Math.max(3, avg / 2)).length;
    const who = me ? 'Ton temps' : 'Temps';
    const parts = [`${who} moyen : ${fmt(avg)} par coup`];
    if (longest) parts.push(`plus longue réflexion : ${fmt(longest.t)} sur ${this.moveNumber(longest.i + 1)} ${longest.m.san}`);
    if (me && quickFaults) parts.push(`${quickFaults} faute${quickFaults > 1 ? 's' : ''} jouée${quickFaults > 1 ? 's' : ''} vite`);
    return { bars, summary: parts.join(' · ') };
  });

  pickTime(e: MouseEvent): void {
    const svg = e.currentTarget as SVGSVGElement;
    const box = svg.getBoundingClientRect();
    const n = this.timeUse()?.bars.length ?? 0;
    if (!box.width || !n) return;
    this.goUser(Math.min(n, Math.max(1, Math.floor(((e.clientX - box.left) / box.width) * n) + 1)));
  }

  /** Pastille d'évaluation du dernier coup affiché (partie ou variante). */
  badge = computed<{ square: string; cls: MoveClass } | null>(() => {
    const m = this.explore() ? this.exploredCurrent() : this.current();
    return m && m.cls ? { square: m.to, cls: m.cls } : null;
  });

  /** Coups de l'utilisateur classés imprécision, erreur ou gaffe (numéros de demi-coups). */
  /** Exercice « retrouve le bon coup » sur une de tes fautes : position d'avant la faute, à toi de jouer. */
  retry = signal<{ ply: number; san: string; bestSan: string; bestUci: string } | null>(null);
  canRetry = computed(() => {
    const m = this.current();
    return !!m && this.isPlayer() && m.color === this.userColor() && this.badClasses.includes(m.cls) && !!m.bestUci;
  });
  retryState = computed(() => {
    const r = this.retry();
    if (!r) return null;
    const ex = this.explore();
    const next = this.keyPlies().find((p) => p > r.ply) ?? 0;
    const base = { san: r.san, bestSan: r.bestSan, next, played: '' };
    if (!ex) return this.ply() === r.ply - 1 ? { ...base, status: 'waiting' as const } : null;
    if (ex.basePly !== r.ply - 1) return null;
    const first = ex.moves[0];
    if (!first) return { ...base, status: 'waiting' as const };
    const played = first.san;
    if (first.uci === r.bestUci || first.cls === 'best' || first.cls === 'great' || first.cls === 'brilliant' || first.cls === 'excellent') {
      return { ...base, played, status: 'solved' as const };
    }
    if (!first.cls) return { ...base, played, status: 'checking' as const };
    return { ...base, played, status: first.cls === 'good' ? ('solved' as const) : ('wrong' as const) };
  });

  startRetry(): void {
    const m = this.current();
    if (!m) return;
    const ply = this.ply();
    this.showBest.set(false);
    this.goUser(ply - 1);
    this.retry.set({ ply, san: m.san, bestSan: m.bestSan, bestUci: m.bestUci });
  }

  retryAgain(): void {
    const r = this.retry();
    if (!r) return;
    this.goUser(r.ply - 1);
  }

  revealRetry(): void {
    this.retryAgain();
    this.showBest.set(true);
    this.retry.set(null);
  }

  keyPlies = computed(() => {
    const moves = this.review()?.moves ?? [];
    const me = this.userColor();
    return moves.flatMap((m, i) => (m.color === me && this.badClasses.includes(m.cls) ? [i + 1] : []));
  });

  /** Ouverture reconnue dans la partie (dernière position nommée du livre). */
  opening = computed(() => {
    const r = this.review();
    if (!r || !this.book.ready()) return null;
    const o = this.book.identify(r.fens);
    return o ? { name: o.entry.name, eco: o.entry.eco, move: Math.ceil(o.ply / 2), family: o.entry.family } : null;
  });

  calibNote = computed(() => {
    const n = this.calib().games;
    return n >= 3 ? `calibré sur ${n} parties analysées` : 'pas encore calibré : analyse quelques parties pour le fiabiliser';
  });

  /** Profondeur atteinte par le moteur sur la position affichée (info-bulle de l'évaluation). */
  depthLabel = computed(() => {
    const ex = this.explore();
    const e = ex ? ex.evals[ex.index] : this.review()?.evals[this.ply()];
    return e?.depth ? `Profondeur du moteur : ${e.depth}` : '';
  });

  /** Elo estimé affiché pour un camp. */
  elo(side: 'w' | 'b'): number {
    const r = this.review();
    if (!r) return 0;
    const rating = side === 'w' ? this.game().white.rating : this.game().black.rating;
    return gameRating(r.acpl[side], rating, r.moves.length / 2, this.calib());
  }

  jumpMistake(dir: 1 | -1): void {
    const ex = this.explore();
    const from = ex ? ex.basePly : this.ply();
    const plies = this.keyPlies();
    const target = dir > 0 ? plies.find((p) => p > from) : [...plies].reverse().find((p) => p < from);
    if (target !== undefined) this.goUser(target);
  }

  /** Probabilité de gain des Blancs pour la barre d'évaluation (dernière évaluation connue en exploration). */
  winNow = computed(() => {
    const ex = this.explore();
    let e: PositionEval | null | undefined;
    if (ex) {
      for (let i = ex.index; i >= 0 && !e; i--) e = ex.evals[i];
    } else {
      e = this.review()?.evals[this.ply()];
    }
    if (!e) return 50;
    if (e.mate !== null) return e.cp > 0 ? 100 : 0;
    return winPct(e.cp);
  });

  arrow = computed<[string, string] | null>(() => {
    if (!this.showBest()) return null;
    const ex = this.explore();
    const best = (ex ? ex.evals[ex.index] : this.review()?.evals[this.ply()])?.bestMove;
    return best && best.length >= 4 ? [best.slice(0, 2), best.slice(2, 4)] : null;
  });

  /** Le plateau est jouable une fois l'analyse terminée (le moteur est alors libre). */
  interactive = computed(() => !!this.review() && !this.progress());
  dests = computed(() => {
    const dests = new Map<string, string[]>();
    for (const m of new Chess(this.fen()).moves({ verbose: true })) {
      dests.set(m.from, [...(dests.get(m.from) ?? []), m.to]);
    }
    return dests;
  });

  sides = computed(() => [
    { key: 'w' as const, name: this.game().white.username },
    { key: 'b' as const, name: this.game().black.username },
  ]);
  rows = computed(() => {
    const moves = this.review()?.moves ?? [];
    const out: { n: number; cells: { ply: number; m: ReviewedMove }[] }[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      const cells = [{ ply: i + 1, m: moves[i] }];
      if (moves[i + 1]) cells.push({ ply: i + 2, m: moves[i + 1] });
      out.push({ n: i / 2 + 1, cells });
    }
    return out;
  });

  private moveList = viewChild<ElementRef<HTMLElement>>('moveList');

  constructor() {
    void this.book.load();
    // Commentaire vocal : lu quand on s'arrête sur un coup (pas à chaque coup pendant un défilement rapide).
    let voiceTimer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      this.ply();
      this.review();
      if (!this.voice()) return;
      clearTimeout(voiceTimer);
      voiceTimer = setTimeout(() => untracked(() => this.speakMove()), 350);
    });
    // Garde le coup affiché visible dans la liste (sans faire défiler toute la page).
    effect(() => {
      this.ply();
      const list = this.moveList()?.nativeElement;
      if (!list) return;
      requestAnimationFrame(() => {
        const active = list.querySelector<HTMLElement>('.mv.active');
        if (!active) return;
        const top = active.offsetTop; // .moves est positionné : offsetTop est relatif à la liste
        if (top < list.scrollTop || top + active.offsetHeight > list.scrollTop + list.clientHeight) {
          list.scrollTo({ top: top - list.clientHeight / 2, behavior: 'smooth' });
        }
      });
    });
    // Exercice « retrouve le bon coup » : carillon / vibration au verdict.
    let lastVerdict = '';
    effect(() => {
      const rs = this.retryState();
      const st = rs?.status;
      const key = rs ? `${this.retry()?.ply}:${st}:${rs.played}` : '';
      if (key === lastVerdict) return;
      lastVerdict = key;
      if (st === 'solved') untracked(() => {
        this.sound.feedback(true);
        this.streakService.solved(`retry:${this.game().url}:${this.retry()?.ply}`);
      });
      else if (st === 'wrong') untracked(() => this.sound.feedback(false));
    });
    // Relance l'analyse quand la partie change.
    effect(() => {
      this.game();
      untracked(() => void this.run());
    });
  }

  async run(): Promise<void> {
    this.depth.set(this.settings.depth());
    this.stopAutoplay();
    this.ctrl?.abort();
    this.stopExplore();
    const ctrl = (this.ctrl = new AbortController());
    this.retry.set(null);
    this.addedToTraining.set(false);
    this.deepCtrl?.abort();
    this.deep.set(null);
    const g = this.game();
    const depth = this.depth();
    this.review.set(null);
    this.refining.set(null);
    this.error.set('');
    this.ply.set(0);
    this.progress.set({ done: 0, total: 1 });
    try {
      this.calib.set(calibration(depth));
      const bookReady = this.book.load();
      await this.reviews.cacheReady();
      if (ctrl.signal.aborted) return;
      // Aperçu immédiat : passe rapide (profondeur 10, ≈ 10× plus rapide) affichée pendant que l'analyse complète tourne.
      if (depth > QUICK_DEPTH && !this.reviews.hasCached(g.url, depth)) {
        const quick = await this.reviews.analyze(g.pgn, QUICK_DEPTH, (done, total) => this.progress.set({ done, total }), ctrl.signal);
        if (ctrl.signal.aborted) return;
        await bookReady;
        this.review.set(this.markBook(quick));
        this.progress.set(null);
        this.refining.set({ done: 0, total: quick.fens.length });
      }
      const r = await this.reviews.analyze(
        g.pgn,
        depth,
        (done, total) => (this.refining() ? this.refining.set({ done, total }) : this.progress.set({ done, total })),
        ctrl.signal,
        g.url,
      );
      if (!ctrl.signal.aborted) {
        // Calibrage : le rapport ACPL observé / attendu des deux joueurs alimente l'estimation d'Elo.
        if (r.moves.length >= 20) {
          recordCalibration(depth, g.url, [
            { rating: g.white.rating, acpl: r.acpl.w },
            { rating: g.black.rating, acpl: r.acpl.b },
          ]);
        }
        this.calib.set(calibration(depth));
        await bookReady;
        const marked = this.markBook(r);
        this.review.set(marked);
        const id = this.book.ready() ? this.book.identify(r.fens) : null;
        if (this.isPosition()) this.openPosition();
        else this.stats.record(g, marked, this.username(), depth, id?.entry.family, id?.ply);
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.error.set((e as Error).message || "L'analyse a échoué.");
    } finally {
      if (this.ctrl === ctrl) {
        this.progress.set(null);
        this.refining.set(null);
      }
    }
  }

  /** Position seule : meilleur coup et trois meilleures lignes affichés d'office, sauf si l'utilisateur explore déjà. */
  private openPosition(): void {
    this.showBest.set(true);
    if (!this.explore()) void this.deepAnalyze();
  }

  /** Coups joués dans la théorie (jusqu'à la dernière position nommée du livre) : classés « Théorique ». */
  private markBook(r: GameReview): GameReview {
    const o = this.book.ready() ? this.book.identify(r.fens) : null;
    if (!o) return r;
    const counts = { w: { ...r.counts.w }, b: { ...r.counts.b } };
    const moves = r.moves.map((m, i) => {
      if (i >= o.ply || !['best', 'excellent', 'good', 'great'].includes(m.cls)) return m;
      counts[m.color][m.cls]--;
      counts[m.color].book++;
      return { ...m, cls: 'book' as MoveClass };
    });
    return { ...r, moves, counts };
  }

  cancel(): void {
    this.ctrl?.abort();
  }

  private touch: { x: number; y: number; t: number } | null = null;
  swipeStart(e: TouchEvent): void {
    const t = e.touches[0];
    this.touch = t ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  }
  /** Glisser horizontalement sur le commentaire : coup précédent / suivant. */
  swipeEnd(e: TouchEvent): void {
    const start = this.touch;
    this.touch = null;
    const t = e.changedTouches[0];
    if (!start || !t || Date.now() - start.t > 600) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
    this.navBy(dx < 0 ? 1 : -1);
  }

  goUser(target: number): void {
    this.stopAutoplay();
    this.go(target);
  }

  /** Va à un coup de la partie (quitte l'exploration s'il y en a une). */
  go(target: number): void {
    this.stopExplore();
    const max = this.review()?.moves.length ?? 0;
    this.ply.set(Math.max(0, Math.min(max, target)));
  }

  /** Navigation contextuelle : dans la variante en mode exploration, sinon dans la partie. */
  nav(target: number): void {
    const ex = this.explore();
    if (ex) this.explore.set({ ...ex, index: Math.max(0, Math.min(ex.moves.length, target)) });
    else this.go(target);
  }

  navBy(delta: number): void {
    this.stopAutoplay();
    this.step(delta);
  }

  private step(delta: number): void {
    const ex = this.explore();
    this.nav((ex ? ex.index : this.ply()) + delta);
    if (delta === 1) {
      const m = this.explore() ? this.exploredCurrent() : this.current();
      if (m) this.sound.move(m.san);
    }
  }

  /** Revient à la position de la partie d'où l'exploration est partie. */
  resume(): void {
    const ex = this.explore();
    if (!ex) return;
    this.stopExplore();
    this.ply.set(ex.basePly);
  }

  private stopExplore(): void {
    this.exploreCtrl?.abort();
    this.exploreCtrl = undefined;
    this.explore.set(null);
  }

  /** Coup joué par l'utilisateur sur l'échiquier. */
  onUserMove({ from, to, promotion }: { from: string; to: string; promotion?: string }): void {
    const review = this.review();
    if (!review || this.progress()) return;
    this.stopAutoplay();

    const fenBefore = this.fen();
    let mv;
    try {
      mv = new Chess(fenBefore).move({ from, to, promotion: promotion ?? 'q' });
    } catch {
      return;
    }
    const uci = mv.from + mv.to + (mv.promotion ?? '');

    const ex: ExploreState = this.explore() ?? {
      basePly: this.ply(), baseFen: fenBefore, moves: [], evals: [review.evals[this.ply()]], index: 0,
    };

    // Même coup que le suivant de la variante : on avance simplement.
    if (ex.moves[ex.index]?.uci === uci) {
      this.explore.set({ ...ex, index: ex.index + 1 });
      return;
    }

    const move: ExploredMove = {
      san: mv.san, uci, from: mv.from, to: mv.to, color: mv.color,
      fenBefore, fenAfter: mv.after, cls: null, bestSan: '',
    };
    const moves = [...ex.moves.slice(0, ex.index), move];
    const evals = [...ex.evals.slice(0, ex.index + 1), null];
    this.explore.set({ ...ex, moves, evals, index: moves.length });
    this.sound.move(move.san);
    void this.evaluateExplored(move, moves.length).then(() => this.engineReply(move));
  }

  // Niveau du moteur qui répond : en dessous du maximum, il choisit parmi ses 4 meilleurs coups ceux qui ne perdent
  // pas plus qu'une certaine marge (tirage au hasard) : il commet alors des imprécisions, voire des erreurs.
  readonly engineLevels = [
    { id: 0, label: 'Maximum', margin: 0 },
    { id: 1, label: 'Fort (≈ 2000)', margin: 40 },
    { id: 2, label: 'Club (≈ 1500)', margin: 120 },
    { id: 3, label: 'Débutant (≈ 1000)', margin: 300 },
  ];
  engineLevel = signal(readEngineLevel());
  setEngineLevel(id: number): void {
    this.engineLevel.set(id);
    try { localStorage.setItem(ENGINE_LEVEL_KEY, String(id)); } catch { /* ignoré */ }
  }

  /** Coup du moteur selon le niveau choisi (meilleur coup au niveau maximum). */
  private async pickReply(fen: string, best: string, signal: AbortSignal): Promise<string> {
    const margin = this.engineLevels.find((l) => l.id === this.engineLevel())?.margin ?? 0;
    if (!margin) return best;
    const ev = await this.reviews.evaluate(fen, 10, signal, { multiPv: 4, priority: true });
    const lines = (ev.lines ?? []).filter((l) => l.pv[0]);
    if (lines.length < 2) return best;
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
    const score = (l: { cp: number; mate: number | null }) => sign * (l.mate != null ? Math.sign(l.mate) * 10000 : l.cp);
    const top = score(lines[0]);
    // Jamais un mat raté quand il y en a un (le moteur reste crédible) ; sinon, coups à moins de « margin » du meilleur.
    const ok = lines[0].mate != null && score(lines[0]) > 0 ? [lines[0]] : lines.filter((l) => top - score(l) <= margin);
    return ok[Math.floor(Math.random() * ok.length)].pv[0];
  }

  /** Mode « le moteur répond » : après le coup de l'utilisateur, Stockfish joue (meilleur coup, ou selon le niveau). */
  private async engineReply(after: ExploredMove): Promise<void> {
    if (!this.vsEngine()) return;
    // (les coups sont recopiés à chaque évaluation : on compare la position, pas l'objet)
    const isLast = (e: ExploreState | null) => !!e && e.index === e.moves.length && e.moves[e.index - 1]?.fenAfter === after.fenAfter;
    const ex = this.explore();
    if (!ex || !isLast(ex)) return;
    const ev = ex.evals[ex.index];
    if (!ev?.bestMove) return;
    const ctrl = (this.exploreCtrl ??= new AbortController());
    let uci = ev.bestMove;
    try {
      [uci] = await Promise.all([this.pickReply(after.fenAfter, ev.bestMove, ctrl.signal), new Promise((res) => setTimeout(res, 250))]);
    } catch {
      return;
    }
    const cur = this.explore();
    if (!cur || !isLast(cur)) return; // l'utilisateur a bougé entre-temps
    let mv;
    try {
      mv = new Chess(after.fenAfter).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return;
    }
    const reply: ExploredMove = {
      san: mv.san, uci, from: mv.from, to: mv.to, color: mv.color,
      fenBefore: after.fenAfter, fenAfter: mv.after, cls: uci === ev.bestMove ? 'best' : null, bestSan: this.reviews.sanOf(after.fenAfter, ev.bestMove),
    };
    this.explore.set({ ...cur, moves: [...cur.moves, reply], evals: [...cur.evals, null], index: cur.moves.length + 1 });
    this.sound.move(reply.san);
    void this.evaluateExplored(reply, cur.moves.length + 1);
  }

  private async evaluateExplored(move: ExploredMove, idx: number): Promise<void> {
    const ctrl = (this.exploreCtrl ??= new AbortController());
    try {
      const ev = await this.reviews.evaluate(move.fenAfter, this.depth(), ctrl.signal, { multiPv: 2, priority: true });
      const ex = this.explore();
      if (!ex || ex.moves[idx - 1] !== move) return; // variante modifiée entre-temps

      const before = ex.evals[idx - 1];
      const evals = [...ex.evals];
      evals[idx] = ev;
      const moves = [...ex.moves];
      if (before) {
        const previous = idx >= 2 ? ex.evals[idx - 2] : this.review()?.evals[ex.basePly - 1];
        const { cls } = this.reviews.judge(before, ev, move.color, move.uci, move.fenBefore, previous);
        moves[idx - 1] = { ...move, cls, bestSan: this.reviews.sanOf(move.fenBefore, before.bestMove) };
      }
      this.explore.set({ ...ex, moves, evals });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') this.error.set((e as Error).message || "L'analyse a échoué.");
    }
  }

  /** Appli en arrière-plan : la lecture automatique s'arrête (batterie). */
  @HostListener('document:visibilitychange')
  onVisibility(): void {
    if (document.hidden) this.stopAutoplay();
  }

  @HostListener('window:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (this.el.nativeElement.offsetParent === null) return; // onglet masqué
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return; // raccourcis du navigateur
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) e.preventDefault(); // pas de défilement de la page
    if (e.key === 'ArrowLeft') this.navBy(-1);
    else if (e.key === 'ArrowRight') this.navBy(1);
    else if (e.key === 'Home') { this.stopAutoplay(); this.nav(0); }
    else if (e.key === 'End') { this.stopAutoplay(); this.nav(999); }
    else if (e.key === 'Escape') this.resume();
    else if (e.key === 'f') this.flipped.set(!this.flipped());
    else if (e.key === 'b' && this.review()) this.showBest.set(!this.showBest());
    else if (e.key === 't' && this.review()) void this.showThreat();
    else if (e.key === ' ' && tag !== 'BUTTON') {
      e.preventDefault();
      this.toggleAutoplay();
    }
  }

  ngOnDestroy(): void {
    void this.speech.stop();
    this.stopAutoplay();
    this.ctrl?.abort();
    this.exploreCtrl?.abort();
    this.deepCtrl?.abort();
    this.threatCtrl?.abort();
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
