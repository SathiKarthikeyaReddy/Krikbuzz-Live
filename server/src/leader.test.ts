import { describe, expect, it, vi } from 'vitest';
import { Leadership, type Acquire, type Lease } from './leader.js';

function fakeLease() {
  let lose!: () => void;
  const lost = new Promise<void>((resolve) => (lose = resolve));
  const lease: Lease = { lost, release: vi.fn(async () => undefined) };
  return { lease, lose };
}

describe('Leadership', () => {
  it('elects this instance when the lock is free and demotes it when the lease is lost', async () => {
    const { lease, lose } = fakeLease();
    const onElected = vi.fn();
    const onDemoted = vi.fn(async () => undefined);
    const acquire = vi.fn<Acquire>().mockResolvedValueOnce(lease).mockResolvedValue(undefined);
    const leadership = new Leadership(acquire, onElected, onDemoted, 10);
    leadership.start();
    await vi.waitFor(() => expect(onElected).toHaveBeenCalledTimes(1));
    expect(onDemoted).not.toHaveBeenCalled();
    lose();
    await vi.waitFor(() => expect(onDemoted).toHaveBeenCalledTimes(1));
    await leadership.stop();
    expect(lease.release).not.toHaveBeenCalled();
  });

  it('keeps polling as a follower and takes over once the lock frees up', async () => {
    const { lease } = fakeLease();
    const acquire = vi
      .fn<Acquire>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('connection refused'))
      .mockResolvedValue(lease);
    const onElected = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const leadership = new Leadership(acquire, onElected, async () => undefined, 10);
    leadership.start();
    await vi.waitFor(() => expect(onElected).toHaveBeenCalledTimes(1));
    expect(acquire).toHaveBeenCalledTimes(3);
    await leadership.stop();
    vi.restoreAllMocks();
  });

  it('releases the lease and demotes once on stop, without electing again', async () => {
    const { lease } = fakeLease();
    const onElected = vi.fn();
    const onDemoted = vi.fn(async () => undefined);
    const leadership = new Leadership(async () => lease, onElected, onDemoted, 10);
    leadership.start();
    await vi.waitFor(() => expect(onElected).toHaveBeenCalled());
    await leadership.stop();
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(lease.release).toHaveBeenCalledTimes(1);
    expect(onDemoted).toHaveBeenCalledTimes(1);
    expect(onElected).toHaveBeenCalledTimes(1);
  });
});
