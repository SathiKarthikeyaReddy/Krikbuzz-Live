import { Link } from 'react-router-dom';

export function SignInPrompt({ action }: { action: string }) {
  return (
    <p className="notice">
      <Link to="/login">Sign in</Link> or <Link to="/signup">create an account</Link> to {action}.
    </p>
  );
}
