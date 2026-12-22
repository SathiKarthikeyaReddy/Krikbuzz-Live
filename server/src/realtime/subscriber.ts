/** A serialised ball message. The payload is built once and shared by every fan. */
export interface Frame {
  seq: number;
  payload: string;
}

export const REPLAY_PAGE_SIZE = 500;

export interface SubscriberOptions {
  send: (payload: string) => void;
  /** Returns up to REPLAY_PAGE_SIZE frames with seq greater than `seq`, oldest first. */
  fetchAfter: (seq: number) => Promise<Frame[]>;
  onError: (err: unknown) => void;
}

/**
 * One connected fan. It delivers every frame exactly once and in seq order.
 *
 * While catching up from the database, frames arriving from the live feed are
 * buffered. When the replay runs dry, buffered frames that are newer than the
 * last sent seq are flushed in order and the subscriber switches to live. If a
 * live frame ever skips a seq, it catches up from the database again.
 */
export class Subscriber {
  private lastSeq: number;
  private catchingUp = true;
  private buffer: Frame[] = [];

  constructor(
    since: number,
    private readonly options: SubscriberOptions,
  ) {
    this.lastSeq = since;
  }

  /** Replays everything after `since`, then goes live. Frames offered meanwhile are buffered. */
  start(): Promise<void> {
    return this.catchUp();
  }

  onLive(frame: Frame): void {
    if (this.catchingUp) {
      this.buffer.push(frame);
      return;
    }
    if (frame.seq <= this.lastSeq) return;
    if (frame.seq === this.lastSeq + 1) {
      this.emit(frame);
      return;
    }
    this.buffer.push(frame);
    this.catchingUp = true;
    this.catchUp().catch(this.options.onError);
  }

  /** Events carry no seq, so they are sent at once instead of being ordered with the balls. */
  onEvent(payload: string): void {
    this.options.send(payload);
  }

  private async catchUp(): Promise<void> {
    for (;;) {
      let page: Frame[];
      do {
        page = await this.options.fetchAfter(this.lastSeq);
        for (const frame of page) this.emit(frame);
      } while (page.length === REPLAY_PAGE_SIZE);

      const bySeq = new Map(this.buffer.filter((f) => f.seq > this.lastSeq).map((f) => [f.seq, f]));
      const pending = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
      this.buffer = [];
      if (pending.some((f, i) => f.seq !== this.lastSeq + 1 + i)) {
        // A seq is missing between the replay and the live frames: read it from the database.
        this.buffer = pending;
        continue;
      }
      for (const frame of pending) this.emit(frame);
      this.catchingUp = false;
      return;
    }
  }

  private emit(frame: Frame): void {
    this.options.send(frame.payload);
    this.lastSeq = frame.seq;
  }
}
