import type { Ball, Match } from '../types';

interface Props {
  match: Match;
  latest: Ball | undefined;
}

export function Scoreboard({ match, latest }: Props) {
  const score = latest?.scoreboard;
  if (!score) {
    return (
      <section className="scoreboard" aria-label="Scoreboard">
        <p className="scoreboard__team">{match.title}</p>
        <p className="scoreboard__empty">Waiting for the first ball</p>
      </section>
    );
  }
  const spoken = `${score.battingTeam} ${score.runs} for ${score.wickets} after ${score.overs} overs`;
  return (
    <section className="scoreboard" aria-label="Scoreboard">
      <p className="scoreboard__team">
        {score.battingTeam}
        <span className="scoreboard__innings">Innings {score.innings}</span>
      </p>
      <p className="scoreboard__score" aria-hidden="true">
        {score.runs}
        <span className="scoreboard__wickets">/{score.wickets}</span>
      </p>
      <dl className="scoreboard__stats">
        <div>
          <dt>Overs</dt>
          <dd>{score.overs}</dd>
        </div>
        <div>
          <dt>Run rate</dt>
          <dd>{score.runRate.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Bowler</dt>
          <dd>{latest.bowler}</dd>
        </div>
      </dl>
      <p className="sr-only" role="status">
        {spoken}
      </p>
    </section>
  );
}
