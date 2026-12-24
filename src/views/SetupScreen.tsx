import { useState } from 'react';
import type { BlockId } from '../data';
import { BLOCKS, blockParts, combinationsFor, nationsByAst, nationsIn, playerCountsFor, seatGame, TOP_BLOCKS } from '../data';
import { heritageOffer, startingCredits } from '../engine/game';
import { NationList, NationSwatch, Segmented } from '../components/ui';
import { Sheet } from '../components/Sheet';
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
  const [nation, setNation] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [buildings, setBuildings] = useState(false);
  const [heritage, setHeritage] = useState(false);
  const offerHeritage = block && players !== null && heritageOffer(block, players) === 'optional';
  const credits = players === null ? 0 : startingCredits(players);
  // The game picked from the list, and its boxes (The Far East's North and South) if it has any.
  const top = block ? (BLOCKS[block].partOf ?? block) : null;
  const parts = top ? blockParts(top) : [];
  // Mega Empires' player count decides which boxes can be combined; only 12 to 20 leaves a choice.
  const counts = top === 'mega' ? playerCountsFor('mega') : block ? BLOCKS[block].playerCounts : [];
  const combinations = top === 'mega' && players !== null ? combinationsFor(players) : [];
  // With The Far East and another block, your nation says which Advances you buy.
  const needsNation = !!block && !!BLOCKS[block].sides && players !== null;
  const nations = needsNation ? nationsByAst(nationsIn(block, players)) : [];
  const picked = nations.find((n) => n.civ === nation);
  const seat = block && players !== null && picked ? seatGame(block, players, picked.civ) : block;
  const ready = !!block && players !== null && (!needsNation || !!picked);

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
          columns={Math.min(counts.length, counts.length > 8 ? 7 : 8)}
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

      {needsNation && (
        <>
          <h2>Which nation are you?</h2>
          <button type="button" className="btn btn-block nation-pick" onClick={() => setChoosing(true)}>
            {picked ? (
              <>
                <NationSwatch nation={picked.civ} /> {picked.civ}
              </>
            ) : (
              'Choose your nation'
            )}
          </button>
          <p className="setup-note">
            {picked
              ? `You buy ${BLOCKS[seat!].rules === 'fe' ? 'The Far East’s' : 'The West and The East’s'} Civilization Advances.`
              : 'It decides which Civilization Advances you buy.'}
          </p>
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
          disabled={!ready}
          onClick={() => ready && dispatch({ type: 'start', block: seat!, playerCount: players, buildings, heritage: !!offerHeritage && heritage, civ: picked?.id })}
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
      {choosing && (
        <Sheet title="Choose nation" subtitle="In A.S.T. order" onClose={() => setChoosing(false)}>
          <NationList
            nations={nations}
            selected={picked?.id}
            onPick={(n) => {
              setNation(n.civ);
              setChoosing(false);
            }}
          />
        </Sheet>
      )}
      {creating && (
        <CreateSheet
          setup={block && players !== null ? { block, playerCount: players, buildings, heritage: !!offerHeritage && heritage, nation: picked?.civ } : null}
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
