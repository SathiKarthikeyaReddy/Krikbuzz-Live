import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { describeError } from '../errors';
import type { ChatMessage } from '../types';
import { SignInPrompt } from './SignInPrompt';

const MAX_LENGTH = 280;

interface Props {
  matchId: string;
  messages: ChatMessage[];
}

export function Chat({ matchId, messages }: Props) {
  const { session, logout } = useAuth();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const log = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages.length]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!session || !text.trim()) return;
    setPending(true);
    setError(null);
    try {
      await api.sendChat(matchId, session.token, text);
      setText('');
    } catch (err) {
      setError(describeError(err, logout));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="chat">
      {messages.length === 0 ? (
        <p className="empty">No messages yet. Say something about the match.</p>
      ) : (
        <ol className="chat__log" ref={log} role="log" aria-label="Fan chat" tabIndex={0}>
          {messages.map((message) => (
            <li key={message.id} className={message.userId === session?.user.id ? 'mine' : ''}>
              <span className="chat__name">{message.userName}</span>
              <span>{message.text}</span>
            </li>
          ))}
        </ol>
      )}
      {session ? (
        <form className="composer" onSubmit={submit}>
          <label htmlFor="chat-text" className="sr-only">
            Message
          </label>
          <input
            id="chat-text"
            value={text}
            maxLength={MAX_LENGTH}
            autoComplete="off"
            placeholder="Message the room"
            onChange={(event) => setText(event.target.value)}
          />
          <button className="button" type="submit" disabled={pending || !text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <SignInPrompt action="join the chat" />
      )}
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
