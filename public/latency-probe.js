// Meet mee met de klok van de geluidscontext. Elke ronde van 128 samples meldt
// hij hoe hard het was en op welk moment dat was, en die tijd komt uit dezelfde
// klok als waarmee we het tikje inplannen. Dat is de enige manier om de
// rondgang te meten zonder je eigen vertraging mee te wegen.
class LatencyProbe extends AudioWorkletProcessor {
  constructor() {
    super();
    this.armed = false;
    this.port.onmessage = (e) => {
      if (e.data === "start") this.armed = true;
      if (e.data === "stop") this.armed = false;
    };
  }

  process(inputs) {
    if (!this.armed) return true;
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;

    let peak = 0;
    for (let i = 0; i < channel.length; i++) {
      const v = channel[i] < 0 ? -channel[i] : channel[i];
      if (v > peak) peak = v;
    }
    this.port.postMessage({ t: currentTime, peak });
    return true;
  }
}

registerProcessor("latency-probe", LatencyProbe);
