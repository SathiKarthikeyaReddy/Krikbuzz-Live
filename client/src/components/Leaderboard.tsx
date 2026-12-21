import { useAuth } from '../auth';
import type { LeaderboardEntry } from '../types';

export function Leaderboard({ entries }: { entries: LeaderboardEntry[] }) {
  const { session } = useAuth();
  if (entries.length === 0) {
    return (
      <p className="empty">
        Nobody has scored yet. Predict an over and points appear when the over ends.
      </p>
    );
  }
  return (
    <table className="table">
      <caption className="sr-only">Prediction leaderboard</caption>
      <thead>
        <tr>
          <th scope="col">Rank</th>
          <th scope="col">Fan</th>
          <th scope="col">Points</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.userId} aria-current={entry.userId === session?.user.id || undefined}>
            <td>{entry.rank}</td>
            <th scope="row">
              {entry.name} {entry.userId === session?.user.id && <span className="you">You</span>}
            </th>
            <td>{entry.points}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
