//! Meetlat voor Ableton Link (docs/link.md): twee processen op dezelfde computer.
//!
//! Het tweede proces (`peer`) is een gewone Link-deelnemer, zoals een andere app: hij zet
//! het tempo, geeft elke seconde door wanneer volgens hem een bepaalde tel valt, en verzet
//! halverwege het tempo. Het eerste proces laat een nagebootste motor (`Simulated`, met de
//! rekenthread en een uitgang met vertraging) de klik spelen en Link volgen, zoekt in het
//! geluid waar elke tik valt en vergelijkt dat met de tellen van de sessie.
//!
//!   cargo run --release -p ohmydaw-engine --example link_sync [-- <seconden> <buffer> <uitgang ms>]
//!   (DRIFT_PPM=<n>: de kaart loopt zoveel miljoenste trager dan de klok van de computer)
//!
//! Meldt: hoe ver de twee processen het oneens zijn over wanneer een tel valt, en hoe ver
//! de tikken van de motor naast de tellen van Link vallen (gemiddeld, 99% en het meeste),
//! ook rond de tempowissel.

use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use ohmydaw_engine::arrange::Arrangement;
use ohmydaw_engine::engine::Simulated;
use ohmydaw_engine::link;
use ohmydaw_engine::tempo::TempoMap;
use rusty_link::SessionState;

const QUANTUM: f64 = 4.0;

fn peer(bpm: f64, seconds: f64, change: f64) {
    link::set(true, true);
    let l = link::session();
    let mut st = SessionState::new();
    l.capture_app_session_state(&mut st);
    st.set_tempo(bpm, l.clock_micros());
    l.commit_app_session_state(&st);
    let begin = Instant::now();
    let mut changed = false;
    let out = std::io::stdout();
    while begin.elapsed().as_secs_f64() < seconds {
        std::thread::sleep(Duration::from_millis(250));
        l.capture_app_session_state(&mut st);
        if !changed && begin.elapsed().as_secs_f64() > change {
            changed = true;
            st.set_tempo(bpm * 1.07, l.clock_micros());
            l.commit_app_session_state(&st);
            l.capture_app_session_state(&mut st);
        }
        // Een tel een paar tellen vooruit, en wanneer die volgens deze deelnemer valt.
        let k = st.beat_at_time(l.clock_micros(), QUANTUM).floor() + 4.0;
        let mut o = out.lock();
        let _ = writeln!(o, "{} {} {} {}", k, st.time_at_beat(k, QUANTUM), st.tempo(), l.num_peers());
        let _ = o.flush();
    }
}

fn wrap_phase(p: f64) -> f64 {
    if p > QUANTUM / 2.0 { p - QUANTUM } else { p }
}

fn stats(v: &mut [f64]) -> (f64, f64, f64) {
    if v.is_empty() {
        return (f64::NAN, f64::NAN, f64::NAN);
    }
    let mean = v.iter().sum::<f64>() / v.len() as f64;
    v.sort_by(|a, b| a.abs().partial_cmp(&b.abs()).unwrap());
    (mean, v[v.len() * 99 / 100].abs(), v[v.len() - 1].abs())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) == Some("peer") {
        let p = |i: usize, d: f64| args.get(i).and_then(|s| s.parse().ok()).unwrap_or(d);
        peer(p(2, 120.0), p(3, 30.0), p(4, 15.0));
        return;
    }
    let p = |i: usize, d: f64| args.get(i).and_then(|s| s.parse::<f64>().ok()).unwrap_or(d);
    let seconds = p(1, 30.0);
    let buf = p(2, 128.0) as usize;
    let lat_ms = p(3, 5.0);
    let sr = 48000u32;
    let bpm = 117.0;
    let change = seconds / 2.0;

    let mut child = Command::new(std::env::current_exe().unwrap())
        .args(["peer", &bpm.to_string(), &(seconds + 6.0).to_string(), &(change + 3.0).to_string()])
        .stdout(Stdio::piped())
        .spawn()
        .expect("tweede proces");
    let lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let (tx, rx) = std::sync::mpsc::channel::<(f64, i64, f64, u64)>();
    std::thread::spawn(move || {
        for line in lines.map_while(Result::ok) {
            let v: Vec<f64> = line.split(' ').filter_map(|x| x.parse().ok()).collect();
            if v.len() == 4 {
                let _ = tx.send((v[0], v[1] as i64, v[2], v[3] as u64));
            }
        }
    });

    link::set(true, true);
    let l = link::session();
    // Wachten tot de twee elkaar zien.
    let t0 = Instant::now();
    while l.num_peers() == 0 {
        assert!(t0.elapsed() < Duration::from_secs(10), "de andere deelnemer is niet gevonden");
        std::thread::sleep(Duration::from_millis(20));
    }
    std::thread::sleep(Duration::from_millis(500));
    let found = t0.elapsed();
    let mut st = SessionState::new();
    l.capture_app_session_state(&mut st);
    let mut tempo = st.tempo();
    println!("gevonden na {:.0} ms, tempo van de sessie {:.2}", found.as_secs_f64() * 1000.0, tempo);

    let mut sim = Simulated::start(sr, Arrangement::empty(), TempoMap::new(tempo, 4, 4), vec![], true);
    sim.out_latency_us = (lat_ms * 1000.0) as i64;
    sim.set_click(true);
    sim.play_from(0);

    // Een kaart loopt nooit precies op de klok van de computer: DRIFT_PPM=<n> laat de
    // nagebootste kaart zoveel miljoenste trager (of met een min sneller) lopen.
    let ppm: f64 = std::env::var("DRIFT_PPM").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0);
    let period = Duration::from_secs_f64(buf as f64 / sr as f64 * (1.0 + ppm / 1e6));
    let _rt = ohmydaw_engine::rt::promote(period, period / 2);
    let n = (sr as f64 * seconds) as usize / buf;
    let (mut lb, mut rb) = (vec![0f32; buf], vec![0f32; buf]);
    let begin = Instant::now();
    let mut quiet = usize::MAX / 2;
    let (mut errs, mut errs_change) = (vec![], vec![]);
    let mut first_phase = f64::NAN;
    let mut peer_diff = vec![];
    let mut first_tick: Option<f64> = None;
    let mut changed_at: Option<f64> = None;
    let mut last_poll = Instant::now();
    for k in 0..n {
        let at = begin + period * k as u32;
        while Instant::now() < at {
            if at.saturating_duration_since(Instant::now()) > Duration::from_micros(300) {
                std::thread::sleep(Duration::from_micros(100));
            } else {
                std::hint::spin_loop();
            }
        }
        // Wanneer het eerste monster van deze buffer klinkt: zoals de motor het ziet.
        let heard = l.clock_micros() + sim.out_latency_us;
        sim.callback(&mut lb, &mut rb);
        for (i, x) in lb.iter().enumerate() {
            if x.abs() > 0.02 {
                if quiet > sr as usize / 20 {
                    // Een tik: waar valt hij in de sessie?
                    let t = heard + (i as f64 * 1e6 / sr as f64) as i64;
                    l.capture_app_session_state(&mut st);
                    let beat = st.beat_at_time(t, QUANTUM);
                    let off_ms = (beat - beat.round()) * 60.0 / st.tempo() * 1000.0;
                    let since = begin.elapsed().as_secs_f64();
                    if first_tick.is_none() {
                        // De eerste tik is maat 1, tel 1 van het stuk: hij hoort op phase 0 van Link.
                        first_tick = Some(since);
                        first_phase = wrap_phase(st.phase_at_time(t, QUANTUM));
                    }
                    if since > 1.0 {
                        match changed_at {
                            Some(c) if since - c < 2.0 => {
                                if std::env::var_os("DEBUG").is_some() {
                                    println!("  tik {since:.3} s: {off_ms:+.3} ms, tel {beat:.3}");
                                }
                                errs_change.push(off_ms)
                            }
                            _ => errs.push(off_ms),
                        }
                    }
                }
                quiet = 0;
            } else {
                quiet += 1;
            }
        }
        // Het scherm: elke 50 ms het tempo van de sessie lezen en zo nodig doorgeven.
        if last_poll.elapsed() > Duration::from_millis(50) {
            last_poll = Instant::now();
            let s = link::status();
            if (s.bpm - tempo).abs() > 1e-6 {
                tempo = s.bpm;
                sim.set_tempo_live(TempoMap::new(tempo, 4, 4));
                changed_at = Some(begin.elapsed().as_secs_f64());
                println!("tempo naar {:.2} na {:.1} s", tempo, begin.elapsed().as_secs_f64());
            }
            while let Ok((beat, us, peer_bpm, _)) = rx.try_recv() {
                l.capture_app_session_state(&mut st);
                // Een tel die de ander voorspelde voor de tempowissel klopt daarna niet meer.
                let fresh = changed_at.is_none_or(|c| begin.elapsed().as_secs_f64() - c > 3.0);
                if fresh && (peer_bpm - st.tempo()).abs() < 1e-6 {
                    peer_diff.push((st.time_at_beat(beat, QUANTUM) - us) as f64 / 1000.0);
                }
            }
        }
    }
    let _ = child.kill();
    let s = link::status();
    let (pm, p99, pmax) = stats(&mut peer_diff);
    println!("twee processen: {} vergelijkingen, gemiddeld {:.3} ms, 99% {:.3} ms, meeste {:.3} ms", peer_diff.len(), pm, p99, pmax);
    let ticks = errs.len();
    let (m, e99, emax) = stats(&mut errs);
    println!("tikken van de motor tegen de tellen van Link (uitgang {lat_ms} ms, buffer {buf}, kaart {ppm:+} ppm): {ticks} tikken, gemiddeld {m:+.3} ms, 99% {e99:.3} ms, meeste {emax:.3} ms");
    let (cm, c99, cmax) = stats(&mut errs_change);
    println!("in de 2 s na de tempowissel: {} tikken, gemiddeld {cm:+.3} ms, 99% {c99:.3} ms, meeste {cmax:.3} ms", errs_change.len());
    println!("eerste tik na {:.0} ms (wachten op de maat), sprongen {}, laatst gemeten afwijking {:+.3} ms", first_tick.unwrap_or(f64::NAN) * 1000.0, s.jumps, s.error_ms);
    println!("eerste tik (maat 1 van het stuk) op phase {first_phase:+.4} tel van Link (0 = op de maat)");
    println!("motor speelde tot monster {}", sim.frame());
}
