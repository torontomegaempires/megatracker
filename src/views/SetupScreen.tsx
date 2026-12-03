import { useState } from 'react';
import type { BlockId } from '../data';
import { BLOCKS, blockParts, TOP_BLOCKS } from '../data';
import { heritageOffer, startingCredits } from '../engine/game';
import { Segmented } from '../components/ui';
import { useStore } from '../state/store';
import { CreateSheet, JoinSheet } from './SharedGameView';
import type { SignInReturn } from '../shared/connect';
import { versionLabel } from '../version';

export function SetupScreen({
  joinCode,
  onJoinHandled,
  signIn,
  onSignInHandled,
  onShared,
}: {
  joinCode: string | null;
  onJoinHandled: () => void;
  signIn: SignInReturn | null;
  onSignInHandled: () => void;
  /** A shared game was created or joined: the game screen opens on its Game tab. */
  onShared: () => void;
}) {
  const { dispatch } = useStore();
  const [joining, setJoining] = useState(!!joinCode && !signIn);
  const [creating, setCreating] = useState(!!signIn);
  const [block, setBlock] = useState<BlockId | null>(null);
  const [players, setPlayers] = useState<number | null>(null);
  const [buildings, setBuildings] = useState(false);
  const [heritage, setHeritage] = useState(false);
  const offerHeritage = block && players !== null && heritageOffer(block, players) === 'optional';
  const credits = players === null ? 0 : startingCredits(players);
  const counts = block ? BLOCKS[block].playerCounts : [];
  // The game picked from the list, and its boxes (The Far East's North and South) if it has any.
  const top = block ? (BLOCKS[block].partOf ?? block) : null;
  const parts = top ? blockParts(top) : [];

  // Each game has its own player counts, so a count from another game is cleared.
  const pickGame = (id: BlockId) => {
    setBlock(id);
    if (!BLOCKS[id].playerCounts.some((p) => p.value === players)) setPlayers(null);
  };

  return (
    <main className="setup">
      <header className="setup-hero">
        <h1>Megatracker</h1>
        <p>Your Civilization Advances, credits, trade and calamities for Mega Empires.</p>
      </header>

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
          columns={counts.length}
          value={players ?? -1}
          onChange={setPlayers}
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
          onClick={() => block && players !== null && dispatch({ type: 'start', block, playerCount: players, buildings, heritage: !!offerHeritage && heritage })}
        >
          Start the game
        </button>
      </div>

      <div className="setup-join">
        <span className="muted">Playing with others using Megatracker?</span>
        <button type="button" className="btn btn-block" onClick={() => setJoining(true)}>
          Join a shared game
        </button>
        <button type="button" className="btn btn-block" disabled={!block || players === null} onClick={() => setCreating(true)}>
          Create a shared game
        </button>
        {(!block || players === null) && <span className="muted">To create one, choose the game and player count above.</span>}
      </div>
      {joining && (
        <JoinSheet
          initialCode={joinCode ?? ''}
          onJoined={onShared}
          onClose={() => {
            setJoining(false);
            onJoinHandled();
          }}
        />
      )}
      {creating && (
        <CreateSheet
          setup={block && players !== null ? { block, playerCount: players, buildings, heritage: !!offerHeritage && heritage } : null}
          signIn={signIn}
          onCreated={onShared}
          onClose={() => {
            setCreating(false);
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
}
