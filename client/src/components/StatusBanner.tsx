import type { ConnectionStatus } from '../useMatchSocket';

const MESSAGES: Record<Exclude<ConnectionStatus, 'live'>, string> = {
  connecting: 'Connecting to the live feed…',
  reconnecting: 'Connection lost. Reconnecting, and any missed balls will fill in.',
};

export function StatusBanner({ status }: { status: ConnectionStatus }) {
  return (
    <div role="status" className={status === 'live' ? 'banner banner--live' : 'banner'}>
      {status === 'live' ? <span className="live-dot">Live</span> : MESSAGES[status]}
    </div>
  );
}
