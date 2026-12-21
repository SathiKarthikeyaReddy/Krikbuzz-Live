import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAN, jsonResponse, renderWithApp } from '../testing/render';
import { AuthPage } from './AuthPage';

afterEach(() => vi.unstubAllGlobals());

describe('AuthPage', () => {
  it('signs in and stores the session', async () => {
    const fetchMock = vi.fn(async (_url: string) => jsonResponse(200, FAN));
    vi.stubGlobal('fetch', fetchMock);
    renderWithApp(<AuthPage mode="login" />);
    await userEvent.type(screen.getByLabelText('Email'), 'fan@test.local');
    await userEvent.type(screen.getByLabelText('Password'), 'fan-password-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await vi.waitFor(() => expect(localStorage.getItem('krikbuzz.session')).not.toBeNull());
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/auth/login');
  });

  it('shows wrong credentials without signing out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(401, {
          error: { code: 'invalid_credentials', message: 'Wrong email or password' },
        }),
      ),
    );
    renderWithApp(<AuthPage mode="login" />);
    await userEvent.type(screen.getByLabelText('Email'), 'fan@test.local');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password');
  });

  it('asks for a display name when signing up', () => {
    renderWithApp(<AuthPage mode="signup" />);
    expect(screen.getByLabelText('Display name')).toBeRequired();
    expect(screen.getByLabelText('Password')).toHaveAttribute('minlength', '8');
  });
});
