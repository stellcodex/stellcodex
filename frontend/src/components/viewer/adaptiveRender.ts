/** Event-driven quality scheduler; never starts a server render or a frame loop. */
export type AdaptivePhase = "fast" | "settling" | "studio" | "paused";

type Timer = ReturnType<typeof setTimeout>;
type Options = {
  onPhase: (phase: AdaptivePhase) => void;
  delayMs?: number;
  schedule?: (callback: () => void, delayMs: number) => Timer;
  cancel?: (timer: Timer) => void;
};

export function createAdaptiveRenderController({
  onPhase,
  delayMs = 1000,
  schedule = setTimeout,
  cancel = clearTimeout,
}: Options) {
  let enabled = false;
  let visible = true;
  let interacting = false;
  let phase: AdaptivePhase = "fast";
  let timer: Timer | null = null;
  let generation = 0;
  let disposed = false;

  const publish = (next: AdaptivePhase) => {
    if (disposed || phase === next) return;
    phase = next;
    onPhase(next);
  };
  const clear = () => {
    generation++;
    if (timer !== null) cancel(timer);
    timer = null;
  };
  const settle = () => {
    clear();
    if (disposed || !enabled || !visible || interacting) return;
    publish("settling");
    const version = generation;
    timer = schedule(() => {
      if (disposed || generation !== version || !enabled || !visible || interacting) return;
      timer = null;
      publish("studio");
    }, delayMs);
  };
  return {
    setEnabled(value: boolean) {
      if (disposed || enabled === value) return;
      enabled = value;
      interacting = false;
      clear();
      if (enabled && visible) settle();
      else publish(visible ? "fast" : "paused");
    },
    start() {
      if (disposed || !enabled || !visible) return;
      interacting = true;
      clear();
      publish("fast");
    },
    change() {
      if (disposed || !enabled || !visible) return;
      if (interacting) {
        clear();
        publish("fast");
      } else settle();
    },
    end() {
      if (disposed || !enabled || !visible) return;
      interacting = false;
      settle();
    },
    setVisible(value: boolean) {
      if (disposed || visible === value) return;
      visible = value;
      interacting = false;
      clear();
      if (!visible) publish("paused");
      else if (enabled) settle();
      else publish("fast");
    },
    dispose() {
      clear();
      disposed = true;
      enabled = false;
    },
  };
}

/** Pixel budgets protect high-DPI phones and large desktop viewports. */
export function adaptiveDpr(width: number, height: number, nativeDpr: number, studio: boolean) {
  const pixels = Math.max(1, width * height);
  const native = Number.isFinite(nativeDpr) && nativeDpr > 0 ? nativeDpr : 1;
  const budget = studio ? 3_000_000 : 900_000;
  const requested = studio ? Math.min(1.75, Math.max(1, native * 1.25)) : Math.min(1, Math.max(0.5, native * 0.75));
  const bound = Math.min(requested, Math.sqrt(budget / pixels));
  return Math.max(0.01, Math.floor(bound * 100) / 100);
}
