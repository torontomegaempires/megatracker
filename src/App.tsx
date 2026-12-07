import { useEffect, useState } from 'react';
import { feedbackQueue } from './shared/megagames';
import { takeJoinCode, takeSignInReturn } from './state/shared';
import { useStore } from './state/store';
import { GameScreen } from './views/GameScreen';
import { SetupScreen } from './views/SetupScreen';

export function App() {
  const { game } = useStore();
  // A join link (/?join=CODE) opens the join sheet once, on whichever screen shows first.
  const [joinCode, setJoinCode] = useState(takeJoinCode);
  // Coming back from signing in to Mega Games reopens the create sheet where the host left it.
  const [signIn, setSignIn] = useState(takeSignInReturn);
  // A game created or joined from the setup screen opens on the Game tab, to show its code.
  const [openGame, setOpenGame] = useState(false);
  // Feedback written without a signal goes out at the next start, or when the phone is back online.
  useEffect(() => {
    const flush = () => void feedbackQueue.flush();
    flush();
    window.addEventListener('online', flush);
    return () => window.removeEventListener('online', flush);
  }, []);
  const entry = {
    joinCode,
    onJoinHandled: () => setJoinCode(null),
    signIn: signIn && !!signIn.draft.setup === !game ? signIn : null,
    onSignInHandled: () => setSignIn(null),
  };
  return game ? <GameScreen {...entry} openGame={openGame} /> : <SetupScreen {...entry} onShared={() => setOpenGame(true)} />;
}
