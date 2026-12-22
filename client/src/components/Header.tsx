import { Link } from 'react-router-dom';
import { useAuth } from '../auth';
import type { WicketAlerts } from '../notifications';

export function Header({ alerts }: { alerts?: WicketAlerts }) {
  const { session, logout } = useAuth();
  return (
    <header className="header">
      <Link to="/" className="brand">
        Krikbuzz<span>Live</span>
      </Link>
      <div className="header__actions">
        {alerts?.supported && (
          <button
            type="button"
            className="button button--ghost"
            aria-pressed={alerts.enabled}
            onClick={() => void alerts.toggle()}
            title={
              alerts.blocked ? 'Notifications are blocked in your browser settings' : undefined
            }
          >
            {alerts.enabled ? 'Wicket alerts on' : 'Wicket alerts'}
          </button>
        )}
        {session ? (
          <>
            <span className="header__user">{session.user.name}</span>
            <button type="button" className="button button--ghost" onClick={logout}>
              Sign out
            </button>
          </>
        ) : (
          <Link to="/login" className="button button--ghost">
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
