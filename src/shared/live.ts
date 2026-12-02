import type { AblyRealtimeLike, LiveMessage } from '@torontomegaempires/megagames-client';
import { followGame } from '@torontomegaempires/megagames-client';
import { client, loadMock, USE_MOCK } from './megagames';

interface LiveHandlers {
  onMessage: (message: LiveMessage) => void;
  onConnected: (connected: boolean) => void;
}

/**
 * Follows a game's changes over Ably, as Mega Games publishes them. Returns a function that
 * disconnects. When the server has no live updates (its token request fails, 503) it does nothing
 * and the caller keeps polling. Ably's modular build is loaded only here, so players outside
 * shared games never download it. With the mock, its own messages stand in for Ably's.
 */
export async function connectLive(code: string, { onMessage, onConnected }: LiveHandlers): Promise<() => void> {
  if (USE_MOCK) {
    const stop = (await loadMock()).subscribe(code, onMessage);
    onConnected(true);
    return () => {
      stop();
      onConnected(false);
    };
  }
  let first: unknown;
  try {
    first = await client.getLiveToken(code);
  } catch {
    return () => {};
  }
  const { BaseRealtime, WebSocketTransport, FetchRequest } = await import('ably/modular');
  const ably = new BaseRealtime({
    plugins: { WebSocketTransport, FetchRequest },
    authCallback: (_params, callback) => {
      // Use the token request already fetched, then ask for fresh ones as they expire.
      const pending = first !== undefined ? Promise.resolve(first) : client.getLiveToken(code);
      first = undefined;
      pending.then(
        (t) => callback(null, t as Parameters<typeof callback>[1]),
        (e: unknown) => callback(e instanceof Error ? e.message : 'Token request failed', null),
      );
    },
  });
  ably.connection.on((change) => onConnected(change.current === 'connected'));
  const stop = followGame(ably as unknown as AblyRealtimeLike, code, onMessage);
  return () => {
    stop();
    ably.close();
  };
}
