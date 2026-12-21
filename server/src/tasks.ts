/** Tracks fire-and-forget work so shutdown and tests can wait for it to finish. */
export class TaskTracker {
  private readonly pending = new Set<Promise<void>>();

  /** Runs `task` in the background. A failure is logged and never reaches the caller. */
  run(label: string, task: () => Promise<void>): void {
    const promise = task()
      .catch((err: unknown) => console.error(`${label} failed:`, err))
      .finally(() => this.pending.delete(promise));
    this.pending.add(promise);
  }

  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }
}
