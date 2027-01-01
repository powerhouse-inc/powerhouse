const pageHidden = () => document.visibilityState === "hidden";

/** One request of a poll. It answers how long to wait before the next, or
 * undefined when asking again would get the same answer. */
export type PollRun = (signal: AbortSignal) => Promise<number | undefined>;

/**
 * Runs `run` again and again between `start` and `stop`, one at a time, and
 * only while the page is visible: a hidden page asks nothing, and asks at
 * once when it shows again. `stop` aborts the run in flight.
 */
export class Poller {
  #run: PollRun;
  #controller: AbortController | undefined;
  #timer: { id: ReturnType<typeof setTimeout>; wait: number } | undefined;
  #inFlight = false;
  #frame: number | undefined;

  constructor(run: PollRun) {
    this.#run = run;
  }

  start(): void {
    if (this.#controller) return;
    this.#controller = new AbortController();
    const { signal } = this.#controller;
    document.addEventListener("visibilitychange", this.#onVisibilityChange, {
      signal,
    });
    const navigation = "navigation" in window && window.navigation;
    if (navigation instanceof EventTarget) {
      navigation.addEventListener("navigate", this.#onNavigate, { signal });
    }
    void this.#poll();
  }

  stop(): void {
    this.#controller?.abort();
    this.#controller = undefined;
    this.#inFlight = false;
    this.#cancelScheduled();
  }

  #cancelScheduled(): void {
    clearTimeout(this.#timer?.id);
    this.#timer = undefined;
    if (this.#frame !== undefined) {
      cancelAnimationFrame(this.#frame);
      this.#frame = undefined;
    }
  }

  #schedule(wait: number): void {
    this.#cancelScheduled();
    const id = setTimeout(() => {
      // WebKit keeps timers running while it reloads a visible tab. It
      // resumes frames when the old tab can start requests again.
      this.#frame = requestAnimationFrame(() => {
        this.#frame = undefined;
        void this.#poll();
      });
    }, wait);
    this.#timer = { id, wait };
  }

  #onNavigate = (event: Event): void => {
    if ("navigationType" in event && event.navigationType === "reload") {
      // Firefox can keep painting while a reload interrupts pending reads.
      if (this.#timer) this.#schedule(this.#timer.wait);
    }
  };

  #onVisibilityChange = (): void => {
    if (pageHidden()) this.#cancelScheduled();
    else void this.#poll();
  };

  async #poll(): Promise<void> {
    const controller = this.#controller;
    if (!controller || this.#inFlight || pageHidden()) return;
    this.#cancelScheduled();
    this.#inFlight = true;
    const wait = await this.#run(controller.signal);
    if (controller.signal.aborted) return;
    this.#inFlight = false;
    if (wait === undefined) {
      // Showing the page again would get the same answer.
      this.stop();
    } else if (!pageHidden()) {
      this.#schedule(wait);
    }
  }
}
