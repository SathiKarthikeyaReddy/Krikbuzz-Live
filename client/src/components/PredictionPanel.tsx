import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { describeError } from '../errors';
import { ballsLeftInOver, nextOpenOver } from '../overs';
import { BUCKETS, type Ball, type Bucket, type Match } from '../types';
import { SignInPrompt } from './SignInPrompt';

interface Props {
  match: Match;
  latest: Ball | undefined;
}

export function PredictionPanel({ match, latest }: Props) {
  const { session, logout } = useAuth();
  const open = nextOpenOver(latest, match.oversPerInnings);
  const openKey = `${open.innings}.${open.over}`;
  const [locked, setLocked] = useState<Record<string, Bucket>>({});
  const [choice, setChoice] = useState<Bucket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const token = session?.token;

  // Picks made earlier (before a refresh or on another device) stay locked. If this fails the
  // server still refuses a second pick for the same over, so the panel just starts empty.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .myPredictions(match.id, token)
      .then((mine) => {
        if (cancelled) return;
        const earlier = Object.fromEntries(mine.map((p) => [`${p.innings}.${p.over}`, p.bucket]));
        setLocked((current) => ({ ...earlier, ...current }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [match.id, token]);

  const sameInnings = latest !== undefined && latest.innings === open.innings;
  const ballsLeft = ballsLeftInOver(latest);
  const lockedBucket = locked[openKey];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || !choice) return;
    setPending(true);
    setError(null);
    try {
      await api.predict(match.id, session.token, { ...open, bucket: choice });
      setLocked((current) => ({ ...current, [openKey]: choice }));
      setChoice(null);
    } catch (err) {
      setError(describeError(err, logout));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="stack">
      <section className="card" aria-labelledby="predict-heading">
        <h2 id="predict-heading">
          Predict over {open.over + 1}
          {open.innings > 1 && <span className="muted"> · innings {open.innings}</span>}
        </h2>
        <p className="muted" role="status">
          {sameInnings && ballsLeft > 0
            ? `Open for ${ballsLeft} more ${ballsLeft === 1 ? 'ball' : 'balls'}. It locks when the first ball of the over is bowled.`
            : 'Open now. It locks when the first ball of the over is bowled.'}
        </p>
        {!session ? (
          <SignInPrompt action="predict" />
        ) : lockedBucket ? (
          <p className="notice notice--ok" role="status">
            Locked in: {lockedBucket} runs. Points arrive when the over ends: 10 for the right
            bucket, 3 for the next one along.
          </p>
        ) : (
          <form onSubmit={submit}>
            <fieldset className="buckets" disabled={pending}>
              <legend>How many runs will this over score?</legend>
              {BUCKETS.map((bucket) => (
                <label key={bucket} className="bucket">
                  <input
                    type="radio"
                    name="bucket"
                    value={bucket}
                    checked={choice === bucket}
                    onChange={() => setChoice(bucket)}
                  />
                  <span>{bucket}</span>
                </label>
              ))}
            </fieldset>
            <button className="button" type="submit" disabled={!choice || pending}>
              {pending ? 'Locking in…' : 'Lock in prediction'}
            </button>
          </form>
        )}
        {error && (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}
