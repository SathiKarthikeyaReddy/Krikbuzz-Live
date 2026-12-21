import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { describeError } from '../errors';
import { Header } from '../components/Header';

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { session, login, signup, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const isSignup = mode === 'signup';

  if (session) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      if (isSignup) await signup({ name, email, password });
      else await login({ email, password });
      navigate('/', { replace: true });
    } catch (err) {
      setError(describeError(err, logout));
      setPending(false);
    }
  };

  return (
    <>
      <Header />
      <main className="main main--narrow">
        <form className="card form" onSubmit={submit}>
          <h1>{isSignup ? 'Create your account' : 'Welcome back'}</h1>
          {isSignup && (
            <div className="field">
              <label htmlFor="name">Display name</label>
              <input
                id="name"
                value={name}
                maxLength={50}
                autoComplete="nickname"
                required
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              autoComplete="email"
              required
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              value={password}
              minLength={isSignup ? 8 : undefined}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              aria-describedby={isSignup ? 'password-hint' : undefined}
              required
              onChange={(event) => setPassword(event.target.value)}
            />
            {isSignup && (
              <p id="password-hint" className="muted">
                At least 8 characters.
              </p>
            )}
          </div>
          {error && (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          )}
          <button className="button" type="submit" disabled={pending}>
            {pending ? 'Please wait…' : isSignup ? 'Sign up' : 'Sign in'}
          </button>
          <p className="muted">
            {isSignup ? (
              <>
                Already have an account? <Link to="/login">Sign in</Link>
              </>
            ) : (
              <>
                New here? <Link to="/signup">Create an account</Link>
              </>
            )}
          </p>
        </form>
      </main>
    </>
  );
}
