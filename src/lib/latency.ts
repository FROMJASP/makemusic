// De rondgang echt meten in plaats van hem aan je geluidskaart te vragen. We
// spelen een tikje uit je uitgang en kijken hoeveel later het weer binnenkomt.
// Dat pakt de hele keten: je kaart, de browser, en alles wat de driver verzwijgt.

/** Eén melding van de meter: hoe hard, en wanneer op de klok van de context. */
export interface Sample {
  t: number;
  peak: number;
}

export interface Attempt {
  /** Wanneer het tikje gepland stond. */
  clickAt: number;
  samples: Sample[];
}

/**
 * Waar het tikje terugkwam. We nemen de ruis van vóór het tikje als bodem en
 * zoeken het eerste moment daarna dat daar duidelijk bovenuit komt. Het eerste,
 * niet het hardste: de aanzet is wat telt, de nagalm komt later.
 */
export function findRoundTrip(attempt: Attempt): number | null {
  const { clickAt, samples } = attempt;
  const before = samples.filter((s) => s.t < clickAt);
  const after = samples.filter((s) => s.t >= clickAt);
  if (before.length < 4 || after.length < 4) return null;

  const floor = before.reduce((n, s) => Math.max(n, s.peak), 0);
  const loudest = after.reduce((n, s) => Math.max(n, s.peak), 0);

  // Komt er niets uit boven de ruis, dan bereikt je uitgang je ingang niet.
  const threshold = Math.max(floor * 6, 0.02);
  if (loudest < threshold) return null;

  const hit = after.find((s) => s.peak >= threshold);
  if (!hit) return null;
  // We zien een ronde van 128 samples in één keer, dus de aanzet ligt ergens
  // binnen die ronde. Het midden gokken scheelt de helft van de scheefheid.
  const quantum = (128 / 48000) * 1000;
  return Math.max(0, Math.round((hit.t - clickAt) * 1000 - quantum / 2));
}

/** Uit een handvol metingen de middelste nemen; die ligt het minst voor gek. */
export function median(values: number[]): number | null {
  const ok = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!ok.length) return null;
  const mid = Math.floor(ok.length / 2);
  return ok.length % 2 ? ok[mid] : Math.round((ok[mid - 1] + ok[mid]) / 2);
}

export interface Measurement {
  ms: number | null;
  /** Wat elke losse poging opleverde, zodat je ziet hoe stabiel het is. */
  tries: (number | null)[];
}

/**
 * Een paar tikjes spelen en terugzoeken. Het tikje is kort en niet hard; je
 * hoort een reeks korte tikken.
 */
export async function measureRoundTrip(
  ctx: AudioContext,
  input: AudioNode,
  rounds = 5,
): Promise<Measurement> {
  await ctx.audioWorklet.addModule("/latency-probe.js");
  const probe = new AudioWorkletNode(ctx, "latency-probe");
  input.connect(probe);

  const samples: Sample[] = [];
  probe.port.onmessage = (e: MessageEvent<Sample>) => samples.push(e.data);
  probe.port.postMessage("start");

  const tries: (number | null)[] = [];
  try {
    for (let round = 0; round < rounds; round++) {
      // Even stil, zodat er een ruisbodem te meten valt.
      await wait(350);
      const clickAt = ctx.currentTime + 0.15;
      const from = samples.length;
      tick(ctx, clickAt);
      await wait(650);
      tries.push(findRoundTrip({ clickAt, samples: samples.slice(Math.max(0, from - 60)) }));
    }
  } finally {
    probe.port.postMessage("stop");
    probe.port.onmessage = null;
    input.disconnect(probe);
    probe.disconnect();
  }

  return { ms: median(tries.filter((v): v is number => v !== null)), tries };
}

/** Een korte, scherpe tik. Kort is belangrijk: daar is de aanzet aan te zien. */
function tick(ctx: AudioContext, at: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 2000;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.25, at + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.012);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.02);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
