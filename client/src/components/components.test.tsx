import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeBall, MATCH } from '../testing/fixtures';
import { ADMIN, FAN, jsonResponse, renderWithApp } from '../testing/render';
import type { ChatMessage, LeaderboardEntry } from '../types';
import { AdminControl } from './AdminControl';
import { AskMatch } from './AskMatch';
import { BallFeed } from './BallFeed';
import { Chat } from './Chat';
import { Leaderboard } from './Leaderboard';
import { PredictionPanel } from './PredictionPanel';
import { Scoreboard } from './Scoreboard';
import { Tabs } from './Tabs';

const errorBody = (code: string, message: string) => ({ error: { code, message } });

/** Answers every request with `response`, except the list of the fan's earlier predictions. */
function stubFetch(response: Response, earlier: unknown[] = []) {
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith('/predictions/mine') ? jsonResponse(200, { predictions: earlier }) : response,
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('Scoreboard', () => {
  it('shows runs, wickets, overs and run rate, and announces the score politely', () => {
    const ball = makeBall(8);
    ball.scoreboard = { ...ball.scoreboard, runs: 54, wickets: 2, overs: '1.2', runRate: 6.5 };
    renderWithApp(<Scoreboard match={MATCH} latest={ball} />);
    expect(screen.getByText('6.50')).toBeInTheDocument();
    expect(screen.getByText('1.2')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Red Lions 54 for 2 after 1.2 overs');
  });

  it('has an empty state before play', () => {
    renderWithApp(<Scoreboard match={MATCH} latest={undefined} />);
    expect(screen.getByText('Waiting for the first ball')).toBeInTheDocument();
  });
});

describe('BallFeed', () => {
  it('lists newest first with commentary and spoken ball outcomes', () => {
    const balls = [makeBall(1), makeBall(2, { wicket: true, commentary: 'Clean bowled!' })];
    renderWithApp(<BallFeed balls={balls} summaries={[]} />);
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Clean bowled!');
    expect(items[0]).toHaveTextContent('wicket');
    expect(items[1]).toHaveTextContent('1 run');
  });

  it('has an empty state and shows the latest innings recap', () => {
    const { rerender } = renderWithApp(<BallFeed balls={[]} summaries={[]} />);
    expect(screen.getByText(/No balls yet/)).toBeInTheDocument();
    rerender(
      <BallFeed
        balls={[]}
        summaries={[
          {
            matchId: 'demo',
            innings: 1,
            summary: 'A solid innings.',
            highlights: ['one', 'two', 'three'],
            createdAt: '2025-01-01T00:00:00Z',
          },
        ]}
      />,
    );
    expect(screen.getByRole('article', { name: 'Innings 1 recap' })).toHaveTextContent('three');
  });
});

describe('Leaderboard', () => {
  const entries: LeaderboardEntry[] = [
    { rank: 1, userId: 'u1', name: 'Fan One', points: 20, scored: 2 },
    { rank: 2, userId: 'u2', name: 'Fan Two', points: 13, scored: 2 },
  ];

  it('marks the signed-in fan', () => {
    renderWithApp(<Leaderboard entries={entries} />, FAN);
    expect(screen.getByRole('table', { name: 'Prediction leaderboard' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Fan One You 20/ })).toHaveAttribute('aria-current');
    expect(screen.getByRole('row', { name: /Fan Two 13/ })).not.toHaveAttribute('aria-current');
  });

  it('has an empty state', () => {
    renderWithApp(<Leaderboard entries={[]} />);
    expect(screen.getByText(/Nobody has scored yet/)).toBeInTheDocument();
  });
});

describe('PredictionPanel', () => {
  const latest = makeBall(8);

  it('asks signed-out fans to sign in', () => {
    renderWithApp(<PredictionPanel match={MATCH} latest={latest} />);
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('sends the open over and shows the locked state', async () => {
    const fetchMock = stubFetch(jsonResponse(201, { prediction: {} }));
    renderWithApp(<PredictionPanel match={MATCH} latest={latest} />, FAN);
    expect(screen.getByRole('heading', { name: /Predict over 3/ })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Open for 4 more balls');

    const submit = screen.getByRole('button', { name: 'Lock in prediction' });
    expect(submit).toBeDisabled();
    await userEvent.click(screen.getByRole('radio', { name: '6-10' }));
    await userEvent.click(submit);

    expect(await screen.findByText(/Locked in: 6-10 runs/)).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
    expect(url).toBe('/api/matches/demo/predictions');
    expect(JSON.parse(init.body as string)).toEqual({ innings: 1, over: 2, bucket: '6-10' });
  });

  it('keeps an earlier pick locked after a refresh', async () => {
    stubFetch(jsonResponse(201, { prediction: {} }), [
      { innings: 1, over: 2, bucket: '11+', points: null },
    ]);
    renderWithApp(<PredictionPanel match={MATCH} latest={latest} />, FAN);
    expect(await screen.findByText(/Locked in: 11\+ runs/)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('shows the server message when the over is already predicted', async () => {
    stubFetch(jsonResponse(409, errorBody('already_predicted', 'You already predicted this over')));
    renderWithApp(<PredictionPanel match={MATCH} latest={latest} />, FAN);
    await userEvent.click(screen.getByRole('radio', { name: '0-5' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('You already predicted this over');
  });

  it('opens a fresh prediction when the next over starts', async () => {
    stubFetch(jsonResponse(201, { prediction: {} }));
    const { rerender } = renderWithApp(<PredictionPanel match={MATCH} latest={latest} />, FAN);
    await userEvent.click(screen.getByRole('radio', { name: '11+' }));
    await userEvent.click(screen.getByRole('button', { name: 'Lock in prediction' }));
    await screen.findByText(/Locked in/);
    rerender(<PredictionPanel match={MATCH} latest={makeBall(13)} />);
    expect(screen.getByRole('heading', { name: /Predict over 4/ })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
  });
});

describe('Chat', () => {
  const messages: ChatMessage[] = [
    {
      id: 1,
      matchId: 'demo',
      userId: 'u2',
      userName: 'Fan Two',
      text: 'What a shot',
      createdAt: '2025-01-01T00:00:00Z',
    },
  ];

  it('renders the log and an empty state', () => {
    const { rerender } = renderWithApp(<Chat matchId="demo" messages={messages} />, FAN);
    expect(screen.getByRole('log', { name: 'Fan chat' })).toHaveTextContent('What a shot');
    rerender(<Chat matchId="demo" messages={[]} />);
    expect(screen.getByText(/No messages yet/)).toBeInTheDocument();
  });

  it('sends a message and clears the box', async () => {
    const fetchMock = stubFetch(jsonResponse(201, { message: messages[0] }));
    renderWithApp(<Chat matchId="demo" messages={[]} />, FAN);
    await userEvent.type(screen.getByLabelText('Message'), 'Come on!');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue(''));
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('explains a moderation rejection and keeps the text', async () => {
    stubFetch(
      jsonResponse(422, errorBody('message_rejected', 'Message rejected: abusive language')),
    );
    renderWithApp(<Chat matchId="demo" messages={[]} />, FAN);
    await userEvent.type(screen.getByLabelText('Message'), 'rude');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('abusive language');
    expect(screen.getByLabelText('Message')).toHaveValue('rude');
  });

  it('tells the fan how long to wait when rate limited', async () => {
    stubFetch(jsonResponse(429, errorBody('rate_limited', 'Too many'), { 'Retry-After': '7' }));
    renderWithApp(<Chat matchId="demo" messages={[]} />, FAN);
    await userEvent.type(screen.getByLabelText('Message'), 'again');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 7s');
  });

  it('signs the fan out when the token is rejected', async () => {
    stubFetch(jsonResponse(401, errorBody('unauthorized', 'Invalid token')));
    renderWithApp(<Chat matchId="demo" messages={[]} />, FAN);
    await userEvent.type(screen.getByLabelText('Message'), 'hello');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(localStorage.getItem('krikbuzz.session')).toBeNull();
  });
});

describe('AskMatch', () => {
  it('answers a suggested question', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { answer: 'A. Batter has 31 runs.' }));
    renderWithApp(<AskMatch matchId="demo" />, FAN);
    await userEvent.click(screen.getByRole('button', { name: 'Who is the top scorer?' }));
    expect(await screen.findByText('A. Batter has 31 runs.')).toBeInTheDocument();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ question: 'Who is the top scorer?' });
  });

  it('shows an error when the assistant is unavailable', async () => {
    stubFetch(jsonResponse(503, errorBody('ai_unavailable', 'The assistant is busy')));
    renderWithApp(<AskMatch matchId="demo" />, FAN);
    await userEvent.type(screen.getByLabelText('Your question about the match'), 'Who won?');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The assistant is busy');
  });

  it('lets signed-out visitors ask, without an Authorization header', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { answer: 'Nobody yet.' }));
    renderWithApp(<AskMatch matchId="demo" />);
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Who is the top scorer?' }));
    expect(await screen.findByText('Nobody yet.')).toBeInTheDocument();
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).not.toHaveProperty('Authorization');
  });
});

describe('AdminControl', () => {
  it('is hidden from fans and signed-out visitors', () => {
    const { container, unmount } = renderWithApp(<AdminControl matchId="demo" />, FAN);
    expect(container).toBeEmptyDOMElement();
    unmount();
    const signedOut = renderWithApp(<AdminControl matchId="demo" />);
    expect(signedOut.container).toBeEmptyDOMElement();
  });

  it('lets an admin bowl extra balls', async () => {
    const fetchMock = stubFetch(jsonResponse(201, { balls: [] }));
    renderWithApp(<AdminControl matchId="demo" />, ADMIN);
    await userEvent.click(screen.getByRole('button', { name: 'Simulate 6 balls' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/matches/demo/simulate');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer admin-token');
  });
});

describe('Tabs', () => {
  function Harness() {
    const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
    return (
      <Tabs
        label="Sections"
        value={value}
        onChange={setValue}
        tabs={[
          { id: 'a', label: 'Alpha', panel: <p>first</p> },
          { id: 'b', label: 'Beta', panel: <p>second</p> },
          { id: 'c', label: 'Gamma', panel: <p>third</p> },
        ]}
      />
    );
  }

  it('moves between tabs with the arrow keys and keeps one tab in the tab order', async () => {
    renderWithApp(<Harness />);
    const alpha = screen.getByRole('tab', { name: 'Alpha' });
    alpha.focus();
    expect(screen.getByRole('tabpanel', { name: 'Alpha' })).toHaveTextContent('first');
    expect(screen.getByRole('tab', { name: 'Beta' })).toHaveAttribute('tabindex', '-1');

    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Beta' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Beta' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Beta' })).toBeVisible();
    expect(screen.queryByRole('tabpanel', { name: 'Alpha' })).not.toBeInTheDocument();

    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Gamma' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Alpha' })).toHaveFocus();
  });
});
