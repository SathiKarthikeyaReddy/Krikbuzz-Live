import { describe, expect, it } from 'vitest';
import { REPLAY_PAGE_SIZE, Subscriber, type Frame } from './subscriber.js';

const frame = (seq: number): Frame => ({ seq, payload: String(seq) });

/** A fake database of frames 1..stored whose reads can be held back by the test. */
function setup(since: number, stored: number) {
  const sent: number[] = [];
  const db: Frame[] = Array.from({ length: stored }, (_, i) => frame(i + 1));
  const gates: Array<() => void> = [];
  let hold = false;
  const subscriber = new Subscriber(since, {
    send: (payload) => sent.push(Number(payload)),
    fetchAfter: async (seq) => {
      const page = db.filter((f) => f.seq > seq).slice(0, REPLAY_PAGE_SIZE);
      if (hold) await new Promise<void>((resolve) => gates.push(resolve));
      return page;
    },
    onError: (err) => {
      throw err;
    },
  });
  return {
    sent,
    db,
    subscriber,
    holdReads: () => (hold = true),
    releaseReads: () => {
      hold = false;
      gates.splice(0).forEach((open) => open());
    },
  };
}

describe('Subscriber', () => {
  it('replays missed frames in order, then goes live', async () => {
    const t = setup(3, 6);
    await t.subscriber.start();
    t.subscriber.onLive(frame(7));
    expect(t.sent).toEqual([4, 5, 6, 7]);
  });

  it('delivers a live frame that arrives during replay exactly once', async () => {
    const t = setup(0, 3);
    t.holdReads();
    const started = t.subscriber.start();
    // Ball 4 is stored and published while the replay read (which saw 1..3) is in flight.
    t.db.push(frame(4));
    t.subscriber.onLive(frame(4));
    t.releaseReads();
    await started;
    expect(t.sent).toEqual([1, 2, 3, 4]);
  });

  it('drops frames it already sent', async () => {
    const t = setup(0, 2);
    t.holdReads();
    const started = t.subscriber.start();
    t.subscriber.onLive(frame(2));
    t.releaseReads();
    await started;
    t.subscriber.onLive(frame(2));
    t.subscriber.onLive(frame(3));
    expect(t.sent).toEqual([1, 2, 3]);
  });

  it('pages through more than one replay page', async () => {
    const t = setup(0, REPLAY_PAGE_SIZE * 2 + 5);
    await t.subscriber.start();
    expect(t.sent).toHaveLength(REPLAY_PAGE_SIZE * 2 + 5);
    expect(t.sent).toEqual([...t.sent].sort((a, b) => a - b));
  });

  it('re-reads the database when a live frame skips a seq', async () => {
    const t = setup(0, 2);
    await t.subscriber.start();
    t.db.push(frame(3), frame(4));
    t.subscriber.onLive(frame(4));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(t.sent).toEqual([1, 2, 3, 4]);
  });
});
