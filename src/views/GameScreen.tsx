import { useCallback, useState } from 'react';
import { BLOCKS, buildingById, COLOR_NAMES, COLORS, ERAS, nationByName } from '../data';
import type { AstMode } from '../engine/game';
import { heritageOffer } from '../engine/game';
import { astStatus, buildingsOn, costSummary, specialAbilities, victoryPoints } from '../engine/selectors';
import { GitHubIcon, Icon, type IconName } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { nationStyle, Segmented } from '../components/ui';
import { useShared } from '../state/shared';
import { useGame } from '../state/store';
import { useTheme, type Theme } from '../state/theme';
import { APP_BUILT_AT, APP_COMMIT, APP_VERSION, versionLabel } from '../version';
import { AdvancesView, Cart } from './AdvancesView';
import { SharedGameView } from './SharedGameView';
import type { JoinReturn, SignInReturn } from '../shared/connect';
import { CalamitiesView, CalamityTray, CitiesView, SpecialsView, TradeView } from './OtherViews';
import { FeedbackSheet } from './FeedbackSheet';
import { BoardSheet, BoardStrip, EndTurnSheet } from './BoardFields';
import { AdvanceSheet, CalamitySheet, CreditChoiceSheet, EraSheet, NationSheet, ResolveSheet } from './Sheets';

type Tab = 'advances' | 'cities' | 'trade' | 'calamities' | 'specials' | 'game';
const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'advances', label: 'Advances', icon: 'advances' },
  { id: 'cities', label: 'Cities', icon: 'cities' },
  { id: 'trade', label: 'Trade', icon: 'trade' },
  { id: 'calamities', label: 'Calamities', icon: 'calamities' },
  { id: 'specials', label: 'Specials', icon: 'specials' },
  { id: 'game', label: 'Game', icon: 'standings' },
];

/**
 * Your nation on a pill in its token color: the nation you joined a shared game as, or else the
 * one you chose. Tap to choose (or change) it.
 */
function NationButton({ onClick }: { onClick: () => void }) {
  const { game } = useGame();
  const { seat, view } = useShared();
  const seated = seat && view?.code === seat.code ? view.standings.find((r) => r.seat === seat.seat)?.nation : undefined;
  const chosen = game.buildings.civ ? buildingById(game.buildings.civ)?.civ : undefined;
  const nation = seated || chosen;
  // Fixed for as long as the shared game runs (NationSheet says so).
  const locked = !!seated && view?.status === 'active';
  const color = nation ? nationByName(nation)?.color : undefined;
  return (
    <button
      type="button"
      className={`brand-name${color ? ' brand-nation' : ' brand-choose'}`}
      style={color ? nationStyle(color) : undefined}
      title={BLOCKS[game.block].name}
      aria-label={nation ? `Your nation is ${nation}${locked ? '' : '. Change it'}` : 'Choose nation'}
      onClick={onClick}
    >
      {nation ?? 'Choose Nation'}
    </button>
  );
}

/** Your era on the A.S.T., in the middle of the header: the full name where it fits, else three letters. */
function EraButton({ onClick }: { onClick: () => void }) {
  const { game } = useGame();
  const era = ERAS.find((e) => e.id === game.buildings.era)!;
  return (
    <button type="button" className="era-btn" aria-label={`Your era is ${era.name}. Change it`} onClick={onClick}>
      <span className="era-full">{era.name}</span>
      <span className="era-abbr" aria-hidden>
        {era.abbr}
      </span>
    </button>
  );
}

type Overlay = null | { kind: 'nation' } | { kind: 'era' } | { kind: 'menu' } | { kind: 'about' } | { kind: 'feedback' } | { kind: 'advance'; name: string } | { kind: 'calamity'; name: string } | { kind: 'resolve' } | { kind: 'board'; focus?: 'build' } | { kind: 'endTurn' };

export function GameScreen({
  joinCode,
  onJoinHandled,
  signIn,
  joinSignIn,
  onSignInHandled,
  openGame,
}: {
  joinCode: string | null;
  onJoinHandled: () => void;
  signIn: SignInReturn | null;
  joinSignIn: JoinReturn | null;
  onSignInHandled: () => void;
  openGame: boolean;
}) {
  const { game } = useGame();
  const [tab, setTab] = useState<Tab>(joinCode || signIn || joinSignIn || openGame ? 'game' : 'advances');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [focusHand, setFocusHand] = useState(false);
  const clearFocusHand = useCallback(() => setFocusHand(false), []);
  const close = () => setOverlay(null);
  const summary = costSummary(game);
  const showCart = tab === 'advances' && (summary.lines.length > 0 || !!summary.building);
  const showTray = tab === 'calamities' && game.calamities.length > 0;
  const specials = specialAbilities(game).length;

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-row">
          <button type="button" className="icon-btn" aria-label="Menu" onClick={() => setOverlay({ kind: 'menu' })} style={{ marginLeft: -10 }}>
            <Icon name="menu" />
          </button>
          <div className="brand">
            <NationButton onClick={() => setOverlay({ kind: 'nation' })} />
          </div>
          <div className="topbar-spacer" />
          <EraButton onClick={() => setOverlay({ kind: 'era' })} />
          <div className="topbar-spacer" />
          <span className="vp-label" aria-hidden>
            Advances
          </span>
          <div className="vp" aria-label={`${victoryPoints(game)} victory points from Advances`}>
            <strong>{victoryPoints(game)}</strong>
            <span>VP</span>
          </div>
        </div>
        <div className="credits" aria-label="Your credits">
          {COLORS.map((c) => (
            <div key={c} className={`credit c-${c}`}>
              <span className="credit-value">{game.credits[c]}</span>
              <span className="credit-name">{COLOR_NAMES[c]}</span>
            </div>
          ))}
        </div>
        <BoardStrip onOpen={() => setOverlay({ kind: 'board' })} />
        <AstBar />
      </header>

      <main className={`main${showCart || showTray ? ' has-cart' : ''}`}>
        {tab === 'advances' && (
          <AdvancesView
            onOpen={(name) => setOverlay({ kind: 'advance', name })}
            onFunds={() => {
              setTab('trade');
              setFocusHand(true);
            }}
          />
        )}
        {tab === 'cities' && <CitiesView onPurchase={() => setTab('advances')} onBuild={() => setOverlay({ kind: 'board', focus: 'build' })} />}
        {tab === 'trade' && <TradeView focusHand={focusHand} onFocused={clearFocusHand} />}
        {tab === 'calamities' && <CalamitiesView onOpen={(name) => setOverlay({ kind: 'calamity', name })} />}
        {tab === 'game' && <SharedGameView onEndTurn={() => setOverlay({ kind: 'endTurn' })} joinCode={joinCode} onJoinHandled={onJoinHandled} signIn={signIn} joinSignIn={joinSignIn} onSignInHandled={onSignInHandled} />}
        {tab === 'specials' && <SpecialsView onActivated={(toAdvances) => toAdvances && setTab('advances')} />}
      </main>

      <div className="bottom">
        {showCart && <Cart />}
        {showTray && <CalamityTray onResolve={() => setOverlay({ kind: 'resolve' })} />}
        <nav className="tabbar" aria-label="Sections">
          {TABS.map((t) => (
            <button key={t.id} type="button" className="tab" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} />
              {t.label}
              {t.id === 'specials' && specials > 0 && <span className="tab-badge">{specials}</span>}
            </button>
          ))}
        </nav>
      </div>

      {overlay?.kind === 'advance' && (
        <AdvanceSheet key={overlay.name} name={overlay.name} onClose={close} onNavigate={(name) => setOverlay({ kind: 'advance', name })} />
      )}
      {overlay?.kind === 'calamity' && (
        <CalamitySheet name={overlay.name} onClose={close} onOpenAdvance={(name) => setOverlay({ kind: 'advance', name })} />
      )}
      {overlay?.kind === 'resolve' && <ResolveSheet onClose={close} />}
      {overlay?.kind === 'board' && <BoardSheet onClose={close} focus={overlay.focus} onEndTurn={() => setOverlay({ kind: 'endTurn' })} />}
      {overlay?.kind === 'endTurn' && <EndTurnSheet onClose={close} />}
      {overlay?.kind === 'nation' && <NationSheet onClose={close} />}
      {overlay?.kind === 'era' && <EraSheet onClose={close} />}
      {overlay?.kind === 'menu' && (
        <MenuSheet onClose={close} onAbout={() => setOverlay({ kind: 'about' })} onFeedback={() => setOverlay({ kind: 'feedback' })} />
      )}
      {overlay?.kind === 'about' && <AboutSheet onClose={close} onFeedback={() => setOverlay({ kind: 'feedback' })} />}
      {overlay?.kind === 'feedback' && <FeedbackSheet screen={tab} onClose={close} />}
      <CreditChoiceSheet />
    </div>
  );
}

function AstBar() {
  const { game } = useGame();
  const ast = astStatus(game);
  if (!ast) return null;
  if (!ast.next) {
    return (
      <div className="ast">
        <div className="ast-need">AST: Advance requirements met for every age ({ast.current.abbr}).</div>
      </div>
    );
  }
  return (
    <div className="ast" aria-label={`Archaeological Succession Timeline progress toward ${ast.next.name}`}>
      <div className="ast-row">
        <span className="ast-age">{ast.current.abbr}</span>
        <div
          className="ast-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(ast.owned * 100)}
          aria-valuetext={`${Math.round(ast.owned * 100)}% of the Advances needed for ${ast.next.name}`}
        >
          <div className="ast-plan" style={{ width: `${ast.withConsidering * 100}%` }} />
          <div className="ast-fill" style={{ width: `${ast.owned * 100}%` }} />
        </div>
        <span className="ast-age" style={{ textAlign: 'right' }}>
          {ast.next.abbr}
        </span>
      </div>
      <div className="ast-need">
        {ast.next.name}: {ast.next.text}
      </div>
    </div>
  );
}

function MenuSheet({ onClose, onAbout, onFeedback }: { onClose: () => void; onAbout: () => void; onFeedback: () => void }) {
  const { game, dispatch } = useGame();
  const [theme, setTheme] = useTheme();
  return (
    <Sheet title="Menu" onClose={onClose}>
      <div className="section">
        <h3>Archaeological Succession Timeline guide</h3>
        <Segmented<AstMode>
          label="AST guide"
          value={game.view.ast}
          onChange={(ast) => dispatch({ type: 'setView', view: { ast } })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'basic', label: 'Basic' },
            { value: 'expert', label: 'Expert' },
          ]}
        />
        <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
          Tracks the Advance and VP requirements for each age. Cities are not tracked here; the Game tab counts them for shared games.
        </p>
      </div>
      <div className="section">
        <h3>The Special Buildings expansion</h3>
        <Segmented<'off' | 'on'>
          label="Special Buildings expansion"
          value={game.buildings.enabled ? 'on' : 'off'}
          onChange={(v) => dispatch({ type: 'setBuildings', buildings: { enabled: v === 'on' } })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'on', label: 'On' },
          ]}
        />
        <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
          {buildingsOn(game)
            ? 'Build and track special buildings, and their VP, on the Cities tab.'
            : 'Adds special buildings and their VP to the Cities tab, and their price to your purchase.'}
        </p>
      </div>
      {heritageOffer(game.block, game.playerCount) === 'optional' && (
        <div className="section">
          <h3>The Cultural Heritage module</h3>
          <Segmented<'off' | 'on'>
            label="Cultural Heritage module"
            value={game.heritage.enabled ? 'on' : 'off'}
            onChange={(v) => dispatch({ type: 'setHeritageModule', enabled: v === 'on' })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
          <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
            {game.heritage.enabled
              ? game.heritage.has
                ? 'You hold the card. Use it from the Trade tab.'
                : 'Your card is spent. Switch Off then On to take it back.'
              : 'For 3 and 4 players: a wildcard card that stands in for one missing commodity in an incomplete set.'}
          </p>
        </div>
      )}
      <div className="section">
        <h3>Appearance</h3>
        <Segmented<Theme>
          label="Appearance"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'system', label: 'Device' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
          Device follows your phone's light or dark setting.
        </p>
      </div>
      <div className="section menu-list">
        <h3>Game</h3>
        <button type="button" className="btn btn-block" onClick={onFeedback}>
          <Icon name="flag" /> Report a problem or send an idea
        </button>
        <button type="button" className="btn btn-block" onClick={onAbout}>
          <Icon name="info" /> About and credits
        </button>
        <button
          type="button"
          className="btn btn-block btn-danger"
          onClick={() => {
            if (window.confirm('Start over? This clears your Advances and credits for this game.')) dispatch({ type: 'reset' });
          }}
        >
          Start a new game
        </button>
        <p className="muted" style={{ fontSize: 13, textAlign: 'center' }}>
          Megatracker {versionLabel}
        </p>
      </div>
    </Sheet>
  );
}

const REPO_URL = 'https://github.com/torontomegaempires/megatracker';
const ISSUES_URL = `${REPO_URL}/issues`;

function AboutSheet({ onClose, onFeedback }: { onClose: () => void; onFeedback: () => void }) {
  return (
    <Sheet title="About Megatracker" onClose={onClose}>
      <div className="prose">
        <p>
          Megatracker is built on the{' '}
          <a href="https://calculator.mega-empires.com/" target="_blank" rel="noreferrer">
            Mega Empires Calculator
          </a>{' '}
          by{' '}
          <a href="https://crawdad.neocities.org/MCA2/about.html" target="_blank" rel="noreferrer">
            Matt Crawford
          </a>
          . Its rules data and calculations are adapted here with a new interface.
        </p>
        <p>
          The calculator is licensed to users under the{' '}
          <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">
            Creative Commons Attribution-NonCommercial-ShareAlike 4.0
          </a>{' '}
          license. Megatracker is © 2026 Rob McArthur and is shared under the same license.
        </p>
        <p>
          Something wrong, or an idea?{' '}
          <button type="button" className="link-btn" onClick={onFeedback}>
            Send feedback
          </button>{' '}
          from here, no account needed. The full source code is on GitHub, where you can also{' '}
          <a href={`${ISSUES_URL}/new/choose`} target="_blank" rel="noreferrer">
            open an issue
          </a>
          .
        </p>
        <p>
          <a className="github-link" href={REPO_URL} target="_blank" rel="noreferrer">
            <GitHubIcon /> torontomegaempires/megatracker
          </a>
        </p>
        <p className="muted">
          Your game is saved on this device. In a shared game, your name, nation and progress also go to Mega
          Games so the table can see them, and a game recorded in a group stays on its Mega Games page. If you sign
          in to join one, your seat is also tied to your Mega Games account.
        </p>
        <p className="muted">
          Version {APP_VERSION} · build {APP_COMMIT} · {new Date(APP_BUILT_AT).toLocaleDateString()}
        </p>
      </div>
    </Sheet>
  );
}
