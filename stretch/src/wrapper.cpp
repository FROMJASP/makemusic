// C-schil om Signalsmith Stretch (vendor/, MIT). Kanalen los (planair), geen interleaving.
// Een vaste seed: met meer dan 2x vertragen gebruikt het algoritme toeval, en de motor en de
// export moeten tot op het bitje hetzelfde rekenen.
#include <signalsmith-stretch.h>
#include <cstddef>

struct omd_stretch {
    signalsmith::stretch::SignalsmithStretch<float> s;
    int channels;
    omd_stretch() : s(1L), channels(1) {}
};

extern "C" {

omd_stretch *omd_stretch_new(int channels, float sample_rate, int cheaper) {
    auto *h = new omd_stretch();
    h->channels = channels;
    if (cheaper) h->s.presetCheaper(channels, sample_rate, false);
    else h->s.presetDefault(channels, sample_rate, false);
    return h;
}

void omd_stretch_free(omd_stretch *h) { delete h; }

int omd_stretch_input_latency(omd_stretch *h) { return h->s.inputLatency(); }
int omd_stretch_output_latency(omd_stretch *h) { return h->s.outputLatency(); }
int omd_stretch_block(omd_stretch *h) { return h->s.blockSamples(); }
int omd_stretch_interval(omd_stretch *h) { return h->s.intervalSamples(); }

void omd_stretch_seek(omd_stretch *h, const float *const *input, int frames, double rate) {
    h->s.seek(input, frames, rate);
}

void omd_stretch_process(omd_stretch *h, const float *const *input, int in_frames, float *const *output, int out_frames) {
    h->s.process(input, in_frames, output, out_frames);
}

}
