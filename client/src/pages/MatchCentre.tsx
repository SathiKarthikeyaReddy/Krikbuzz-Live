import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { AdminControl } from '../components/AdminControl';
import { AskMatch } from '../components/AskMatch';
import { BallFeed } from '../components/BallFeed';
import { Chat } from '../components/Chat';
import { Header } from '../components/Header';
import { Leaderboard } from '../components/Leaderboard';
import { PredictionPanel } from '../components/PredictionPanel';
import { Scoreboard } from '../components/Scoreboard';
import { MatchSkeleton } from '../components/Skeleton';
import { StatusBanner } from '../components/StatusBanner';
import { Tabs } from '../components/Tabs';
import { useWicketAlerts } from '../notifications';
import { useMatch } from '../useMatch';

export const DEFAULT_MATCH_ID = 'demo';

type TabId = 'feed' | 'predict' | 'table' | 'chat' | 'ask';

export function MatchCentre() {
  const { matchId = DEFAULT_MATCH_ID } = useParams();
  const { load, state, connection, reload } = useMatch(matchId);
  const [tab, setTab] = useState<TabId>('feed');
  const latest = state.balls.at(-1);
  const alerts = useWicketAlerts(latest, matchId);

  return (
    <>
      <Header alerts={alerts} />
      <main className="main">
        {load.status === 'loading' && <MatchSkeleton />}
        {load.status === 'error' && (
          <div className="card" role="alert">
            <p>{load.message}</p>
            <button type="button" className="button" onClick={reload}>
              Try again
            </button>
          </div>
        )}
        {load.status === 'ready' && (
          <>
            <StatusBanner status={connection} />
            <Scoreboard match={load.match} latest={latest} />
            <AdminControl matchId={matchId} />
            <Tabs<TabId>
              label="Match sections"
              value={tab}
              onChange={setTab}
              tabs={[
                {
                  id: 'feed',
                  label: 'Feed',
                  panel: <BallFeed balls={state.balls} summaries={state.summaries} />,
                },
                {
                  id: 'predict',
                  label: 'Predict',
                  panel: <PredictionPanel match={load.match} latest={latest} />,
                },
                { id: 'table', label: 'Table', panel: <Leaderboard entries={state.leaderboard} /> },
                {
                  id: 'chat',
                  label: 'Chat',
                  panel: <Chat matchId={matchId} messages={state.chat} />,
                },
                { id: 'ask', label: 'Ask', panel: <AskMatch matchId={matchId} /> },
              ]}
            />
          </>
        )}
      </main>
    </>
  );
}
