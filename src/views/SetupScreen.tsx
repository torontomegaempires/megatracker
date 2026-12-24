import { useState } from 'react';
import type { BlockId } from '../data';
import { BLOCKS, blockParts, combinationsFor, playerCountsFor, TOP_BLOCKS } from '../data';
import { heritageOffer, startingCredits } from '../engine/game';
import { Icon } from '../components/Icon';
import { Segmented } from '../components/ui';
import { useStore } from '../state/store';
import { CreateSheet, JoinSheet, Notice } from './SharedGameView';
import type { JoinReturn, SignInReturn } from '../shared/connect';
import { versionLabel } from '../version';

/** Home, then the new game's options. The nation is chosen in the game, by the end of turn 1. */
type Step = 'home' | 'options';

/**
 * Before there is a game on this phone: start one, create a shared one, or join one. Shared games
 * go on to their lobby (LobbyScreen), where players gather.
 */
export function SetupScreen({
  joinCode,
  onJoinHandled,
  signIn,
  joinSignIn,
  onSignInHandled,
}: {
  joinCode: string | null;
  onJoinHandled: () => void;
  signIn: SignInReturn | null;
  joinSignIn: JoinReturn | null;
  onSignInHandled: () => void;
}) {
  const { dispatch } = useStore();
  const draft = signIn?.draft.setup;
  const [step, setStep] = useState<Step>(signIn ? 'options' : 'home');
  const [shared, setShared] = useState(!!signIn);
  const [joining, setJoining] = useState((!!joinCode || !!joinSignIn) && !signIn);
  const [creating, setCreating] = useState(!!signIn);
  const [block, setBlock] = useState<BlockId | null>(draft?.block ?? null);
  const [players, setPlayers] = useState<number | null>(draft?.playerCount ?? null);
  const [buildings, setBuildings] = useState(draft?.buildings ?? false);
  const [heritage, setHeritage] = useState(draft?.heritage ?? false);
  const offerHeritage = block && players !== null && heritageOffer(block, players) === 'optional';
  const credits = players === null ? 0 : startingCredits(players);
  // The game picked from the list, and its boxes (The Far East's North and South) if it has any.
  const top = block ? (BLOCKS[block].partOf ?? block) : null;
  const parts = top ? blockParts(top) : [];
  // Mega Empires' player count decides which boxes can be combined; only 12 to 20 leaves a choice.
  const counts = top === 'mega' ? playerCountsFor('mega') : block ? BLOCKS[block].playerCounts : [];
  const combinations = top === 'mega' && players !== null ? combinationsFor(players) : [];

  // Each game has its own player counts, so a count from another game is cleared.
  const pickGame = (id: BlockId) => {
    setBlock(id);
    if (!BLOCKS[id].playerCounts.some((p) => p.value === players)) setPlayers(null);
  };
  const pickPlayers = (n: number) => {
    setPlayers(n);
    if (top !== 'mega') return;
    const open = combinationsFor(n);
    if (!block || !open.includes(block)) setBlock(open[0]);
  };

  const go = (to: Step) => {
    setStep(to);
    window.scrollTo(0, 0);
  };
  const begin = (withOthers: boolean) => {
    setShared(withOthers);
    go('options');
  };

  if (step === 'home')
    return (
      <main className="setup">
        <header className="setup-hero">
          <h1>Megatracker</h1>
          <p>Your Civilization Advances, credits, trade and calamities for Mega Empires.</p>
        </header>
        <Notice />
        <div className="setup-start">
          <button type="button" className="btn btn-primary btn-block" onClick={() => begin(false)}>
            Start a game
          </button>
          <p className="setup-note">Track your own nation on this phone.</p>
          <button type="button" className="btn btn-block" onClick={() => begin(true)}>
            Create a shared game
          </button>
          <p className="setup-note">Everyone joins with a code and sees the standings on their own phone.</p>
          <button type="button" className="btn btn-block" onClick={() => setJoining(true)}>
            Join a shared game
          </button>
          <p className="setup-note">With the code from the player who created it.</p>
        </div>
        {joining && (
          <JoinSheet
            initialCode={joinCode ?? ''}
            signIn={joinSignIn}
            onClose={() => {
              setJoining(false);
              onJoinHandled();
              onSignInHandled();
            }}
          />
        )}
        <p className="credit-foot">
          Based on the Mega Empires Calculator by{' '}
          <a href="https://crawdad.neocities.org/MCA2/about.html" target="_blank" rel="noreferrer">
            Matt Crawford
          </a>
          . Megatracker {versionLabel}.
        </p>
      </main>
    );

  return (
    <main className="setup">
      <SetupHead title={shared ? 'Create a shared game' : 'Start a game'} onBack={() => go('home')} />

      <h2 id="block-heading">Which game are you playing?</h2>
      <div className="block-options" role="group" aria-labelledby="block-heading">
        {TOP_BLOCKS.map((id) => (
          <button key={id} type="button" className={`block-option block-${id}`} aria-pressed={top === id} onClick={() => top !== id && pickGame(id)}>
            <span className="mark" aria-hidden>
              {BLOCKS[id].mark}
            </span>
            <span className="name">{BLOCKS[id].name}</span>
          </button>
        ))}
      </div>

      {parts.length > 1 && (
        <>
          <h2>Which game?</h2>
          <Segmented<BlockId>
            label={`Which ${BLOCKS[top!].name} game`}
            value={block!}
            onChange={pickGame}
            options={parts.map((id) => ({ value: id, label: BLOCKS[id].part ?? BLOCKS[id].name }))}
          />
        </>
      )}

      <h2>How many players?</h2>
      {block ? (
        <Segmented
          label="Player count"
          columns={counts.length > 6 ? 4 : counts.length}
          value={players ?? -1}
          onChange={pickPlayers}
          options={counts.map((p) => ({ value: p.value, label: p.label }))}
        />
      ) : (
        <p className="setup-note">Choose a game to see its player counts.</p>
      )}
      {players !== null && (
        <p className="setup-note">
          {credits > 0 ? `Everyone starts with ${credits} credits in each color.` : 'No starting credits.'}
          {block && BLOCKS[block].rules === 'fe' && (players === 3 || players === 4) && ' Remember to take Cultural Heritage.'}
        </p>
      )}

      {combinations.length > 1 && (
        <>
          <h2>Which blocks?</h2>
          <Segmented<BlockId>
            label="Which blocks are playing"
            value={block!}
            onChange={setBlock}
            options={combinations.map((id) => ({ value: id, label: BLOCKS[id].part! }))}
          />
        </>
      )}

      {offerHeritage && (
        <>
          <h2>Cultural Heritage?</h2>
          <Segmented<'off' | 'on'>
            label="Cultural Heritage module"
            value={heritage ? 'on' : 'off'}
            onChange={(v) => setHeritage(v === 'on')}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'on', label: 'On' },
            ]}
          />
          <p className="setup-note">
            Optional module for 3 and 4 players: you start with a wildcard card that stands in for one missing commodity in an incomplete set.
          </p>
        </>
      )}

      <h2>Special Buildings?</h2>
      <Segmented<'off' | 'on'>
        label="Special Buildings expansion"
        value={buildings ? 'on' : 'off'}
        onChange={(v) => setBuildings(v === 'on')}
        options={[
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' },
        ]}
      />
      <p className="setup-note">Adds special buildings and their VP to the Cities tab. You can change this later in the menu.</p>

      <div className="setup-cta">
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={!block || players === null}
          onClick={() => {
            if (shared) setCreating(true);
            else if (block && players !== null) dispatch({ type: 'start', block, playerCount: players, buildings, heritage: !!offerHeritage && heritage });
          }}
        >
          {shared ? 'Next: game details' : 'Start the game'}
        </button>
        {!shared && <p className="setup-note">Choose your nation any time before you end turn 1.</p>}
      </div>
      {creating && (
        <CreateSheet
          setup={block && players !== null ? { block, playerCount: players, buildings, heritage: !!offerHeritage && heritage } : null}
          signIn={signIn}
          onClose={() => {
            setCreating(false);
            onSignInHandled();
          }}
        />
      )}
    </main>
  );
}

function SetupHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="setup-head">
      <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
        <Icon name="chevronLeft" />
      </button>
      <h1>{title}</h1>
    </header>
  );
}
