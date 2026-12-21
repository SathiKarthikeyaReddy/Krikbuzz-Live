import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { describeError } from '../errors';
import { useVoiceInput, voiceSupported } from '../speech';
import { SignInPrompt } from './SignInPrompt';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'Who has taken the most wickets?',
];

interface Exchange {
  question: string;
  answer: string;
}

export function AskMatch({ matchId }: { matchId: string }) {
  const { session, logout } = useAuth();
  const [question, setQuestion] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const ask = async (text: string) => {
    if (!session || !text.trim() || pending) return;
    setPending(true);
    setError(null);
    try {
      const answer = await api.ask(matchId, session.token, text.trim());
      setExchanges((current) => [{ question: text.trim(), answer }, ...current]);
      setQuestion('');
    } catch (err) {
      setError(describeError(err, logout));
    } finally {
      setPending(false);
    }
  };

  const voice = useVoiceInput((transcript) => void ask(transcript));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(question);
  };

  if (!session) return <SignInPrompt action="ask the match a question" />;

  return (
    <div className="stack">
      <form className="composer" onSubmit={submit}>
        <label htmlFor="ask-question" className="sr-only">
          Your question about the match
        </label>
        <input
          id="ask-question"
          value={question}
          maxLength={300}
          autoComplete="off"
          placeholder="Ask about this match"
          onChange={(event) => setQuestion(event.target.value)}
        />
        {voiceSupported && (
          <button
            className="button button--ghost"
            type="button"
            onClick={voice.start}
            aria-pressed={voice.listening}
            disabled={pending}
          >
            {voice.listening ? 'Listening…' : 'Speak'}
          </button>
        )}
        <button className="button" type="submit" disabled={pending || !question.trim()}>
          {pending ? 'Asking…' : 'Ask'}
        </button>
      </form>
      <ul className="chips" aria-label="Suggested questions">
        {SUGGESTIONS.map((suggestion) => (
          <li key={suggestion}>
            <button
              className="chip"
              type="button"
              disabled={pending}
              onClick={() => void ask(suggestion)}
            >
              {suggestion}
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      <div aria-live="polite" className="stack">
        {exchanges.length === 0 && !pending && (
          <p className="empty">Answers use only this match's recorded data.</p>
        )}
        {exchanges.map((exchange, index) => (
          <article className="card" key={exchanges.length - index}>
            <p className="muted">{exchange.question}</p>
            <p>{exchange.answer}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
