import { useEffect, useState } from 'react';
import { feedbackQueue } from './shared/megagames';
import { takeJoinCode, takeSignInReturn, useShared } from './state/shared';
import { useStore } from './state/store';
import { GameScreen } from './views/GameScreen';
import { LobbyScreen } from './views/LobbyScreen';
import { SetupScreen } from './views/SetupScreen';

export function App() {
  const { game } = useStore();
  const { seat } = useShared();
  const entering = !!seat?.entering;
  // A join link (/?join=CODE) opens the join sheet once, on whichever screen shows first.
  const [joinCode, setJoinCode] = useState(takeJoinCode);
  // Coming back from signing in to Mega Games reopens the create or join sheet where the player left it.
  const [signIn, setSignIn] = useState(takeSignInReturn);
  // A game entered from its lobby opens on the Game tab, with the table's standings.
  const [openGame, setOpenGame] = useState(false);
  useEffect(() => {
    if (entering) {
      setOpenGame(true);
      setJoinCode(null);
      setSignIn({ create: null, join: null });
    } else if (!game) setOpenGame(false);
  }, [entering, game]);
  // Feedback written without a signal goes out at the next start, or when the phone is back online.
  useEffect(() => {
    const flush = () => void feedbackQueue.flush();
    flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, []);
  if (entering) return <LobbyScreen />;
  const entry = {
    joinCode,
    onJoinHandled: () => setJoinCode(null),
    signIn: signIn.create && !!signIn.create.draft.setup === !game ? signIn.create : null,
    joinSignIn: signIn.join,
    onSignInHandled: () => setSignIn({ create: null, join: null }),
  };
  return game ? <GameScreen {...entry} openGame={openGame} /> : <SetupScreen {...entry} />;
}
