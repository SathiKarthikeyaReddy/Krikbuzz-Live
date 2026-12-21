import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { FEED_SIZE, initialMatchState, matchReducer, type MatchState } from './matchState';
import type { Match, ServerMessage } from './types';
import { useMatchSocket, type ConnectionStatus } from './useMatchSocket';

export type LoadState =
  { status: 'loading' } | { status: 'ready'; match: Match } | { status: 'error'; message: string };

export interface MatchView {
  load: LoadState;
  state: MatchState;
  connection: ConnectionStatus;
  reload: () => void;
}

/**
 * Loads a match over REST, then follows it over the socket. REST gives the recent balls, chat and
 * leaderboard; the socket continues from the last seq received, so nothing is skipped or doubled.
 */
export function useMatch(matchId: string): MatchView {
  const [state, dispatch] = useReducer(matchReducer, initialMatchState);
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const lastSeq = useRef(0);
  useEffect(() => {
    lastSeq.current = state.lastSeq;
  });

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: 'loading' });
    (async () => {
      const matches = await api.matches();
      const match = matches.find((m) => m.id === matchId);
      if (!match) throw new ApiError(404, 'match_not_found', 'This match does not exist.');
      const [balls, leaderboard, messages, summaries] = await Promise.all([
        api.balls(matchId, Math.max(0, match.lastSeq - FEED_SIZE)),
        api.leaderboard(matchId),
        api.chatHistory(matchId),
        api.summaries(matchId),
      ]);
      if (cancelled) return;
      dispatch({ type: 'balls', balls });
      dispatch({ type: 'leaderboard', leaderboard });
      dispatch({ type: 'chat', messages });
      dispatch({ type: 'summaries', summaries });
      setLoad({ status: 'ready', match });
    })().catch((err: unknown) => {
      if (cancelled) return;
      const message = err instanceof ApiError ? err.message : 'Could not load the match.';
      setLoad({ status: 'error', message });
    });
    return () => {
      cancelled = true;
    };
  }, [matchId, attempt]);

  const onMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'ball': {
        const { type, ...ball } = message;
        dispatch({ type: 'balls', balls: [ball] });
        break;
      }
      case 'commentary':
        dispatch({ type: 'commentary', seq: message.seq, text: message.text });
        break;
      case 'chat': {
        const { type, ...chat } = message;
        dispatch({ type: 'chat', messages: [chat] });
        break;
      }
      case 'leaderboard':
        dispatch({ type: 'leaderboard', leaderboard: message.leaderboard });
        break;
      case 'summary': {
        const { type, ...summary } = message;
        dispatch({ type: 'summaries', summaries: [summary] });
        break;
      }
    }
  }, []);

  const connection = useMatchSocket(
    matchId,
    load.status === 'ready',
    () => lastSeq.current,
    onMessage,
  );

  return { load, state, connection, reload: () => setAttempt((n) => n + 1) };
}
