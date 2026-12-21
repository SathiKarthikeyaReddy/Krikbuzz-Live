import { ballLabel } from '../overs';
import type { Ball, InningsSummary } from '../types';

function ballKind(ball: Ball): string {
  if (ball.wicket) return 'wicket';
  if (ball.extraType) return 'extra';
  if (ball.runs === 6) return 'six';
  if (ball.runs === 4) return 'four';
  return 'plain';
}

function describe(ball: Ball): string {
  if (ball.wicket) return 'wicket';
  if (ball.extraType === 'wide') return 'wide';
  if (ball.extraType === 'noball') return 'no ball';
  return `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`;
}

export function SummaryCard({ summary }: { summary: InningsSummary }) {
  return (
    <article className="card summary" aria-label={`Innings ${summary.innings} recap`}>
      <h3>Innings {summary.innings} recap</h3>
      <p>{summary.summary}</p>
      <ul>
        {summary.highlights.map((highlight, index) => (
          <li key={index}>{highlight}</li>
        ))}
      </ul>
    </article>
  );
}

interface Props {
  balls: Ball[];
  summaries: InningsSummary[];
}

export function BallFeed({ balls, summaries }: Props) {
  const latestSummary = summaries.at(-1);
  return (
    <div className="stack">
      {latestSummary && <SummaryCard summary={latestSummary} />}
      {balls.length === 0 ? (
        <p className="empty">No balls yet. The feed fills in as soon as play starts.</p>
      ) : (
        <ol className="feed" aria-label="Ball by ball">
          {[...balls].reverse().map((ball) => (
            <li key={ball.seq} className="feed__item">
              <span className={`ball ball--${ballKind(ball)}`}>
                <span aria-hidden="true">{ballLabel(ball)}</span>
                <span className="sr-only">{describe(ball)}</span>
              </span>
              <div>
                <p className="feed__title">
                  <span className="feed__over">
                    {ball.over}.{ball.ballInOver}
                  </span>{' '}
                  {ball.bowler} to {ball.batter}
                </p>
                {ball.commentary && <p className="feed__commentary">{ball.commentary}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
