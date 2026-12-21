import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { describeError } from '../errors';

const BALLS_PER_CLICK = 6;

/** Admin only: bowls extra balls on top of the simulator, to demonstrate wickets and over changes. */
export function AdminControl({ matchId }: { matchId: string }) {
  const { session, logout } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (session?.user.role !== 'admin') return null;

  const simulate = async () => {
    setPending(true);
    setError(null);
    try {
      await api.simulate(matchId, session.token, BALLS_PER_CLICK);
    } catch (err) {
      setError(describeError(err, logout));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="card admin" aria-label="Admin controls">
      <button className="button" type="button" onClick={simulate} disabled={pending}>
        {pending ? 'Bowling…' : `Simulate ${BALLS_PER_CLICK} balls`}
      </button>
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
