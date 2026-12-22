import { render } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../auth';
import type { Session } from '../api';

export const FAN: Session = {
  token: 'token',
  user: { id: 'u1', email: 'fan@test.local', name: 'Fan One', role: 'fan' },
};

export const ADMIN: Session = {
  token: 'admin-token',
  user: { id: 'a1', email: 'admin@test.local', name: 'Admin', role: 'admin' },
};

function Providers({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <AuthProvider>{children}</AuthProvider>
    </MemoryRouter>
  );
}

/** Renders inside the router and auth provider, optionally already signed in. */
export function renderWithApp(ui: ReactElement, session: Session | null = null) {
  localStorage.clear();
  if (session) localStorage.setItem('krikbuzz.session', JSON.stringify(session));
  return render(ui, { wrapper: Providers });
}

export function jsonResponse(status: number, body: unknown, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}
