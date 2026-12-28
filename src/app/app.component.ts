import { HttpErrorResponse } from '@angular/common/http';
import { Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { NotifyService } from './core/notify.service';
import { ChessComService, GameSource } from './core/chesscom.service';
import { PrefetchService } from './core/prefetch.service';
import { Scheduled, dueCount } from './core/srs';
import { EngineService } from './core/engine.service';
import { ShareTargetService, SharedImage } from './core/share-target.service';
import { StreakService } from './core/streak.service';
import { LogoComponent } from './features/pixel/pixel-art';
import { BoardThemeService, UiThemeService } from './core/board-theme.service';
import { PRACTICE, PracticeSave, PracticeStart, loadPractice } from './core/practice';
import { POSITION, positionGame } from './core/saved-positions.service';
import { OTB, OtbGame, OtbGamesService, otbToGame } from './core/otb-games.service';
import { ChessComGame, outcomeFor } from './core/models';
import { GameListComponent } from './features/game-list/game-list.component';
import { OpeningsComponent } from './features/openings/openings.component';
import { OtbEntryComponent } from './features/otb/otb-entry.component';
import { OtbGamesComponent } from './features/otb/otb-games.component';
import { PracticeComponent } from './features/practice/practice.component';
import { ProgressComponent } from './features/progress/progress.component';
import { PgnImportComponent } from './features/pgn-import/pgn-import.component';
import { ReviewComponent } from './features/review/review.component';
import { PositionsComponent } from './features/scan/positions.component';
import { ScanComponent, ScannedPosition } from './features/scan/scan.component';
import { ScoutComponent } from './features/scout/scout.component';
import { SettingsComponent } from './features/settings/settings.component';
import { WhatsNewComponent } from './features/whats-new/whats-new.component';
import { TrainingComponent } from './features/training/training.component';

type Tab = 'games' | 'training' | 'openings' | 'progress' | 'settings';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [LogoComponent, GameListComponent, OpeningsComponent, OtbEntryComponent, OtbGamesComponent, PgnImportComponent, PositionsComponent, PracticeComponent, ProgressComponent, ReviewComponent, ScanComponent, ScoutComponent, SettingsComponent, TrainingComponent, WhatsNewComponent],
  template: `
    @if (pull() > 0) {
      <div class="ptr" [style.height.px]="pull()" aria-hidden="true">
        <span [class.ready]="pull() >= pullThreshold" [style.transform]="'rotate(' + pull() * 4 + 'deg)'">↻</span>
        {{ pull() >= pullThreshold ? 'Relâche pour actualiser' : 'Tire pour actualiser' }}
      </div>
    }
    <main [class.reviewing]="!!selected() || scanning() || scouting() || !!entry() || !!practice()">
      <header class="top">
        <div class="brand">
          <h1><app-logo class="logo" />Bilan de partie</h1>
          @if (streak.streak(); as s) {
            <span class="streak" [attr.aria-label]="'Série de ' + s + ' jour' + (s > 1 ? 's' : '')" title="Jours d’affilée avec au moins un exercice réussi">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 2 1 3 2 3 4"/></svg>{{ s }}
            </span>
          }
          <button class="ui-toggle" (click)="ui.cycle()" [title]="uiLabel()" [attr.aria-label]="uiLabel()">{{ uiIcon() }}</button>
        </div>
        <div class="find">
        <div class="src" role="group" aria-label="Site de tes parties">
          <button [class.on]="chesscom.source() === 'chesscom'" [attr.aria-pressed]="chesscom.source() === 'chesscom'" (click)="setSource('chesscom')">chess.com</button>
          <button [class.on]="chesscom.source() === 'lichess'" [attr.aria-pressed]="chesscom.source() === 'lichess'" (click)="setSource('lichess')">Lichess</button>
        </div>
        <div class="search">
          <input #u [placeholder]="'Pseudo ' + site()" [value]="username()" (keydown.enter)="search(u.value)" [attr.aria-label]="'Pseudo ' + site()"
                 autocapitalize="none" autocomplete="off" spellcheck="false" enterkeyhint="search" />
          <button (click)="search(u.value)" [disabled]="loading()">Charger les parties</button>
        </div>
        </div>
      </header>

      @if (error()) {
        <p class="error">{{ error() }} @if (username() || lastTried()) { <button class="link" (click)="retry()">Réessayer</button> }</p>
      }
      @if (offline() && !selected()) {
        <p class="offline">Hors ligne : affichage des parties enregistrées. <button class="link" (click)="refresh()">Réessayer</button></p>
      }

      @if (practice(); as p) {
        @defer {
          <app-practice [start]="p.start" [resume]="p.save" [player]="username()" (closed)="back()" (reviewed)="reviewPractice($event)" />
        } @loading (minimum 0ms) {
          <div class="skeleton" aria-hidden="true"><span style="height: 18rem"></span></div>
        }
      }

      <!-- Masqués pendant une partie contre Stockfish, sans être détruits : on y revient dans le même état. -->
      <nav class="tabs" aria-label="Sections" [hidden]="!!practice()">
        <button [class.on]="tab() === 'games'" [attr.aria-current]="tab() === 'games' ? 'page' : null" (click)="goTab('games')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg><span class="lbl">Parties</span></button>
        <button [class.on]="tab() === 'training'" [attr.aria-current]="tab() === 'training' ? 'page' : null" (click)="goTab('training')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg><span class="lbl"><span class="long">Entraînement</span><span class="short">Exercices</span></span>@if (missedCount()) {<span class="badge-n" [attr.aria-label]="missedCount() + ' exercices à revoir'">{{ missedCount() }}</span>}</button>
        <button [class.on]="tab() === 'openings'" [attr.aria-current]="tab() === 'openings' ? 'page' : null" (click)="goTab('openings')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/></svg><span class="lbl">Ouvertures</span></button>
        <button [class.on]="tab() === 'progress'" [attr.aria-current]="tab() === 'progress' ? 'page' : null" (click)="goTab('progress')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19l5-6 4 3 7-9"/></svg><span class="lbl">Progrès</span></button>
        <button [class.on]="tab() === 'settings'" [attr.aria-current]="tab() === 'settings' ? 'page' : null" (click)="goTab('settings')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/></svg><span class="lbl">Réglages</span></button>
      </nav>

      <div [hidden]="tab() !== 'games' || !!practice()" class="pane">
        <div [hidden]="!!selected() || scanning() || scouting() || !!entry()" class="pane">
          @if (username()) { <app-whats-new /> }
          @if (games().length) {
            <section class="goal" aria-labelledby="goal-title">
              <div class="goal-head"><h2 id="goal-title">Objectif du jour</h2><span>{{ goalDone() }} / {{ dailyGoal }}</span></div>
              <div class="goal-bar" role="progressbar" aria-label="Exercices réussis aujourd'hui" aria-valuemin="0"
                   [attr.aria-valuemax]="dailyGoal" [attr.aria-valuenow]="goalDone()"><i [style.width.%]="goalDone() / dailyGoal * 100"></i></div>
              <p>{{ goalText() }}</p>
              <div class="resume">
                @if (missedCount(); as n) {
                  <button class="cta" (click)="goTab('training')">{{ n }} exercice{{ n > 1 ? 's' : '' }} à revoir</button>
                } @else if (goalDone() < dailyGoal) {
                  <button class="cta" (click)="goTab('training')">S'entraîner</button>
                }
                @if (resumeGame(); as rg) {
                  <button class="soft" (click)="openGame(rg)">Reprendre le bilan contre <b>{{ opponentOf(rg) }}</b></button>
                }
              </div>
            </section>
          }
          @if (savedPractice(); as s) {
            <button class="resume-practice" (click)="openPractice(s.start, s)"><b>🤖 Reprendre contre Stockfish</b><small>{{ s.start.origin }}</small></button>
          }
          <app-positions (scan)="openScan()" (open)="openPosition($event)" />
          <app-otb-games (create)="openEntry()" (edit)="openEntry($event)" (review)="openOtb($event)" />
          <button class="scout" (click)="openScout()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M8 12.5c.6-1.4 1.5-2 2.5-2s1.9.6 2.5 2"/><circle cx="10.5" cy="8" r="1.2"/></svg>
            <span><b>Préparer un adversaire</b><small>Ses ouvertures et ses points faibles</small></span>
          </button>
          <app-pgn-import [username]="username()" (pick)="openImported($event)" />
          @if (games().length) {
            @if (loading()) { <p class="sync" role="status">Actualisation des parties…</p> }
            <app-game-list [games]="games()" [username]="username()" [version]="listVersion()" [prefetching]="prefetch.running()"
                           [canLoadMore]="monthsLoaded() < archiveTotal()" [loadingMore]="loadingMore()"
                           (pick)="openGame($event)" (more)="loadMore()" />
          } @else if (loading()) {
            <div class="skeleton" aria-hidden="true">@for (i of [1, 2, 3, 4, 5]; track i) { <span></span> }</div>
          } @else {
            <div class="hero">
              <h2>Comprends tes parties</h2>
              <p class="muted">Entre ton pseudo {{ site() }} ci-dessus (ou importe un PGN), puis choisis une partie.</p>
              <ul>
                <li><strong>Bilan</strong> coup par coup avec Stockfish : précision, Elo estimé, gaffes expliquées, meilleure suite.</li>
                <li><strong>Entraînement</strong> sur tes propres erreurs, transformées en problèmes.</li>
                <li><strong>Ouvertures</strong> à étudier et répéter, et <strong>Progrès</strong> pour suivre ta précision dans le temps.</li>
              </ul>
              <p class="hint">Tout tourne sur ton téléphone : aucune donnée n'est envoyée ailleurs que chez {{ site() }}.</p>
            </div>
          }
        </div>
        @if (scouting()) {
          <div [hidden]="!!selected() || scanning() || !!entry()" class="pane">
            @defer {
              <app-scout [username]="username()" [games]="games()" [initial]="scoutInitial()"
                         (open)="openScouted($event)" (study)="studyOpening($event)" (closed)="back()" />
            } @loading (minimum 0ms) {
              <div class="skeleton" aria-hidden="true"><span style="height: 12rem"></span></div>
            }
          </div>
        }
        @if (entry(); as e) {
          @defer {
            <app-otb-entry [initial]="e.game" (analyzed)="openOtb($event)" (closed)="back()" />
          } @loading (minimum 0ms) {
            <div class="skeleton" aria-hidden="true"><span style="height: 18rem"></span></div>
          }
        } @else if (scanning()) {
          @defer {
            <app-scan [initial]="scanInitial()" [shared]="scanShared()" (analyzed)="openPosition($event)"
                      (practiced)="openPractice({ fen: $event.fen, color: $event.bottom, origin: 'Position scannée' })" (closed)="back()" />
          } @loading (minimum 0ms) {
            <div class="skeleton" aria-hidden="true"><span style="height: 18rem"></span></div>
          }
        } @else {
        @if (selected(); as g) {
          <div class="reviewbar">
            <button class="back" (click)="back()">← {{ scouting() ? 'Adversaire' : 'Parties' }}</button>
            @if (otb.byUrl(g.url); as saved) { <button (click)="openEntry(saved)">✎ Corriger les coups</button> }
            @if (neighbours(); as n) {
              <span class="nav">
                <button (click)="show(n.newer!)" [disabled]="!n.newer" title="Partie plus récente" aria-label="Partie plus récente">‹ <span class="l">Plus </span>récente</button>
                <button (click)="show(n.older!)" [disabled]="!n.older" title="Partie plus ancienne" aria-label="Partie plus ancienne"><span class="l">Plus </span>ancienne ›</button>
              </span>
            }
          </div>
          <!-- Écran de bilan (échiquier, moteur…) chargé à part : la liste s'affiche plus vite au lancement. -->
          @defer (prefetch on idle) {
            <!-- Une seule ligne : l'échiquier reste haut dans l'écran. -->
            @if (headToHead() || opponentToScout()) {
              <p class="h2h">
                @if (headToHead(); as h) {
                  Contre {{ h.name }} : <span class="w">{{ h.win }} V</span> · {{ h.draw }} N · <span class="l">{{ h.loss }} D</span>
                }
                @if (opponentToScout(); as o) { <button class="link" (click)="openScout(o)">Préparer la revanche</button> }
              </p>
            }
            <app-review [game]="g" [username]="reviewUser()" (studyOpening)="studyOpening($event)" (editPosition)="openScan($event)" (practice)="openPractice($event)" />
          } @loading (minimum 0ms) {
            <div class="skeleton" aria-hidden="true"><span style="height: 18rem"></span></div>
          }
        }
        }
      </div>

      <div [hidden]="tab() !== 'training' || !!practice()" class="pane">
        @if (username()) {
          @defer (when tab() === 'training'; prefetch on idle) { <app-training [username]="username()" [games]="games()" (practice)="openPractice($event)" /> }
        } @else {
          <div class="empty">
            <h2>Travaille tes erreurs</h2>
            <p class="muted">Entre ton pseudo {{ site() }} pour retrouver les erreurs de tes dernières défaites.</p>
            <div class="search">
              <input #t [placeholder]="'Pseudo ' + site()" (keydown.enter)="search(t.value)" [attr.aria-label]="'Pseudo ' + site()" />
              <button class="primary" (click)="search(t.value)" [disabled]="loading()">Valider</button>
            </div>
          </div>
        }
      </div>

      @if (visited().progress) {
        <div [hidden]="tab() !== 'progress'" class="pane">
          @if (username()) {
            @defer (prefetch on idle) { <app-progress [username]="username()" [games]="games()" (open)="openFromProgress($event)" /> }
          } @else {
            <div class="empty">
              <h2>Suis tes progrès</h2>
              <p class="muted">Entre ton pseudo {{ site() }} pour suivre ta précision partie après partie.</p>
            </div>
          }
        </div>
      }

      @if (visited().openings) {
        <div [hidden]="tab() !== 'openings'" class="pane">
          @defer (prefetch on idle) { <app-openings [request]="openingRequest()" [games]="games()" [username]="username()" /> } @placeholder { <p class="muted">Chargement…</p> }
        </div>
      }

      @if (tab() === 'settings') {
        <div class="pane">
          @defer { <app-settings /> }
        </div>
      }
    </main>
  `,
  styles: [`
    .ptr { position: fixed; top: 0; left: 0; right: 0; z-index: 50; display: flex; align-items: center; justify-content: center; gap: .5rem;
           overflow: hidden; color: var(--muted); font-size: .85rem; background: linear-gradient(var(--panel), transparent); pointer-events: none; }
    .ptr span { display: inline-block; font-size: 1.2rem; }
    .ptr span.ready { color: var(--accent); }
    .pane:not([hidden]) { animation: fade-up 180ms ease-out; }
    main { max-width: 1100px; margin: 0 auto; padding: 1.5rem 1rem 3rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
    .brand { display: flex; align-items: center; gap: .5rem; }
    h1 { font-size: 1.9rem; margin: 0; display: flex; align-items: center; gap: .6rem; }
    .streak { display: inline-flex; align-items: center; gap: .3rem; height: 2.4rem; padding: 0 .75rem; border-radius: 14px;
              background: var(--panel-2); color: var(--accent); font-weight: 700; }
    .ui-toggle { padding: .2rem .6rem; min-height: 2.4rem; font-size: 1.05rem; font-family: var(--sans); background: none; box-shadow: none; border-color: transparent; }
    .logo { width: 2.4rem; height: 2.4rem; border-radius: 23%; box-shadow: 0 3px 0 #5a3fd6; flex: none; }
    /* Objectif du jour : la grande carte violette de l'accueil. */
    .goal { background: var(--pop); color: var(--on-pop); border-radius: 24px; padding: 1.1rem; display: grid; gap: .7rem;
            box-shadow: 0 6px 0 var(--pop-deep); margin-bottom: .4rem; }
    .goal-head { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; }
    .goal h2 { margin: 0; font-size: 1.3rem; }
    .goal-head span { font-weight: 700; }
    .goal-bar { height: 14px; border-radius: 999px; background: rgba(14, 11, 32, .35); overflow: hidden; }
    .goal-bar i { display: block; height: 100%; min-width: 14px; border-radius: 999px; background: var(--gold); transition: width 400ms ease; }
    .goal p { margin: 0; font-size: .95rem; }
    .resume { display: flex; gap: .5rem; flex-wrap: wrap; }
    .resume button { flex: 1 1 12rem; text-align: center; }
    .resume .cta { background: #fff; color: #2a1d7a; font-weight: 800; box-shadow: 0 4px 0 #c9beff; min-height: 3rem; }
    .resume .soft { background: rgba(14, 11, 32, .28); color: var(--on-pop); box-shadow: none; font-weight: 500; }
    .scout { display: flex; align-items: center; gap: .9rem; text-align: left; padding: .8rem 1rem; border-radius: var(--radius); background: var(--panel); box-shadow: 0 4px 0 var(--depth); }
    .scout svg { width: 2.2rem; height: 2.2rem; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; color: var(--accent-ink); }
    .scout span { display: grid; gap: .1rem; min-width: 0; } .scout b { font-weight: 700; } .scout small { color: var(--muted); font-weight: 400; }
    .resume-practice { display: grid; gap: .1rem; text-align: left; padding: .8rem 1rem; }
    .resume-practice small { color: var(--muted); font-weight: 400; }
    .hero { background: var(--panel); border-radius: 24px; box-shadow: 0 5px 0 var(--depth);
            padding: 1.2rem; display: grid; gap: .7rem; }
    .hero h2 { margin: 0; font-size: 1.5rem; }
    .hero p { margin: 0; }
    .hero ul { margin: 0; padding-left: 1.1rem; display: grid; gap: .4rem; font-size: .95rem; }
    .hint { color: var(--muted); font-size: .82rem; }
    .skeleton { display: grid; gap: .5rem; }
    .skeleton span { height: 3.8rem; border-radius: var(--radius); background: linear-gradient(90deg, var(--panel) 0%, var(--panel-2) 50%, var(--panel) 100%);
                     background-size: 200% 100%; animation: shimmer 1.2s linear infinite; }
    @keyframes shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
    @media (prefers-reduced-motion: reduce) { .skeleton span { animation: none; } }
    .search { display: flex; gap: .5rem; }
    .find { display: grid; gap: .45rem; justify-items: start; }
    .src { display: flex; gap: .2rem; background: var(--panel); border-radius: 14px; padding: .2rem; }
    .src button { background: transparent; box-shadow: none; border-color: transparent; border-radius: 11px; padding: .2rem .8rem; min-height: 36px; font-size: .88rem; color: var(--muted); }
    .src button.on { background: var(--panel-2); color: var(--chalk); font-weight: 700; box-shadow: 0 2px 0 var(--depth); }
    input { padding: .55rem .8rem; min-width: 14rem; }
    /* Onglets : barre en haut sur grand écran, barre du bas au pouce sur téléphone. */
    .tabs { display: flex; gap: .3rem; background: var(--panel); border-radius: 18px; padding: .3rem; justify-self: start; }
    .tabs button { position: relative; display: inline-flex; align-items: center; gap: .45rem; background: transparent; box-shadow: none;
                   border: 2px solid transparent; border-radius: 14px; color: var(--muted); }
    .tabs .short { display: none; }
    .tabs svg { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .tabs button.on { background: var(--panel-2); border-color: var(--pop); color: var(--chalk); font-weight: 700; }
    .tabs[hidden] { display: none; }
    .pane { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
    .pane[hidden] { display: none; }
    .empty { background: var(--panel); border-radius: 24px; box-shadow: 0 5px 0 var(--depth); padding: 1.2rem; display: grid; gap: .7rem; max-width: 640px; }
    .empty h2 { margin: 0; }
    .empty p { margin: 0; }
    .reviewbar { display: flex; justify-content: space-between; gap: .4rem; align-items: center; }
    .reviewbar .nav { display: flex; gap: .4rem; }
    .reviewbar .nav button { font-size: .85rem; padding: .4rem .7rem; }
    .reviewbar button { white-space: nowrap; }
    .muted { color: var(--muted); } .error { color: var(--blunder); }
    .offline { color: var(--inaccuracy); font-size: .9rem; }
    .link { background: none; box-shadow: none; border: none; padding: 0 .2rem; min-height: 0; color: var(--accent-ink); text-decoration: underline; cursor: pointer; font: inherit; }
    .h2h { margin: 0 0 .5rem; font-size: .85rem; color: var(--muted); } .h2h .w { color: var(--win-ink); } .h2h .l { color: var(--loss-ink); } .h2h .link { margin-left: .3rem; padding-block: .3rem; }
    .badge-n { display: inline-block; margin-left: .1rem; min-width: 1.2rem; padding: 0 .3rem; border-radius: 999px; background: var(--accent); color: var(--on-accent);
               font-size: .72rem; line-height: 1.2rem; font-weight: 800; }
    .sync { margin: 0; font-size: .82rem; color: var(--muted); }
    @media (max-width: 700px) {
      main { padding: .9rem .8rem calc(6.5rem + env(safe-area-inset-bottom)); gap: .9rem; }
      h1 { font-size: 1.45rem; }
      .top { gap: .7rem; }
      .top .search { width: 100%; }
      .find { width: 100%; }
      .search input { flex: 1; min-width: 0; }
      .logo { width: 2rem; height: 2rem; }
      .reviewing .top .find { display: none; }
      .tabs { position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; justify-self: stretch; border-radius: 0; padding: .4rem .4rem calc(.5rem + env(safe-area-inset-bottom));
              display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .1rem; background: var(--ink); border-top: 2px solid var(--panel); }
      .tabs button { flex-direction: column; gap: .2rem; padding: .35rem 0 .3rem; min-height: 3.5rem; font-size: .7rem; font-weight: 600; justify-content: center; }
      .tabs .lbl { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tabs svg { width: 24px; height: 24px; }
      .tabs .long { display: none; } .tabs .short { display: inline; }
      .tabs .badge-n { position: absolute; top: .15rem; left: calc(50% + .45rem); margin: 0; }
    }
    @media (max-width: 360px) {
      .reviewbar .nav button { font-size: .78rem; padding: .35rem .45rem; }
      .reviewbar .l { display: none; }
      h1 { font-size: 1.25rem; }
      .tabs button { font-size: .64rem; }
    }
  `],
})
export class AppComponent {
  chesscom = inject(ChessComService);
  site = () => this.chesscom.siteName();

  /** Changement de site (chess.com ou Lichess) : les parties du pseudo affiché sont rechargées depuis ce site. */
  setSource(s: GameSource): void {
    if (s === this.chesscom.source()) return;
    this.chesscom.setSource(s);
    this.games.set([]);
    this.monthsLoaded.set(0);
    this.archiveTotal.set(0);
    const name = this.username() || this.lastTried();
    if (name) void this.search(name);
  }
  prefetch = inject(PrefetchService);
  private notify = inject(NotifyService);
  private engine = inject(EngineService);
  private shareTarget = inject(ShareTargetService);
  /** Applique le thème d'échiquier mémorisé dès le lancement. */
  private boardTheme = inject(BoardThemeService);
  ui = inject(UiThemeService);
  streak = inject(StreakService);
  /** Objectif du jour : exercices réussis (problèmes, problème du jour, « retrouve un meilleur coup »). */
  readonly dailyGoal = 3;
  goalDone = computed(() => Math.min(this.streak.today(), this.dailyGoal));
  goalText = computed(() => {
    const left = this.dailyGoal - this.goalDone();
    if (!left) return 'Objectif atteint, bravo ! Reviens demain pour prolonger ta série.';
    if (!this.streak.today() && this.streak.streak()) return `Réussis un exercice aujourd'hui pour garder ta série de ${this.streak.streak()} jour${this.streak.streak() > 1 ? 's' : ''}.`;
    return `Encore ${left} exercice${left > 1 ? 's' : ''} réussi${left > 1 ? 's' : ''} pour atteindre ton objectif.`;
  });
  uiIcon = computed(() => ({ auto: '◐', light: '☀︎', dark: '☾' })[this.ui.mode()]);
  uiLabel = computed(() => `Apparence : ${({ auto: 'selon le téléphone', light: 'claire', dark: 'sombre' })[this.ui.mode()]} (toucher pour changer)`);

  username = signal('');
  games = signal<ChessComGame[]>([]);
  selected = signal<ChessComGame | null>(null);
  /** Pseudo (en minuscules) du joueur dont on adopte le point de vue dans le bilan. */
  reviewUser = signal('');
  loading = signal(false);
  error = signal('');
  /** Vrai quand chess.com est injoignable et qu'on affiche les parties enregistrées. */
  offline = signal(false);
  lastTried = signal('');
  tab = signal<Tab>('games');
  /** Les onglets lourds ne sont créés qu'à la première visite, puis conservés. */
  visited = signal({ openings: false, progress: false });

  private listScroll = 0;
  listVersion = signal(0);
  monthsLoaded = signal(0);
  archiveTotal = signal(0);
  loadingMore = signal(false);

  constructor() {
    // Dernier pseudo utilisé : les parties se rechargent toutes seules au lancement.
    const saved = this.storage('get');
    if (saved) void this.search(saved);
    // Moteur préchauffé pendant que l'utilisateur choisit sa partie.
    setTimeout(() => this.engine.warmup(), 1200);
    // Notification « bilan prêt » touchée : on ouvre la partie (ou l'onglet concerné).
    void this.notify.init();
    effect(() => {
      const o = this.notify.opened();
      if (!o) return;
      untracked(() => {
        this.notify.opened.set(null);
        const g = o.url ? this.games().find((x) => x.url === o.url) : null;
        if (g) this.openFromProgress(g);
        else if (o.tab) this.goTab(o.tab as Tab);
      });
    });
    // Capture d'écran partagée depuis une autre appli : le scan s'ouvre directement dessus.
    this.shareTarget.init();
    effect(() => {
      const image = this.shareTarget.image();
      if (!image) return;
      untracked(() => {
        this.shareTarget.image.set(null);
        this.openShared(image);
      });
    });
  }

  /** Dernière partie ouverte (pour la reprendre depuis la liste). */
  private lastGame = signal(this.readLast());
  resumeGame = computed(() => {
    const url = this.lastGame();
    return url && !this.selected() ? (this.games().find((g) => g.url === url) ?? null) : null;
  });
  private missedVersion = signal(0);
  @HostListener('window:chess-review-missed')
  onMissedChanged(): void {
    this.missedVersion.update((v) => v + 1);
  }

  missedCount = computed(() => {
    this.selected(); // relu au retour d'un bilan ou d'un changement d'onglet
    this.tab();
    this.missedVersion();
    const u = this.username();
    if (!u) return 0;
    try {
      return dueCount(JSON.parse(localStorage.getItem(`chess-review:training:missed:${u}`) ?? '[]') as Scheduled[]);
    } catch {
      return 0;
    }
  });

  opponentOf(g: ChessComGame): string {
    return g.white.username.toLowerCase() === this.username() ? g.black.username : g.white.username;
  }

  private readLast(): string {
    try {
      return localStorage.getItem('chess-review:last-game') ?? '';
    } catch {
      return '';
    }
  }

  openGame(game: ChessComGame): void {
    this.reviewUser.set(this.username());
    this.show(game);
  }

  openImported(e: { game: ChessComGame; viewer: string }): void {
    this.reviewUser.set(e.viewer);
    this.show(e.game);
  }

  // ---------- positions scannées ----------
  scanning = signal(false);
  scanInitial = signal<ScannedPosition | null>(null);
  scanShared = signal<SharedImage | null>(null);

  /** Ouvre le scan (ou la correction d'une position). Le bouton « retour » revient à l'écran d'avant. */
  openScan(initial: ScannedPosition | null = null): void {
    this.prefetch.cancel();
    if (!this.selected()) this.listScroll = window.scrollY;
    // Venant d'un autre onglet (image partagée), l'entrée de l'onglet devient celle du scan.
    if (history.state?.tab) history.replaceState({ scan: true }, '');
    else history.pushState({ scan: true }, '');
    this.scanInitial.set(initial);
    this.scanShared.set(null);
    this.scanning.set(true);
    window.scrollTo({ top: 0 });
  }

  /** Image reçue d'une autre appli, quel que soit l'écran affiché ; un scan déjà ouvert repart sur elle. */
  private openShared(image: SharedImage): void {
    // Partie contre Stockfish ou saisie en cours : déjà enregistrée, elle laisse sa place au scan et se reprend depuis l'accueil.
    if (this.practice()) {
      this.practice.set(null);
      this.savedPractice.set(loadPractice());
    }
    this.entry.set(null);
    if (history.state?.practice || history.state?.entry) return this.leave(() => this.openShared(image));
    if (this.scanning()) this.goTab('games');
    else {
      this.openScan();
      this.setTab('games');
    }
    this.scanShared.set(image);
  }

  openPosition(p: ScannedPosition): void {
    this.reviewUser.set(p.bottom === 'w' ? 'blancs' : 'noirs');
    // Correction d'une position déjà ouverte : on revient à son bilan au lieu d'empiler un second écran.
    if (this.scanning() && this.selected()) {
      this.skipPop = true;
      history.back();
    } else if (this.scanning()) history.replaceState({ review: true }, '');
    else this.show(positionGame(p.fen));
    this.scanning.set(false);
    this.selected.set(positionGame(p.fen));
    window.scrollTo({ top: 0 });
  }

  // ---------- parties jouées sur un vrai échiquier ----------
  readonly otb = inject(OtbGamesService);
  /** Saisie en cours (`game` null : nouvelle partie). */
  entry = signal<{ game: OtbGame | null } | null>(null);

  openEntry(game: OtbGame | null = null): void {
    this.prefetch.cancel();
    if (!this.selected()) this.listScroll = window.scrollY;
    history.pushState({ entry: true }, '');
    this.entry.set({ game });
    window.scrollTo({ top: 0 });
  }

  /** Bilan d'une partie saisie, ouvert depuis la liste ou à la fin de la saisie. */
  openOtb(o: OtbGame): void {
    // Pseudo mémorisé si les parties en ligne ne sont pas (encore) chargées, pour que les statistiques aillent au bon joueur.
    const game = otbToGame(o, this.username() || this.storage('get'));
    this.otb.forgetOldStats(o.id, game.url);
    this.reviewUser.set((o.color === 'w' ? game.white : game.black).username.toLowerCase());
    if (!this.entry()) return this.show(game);
    // Correction depuis un bilan : on y revient au lieu d'empiler un second écran.
    if (this.selected()) {
      this.skipPop = true;
      history.back();
    } else history.replaceState({ review: true }, '');
    this.entry.set(null);
    this.selected.set(game);
    window.scrollTo({ top: 0 });
  }

  /** Quitte la saisie : retour au bilan d'où l'on venait, sinon à la liste. */
  private closeEntry(): void {
    this.entry.set(null);
    if (!this.selected()) setTimeout(() => window.scrollTo({ top: this.listScroll }));
  }

  // ---------- préparation d'un adversaire ----------
  scouting = signal(false);
  scoutInitial = signal('');
  private homeScroll = 0;

  /** Ouvre la préparation, vide ou sur un adversaire précis (depuis le bilan d'une partie contre lui). */
  openScout(name = ''): void {
    this.prefetch.cancel();
    this.homeScroll = this.selected() ? this.listScroll : window.scrollY;
    // Depuis un bilan : la préparation prend sa place, « retour » ramène à la liste.
    if (this.selected()) history.replaceState({ scout: true }, '');
    else history.pushState({ scout: true }, '');
    this.selected.set(null);
    this.scoutInitial.set(name);
    this.scouting.set(true);
    window.scrollTo({ top: 0 });
  }

  /** Partie de l'adversaire étudié : vue de ton côté si tu y jouais, sinon du sien. */
  openScouted(e: { game: ChessComGame; viewer: string }): void {
    const me = this.username();
    const mine = !!me && [e.game.white, e.game.black].some((p) => p.username.toLowerCase() === me);
    this.reviewUser.set(mine ? me : e.viewer);
    this.show(e.game);
  }

  private closeScout(): void {
    this.scouting.set(false);
    setTimeout(() => window.scrollTo({ top: this.homeScroll }));
  }

  /** Adversaire de la partie en ligne ouverte (pas pour un PGN importé, ni depuis la préparation elle-même). */
  opponentToScout = computed(() => {
    const g = this.selected();
    if (!g || this.scouting() || this.reviewUser() !== this.username()) return '';
    return this.games().some((x) => x.url === g.url) ? this.opponentOf(g) : '';
  });

  // ---------- partie contre Stockfish ----------
  practice = signal<{ start: PracticeStart; save: PracticeSave | null } | null>(null);
  /** Partie interrompue, proposée sur l'accueil. */
  savedPractice = signal(loadPractice());
  private practiceScroll = 0;

  openPractice(start: PracticeStart, save: PracticeSave | null = null): void {
    this.prefetch.cancel();
    this.practiceScroll = window.scrollY;
    history.pushState({ practice: true }, '');
    this.practice.set({ start, save });
    window.scrollTo({ top: 0 });
  }

  private closePractice(): void {
    this.practice.set(null);
    this.savedPractice.set(loadPractice());
    setTimeout(() => window.scrollTo({ top: this.practiceScroll }));
  }

  /** Bilan de la partie jouée : on quitte d'abord les écrans empilés (partie, scan), puis on ouvre le bilan. */
  reviewPractice(game: ChessComGame): void {
    const show = () => {
      if (this.scanning()) {
        this.scanning.set(false);
        this.leave(show);
        return;
      }
      this.setTab('games');
      this.reviewUser.set((this.username() || 'toi').toLowerCase());
      this.show(game);
    };
    this.practice.set(null);
    this.savedPractice.set(null);
    this.leave(show);
  }

  /** Retire l'entrée d'historique courante, puis exécute la suite (sans l'effet habituel du bouton « retour »). */
  private leave(then: () => void): void {
    this.skipPop = true;
    this.afterPop = then;
    history.back();
  }
  private afterPop?: () => void;

  /** Parties voisines dans la liste chargée (pour passer de l'une à l'autre sans revenir à la liste). */
  neighbours = computed(() => {
    const g = this.selected();
    const list = this.games();
    const i = g ? list.findIndex((x) => x.url === g.url) : -1;
    if (i < 0 || this.reviewUser() !== this.username()) return null;
    return { newer: list[i - 1] ?? null, older: list[i + 1] ?? null };
  });

  /** Bilan contre l'adversaire de la partie ouverte, sur les parties chargées (au moins 2). */
  headToHead = computed(() => {
    const g = this.selected();
    const me = this.username();
    if (!g || !me || this.reviewUser() !== me) return null;
    const opp = this.opponentOf(g).toLowerCase();
    const list = this.games().filter((x) => x.white.username.toLowerCase() === opp || x.black.username.toLowerCase() === opp);
    if (list.length < 2) return null;
    const r = { win: 0, draw: 0, loss: 0 };
    for (const x of list) r[outcomeFor(x, me)]++;
    return { name: this.opponentOf(g), total: list.length, ...r };
  });

  show(game: ChessComGame): void {
    this.prefetch.cancel();
    this.entry.set(null);
    if (game.time_class !== POSITION && game.time_class !== OTB && game.time_class !== PRACTICE) {
      this.lastGame.set(game.url);
      try { localStorage.setItem('chess-review:last-game', game.url); } catch { /* ignoré */ }
    }
    if (!this.selected()) this.listScroll = window.scrollY;
    // Entrée d'historique : le bouton « retour » d'Android (ou du navigateur) ramène à la liste au lieu de quitter l'appli.
    // Venant d'un autre onglet (ex. Progrès), l'entrée de l'onglet devient celle du bilan.
    if (history.state?.tab) history.replaceState({ review: true }, '');
    else if (!this.selected()) history.pushState({ review: true }, '');
    this.selected.set(game);
    window.scrollTo({ top: 0 });
  }

  back(): void {
    if (['review', 'scan', 'entry', 'scout', 'practice'].some((k) => history.state?.[k])) history.back();
    else if (this.practice()) this.closePractice();
    else if (this.entry()) this.closeEntry();
    else if (this.scanning()) this.closeScan();
    else if (this.selected()) this.closeReview();
    else this.closeScout();
  }

  @HostListener('window:popstate')
  onPopState(): void {
    if (this.skipPop) {
      this.skipPop = false;
      const then = this.afterPop;
      this.afterPop = undefined;
      then?.();
      return;
    }
    if (this.practice()) return this.closePractice();
    // Retour depuis un autre onglet : on revient aux parties (le bilan éventuellement ouvert reste affiché).
    if (this.tab() !== 'games' && !history.state?.tab) {
      this.setTab('games');
      return;
    }
    if (this.entry()) this.closeEntry();
    else if (this.scanning()) this.closeScan();
    else if (this.selected()) this.closeReview();
    else if (this.scouting()) this.closeScout();
  }

  /** Quitte le scan : retour au bilan d'où l'on venait, sinon à la liste. */
  private closeScan(): void {
    this.scanning.set(false);
    if (!this.selected()) setTimeout(() => window.scrollTo({ top: this.listScroll }));
  }

  closeReview(): void {
    if (!this.selected()) return;
    this.selected.set(null);
    this.listVersion.update((v) => v + 1);
    setTimeout(() => window.scrollTo({ top: this.listScroll }));
  }

  private storage(op: 'get' | 'set', value = ''): string {
    try {
      if (op === 'set') localStorage.setItem('chess-review:username', value);
      return localStorage.getItem('chess-review:username') ?? '';
    } catch {
      return '';
    }
  }

  /**
   * Changement d'onglet par l'utilisateur. Hors « Parties », une entrée d'historique : le bouton « retour » d'Android
   * ramène à la liste des parties au lieu de quitter l'appli.
   */
  private skipPop = false;
  goTab(t: Tab): void {
    if (t === this.tab()) return;
    if (t === 'games') {
      // Affichage immédiat ; l'entrée d'historique de l'onglet est retirée sans autre effet.
      if (history.state?.tab) {
        this.skipPop = true;
        history.back();
      }
      this.setTab('games');
      return;
    }
    if (!history.state?.tab) history.pushState({ ...(history.state ?? {}), tab: true }, '');
    this.setTab(t);
  }

  setTab(t: Tab): void {
    this.tab.set(t);
    if (t === 'openings' || t === 'progress') this.visited.update((v) => ({ ...v, [t]: true }));
  }

  openingRequest = signal<{ family: string; color: 'w' | 'b'; n: number } | null>(null);
  studyOpening(e: { family: string; color: 'w' | 'b' }): void {
    this.openingRequest.set({ ...e, n: Date.now() });
    this.goTab('openings');
    window.scrollTo({ top: 0 });
  }

  openFromProgress(game: ChessComGame): void {
    this.setTab('games');
    this.openGame(game);
  }

  async loadMore(): Promise<void> {
    const name = this.username();
    if (!name || this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      const older = await this.chesscom.recentGames(name, 1, this.monthsLoaded());
      if (this.username() !== name) return; // pseudo changé entre-temps
      this.monthsLoaded.update((m) => m + 1);
      this.games.update((g) => [...g, ...older]);
    } catch {
      this.error.set('Impossible de charger le mois précédent.');
    } finally {
      this.loadingMore.set(false);
    }
  }

  async search(raw: string): Promise<void> {
    const name = raw.trim().toLowerCase();
    if (!name) return;
    this.lastTried.set(name);
    this.error.set('');
    this.offline.set(false);
    this.selected.set(null);
    this.scouting.set(false);
    // Les parties enregistrées s'affichent tout de suite ; la liste est rafraîchie en arrière-plan.
    const cached = this.chesscom.cachedGames(name);
    if (cached.length) {
      this.username.set(name);
      this.games.set(cached);
    } else if (name !== this.username()) {
      this.games.set([]);
    }
    this.loading.set(true);
    const token = ++this.searchToken;
    try {
      const fresh = await this.chesscom.recentGames(name, 2);
      if (token !== this.searchToken) return; // une recherche plus récente a été lancée
      this.games.set(fresh);
      this.monthsLoaded.set(2);
      this.archiveTotal.set(await this.chesscom.archiveCount(name));
      this.username.set(name);
      this.storage('set', name);
      this.chesscom.saveGames(name, fresh);
      this.listVersion.update((v) => v + 1);
      // Dernières parties pré-analysées en arrière-plan : leur bilan s'ouvrira instantanément.
      if (!this.selected() && !this.scanning()) this.prefetch.schedule(fresh, name, () => this.listVersion.update((v) => v + 1));
      if (!fresh.length) this.error.set('Aucune partie d’échecs standard trouvée sur les 2 derniers mois.');
    } catch (e) {
      if (token !== this.searchToken) return;
      if (cached.length) {
        this.offline.set(true);
      } else {
        this.games.set([]);
        this.error.set(e instanceof HttpErrorResponse && e.status === 404 ? 'Utilisateur introuvable.' : `Impossible de contacter ${this.site()}. Vérifie ta connexion.`);
      }
    } finally {
      if (token === this.searchToken) this.loading.set(false);
    }
  }
  private searchToken = 0;

  retry(): void {
    void this.search(this.lastTried() || this.username());
  }

  // ---------- tirer pour actualiser (liste des parties, en haut de page) ----------
  readonly pullThreshold = 64;
  pull = signal(0);
  private pullStart: number | null = null;

  @HostListener('document:touchstart', ['$event'])
  onTouchStart(e: TouchEvent): void {
    const ok = this.tab() === 'games' && !this.selected() && !this.scanning() && !this.scouting() && !this.entry() && !this.practice() && !!this.username() && !this.loading()
      && window.scrollY <= 0 && e.touches.length === 1;
    this.pullStart = ok ? e.touches[0].clientY : null;
  }

  @HostListener('document:touchmove', ['$event'])
  onTouchMove(e: TouchEvent): void {
    if (this.pullStart === null) return;
    const dy = e.touches[0].clientY - this.pullStart;
    if (window.scrollY > 0 || dy <= 0) {
      this.pull.set(0);
      return;
    }
    this.pull.set(Math.min(96, Math.round(dy * 0.5)));
  }

  @HostListener('document:touchend')
  @HostListener('document:touchcancel')
  onTouchEnd(): void {
    if (this.pullStart !== null && this.pull() >= this.pullThreshold) this.refresh();
    this.pullStart = null;
    this.pull.set(0);
  }

  refresh(): void {
    if (!this.username()) return;
    this.chesscom.forgetArchives(this.username());
    void this.search(this.username());
  }
}
