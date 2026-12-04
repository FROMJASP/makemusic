//! Aanrakingen uit het venster van een AU (docs/automation-modes.md), zonder venster: AUDelay laden en doen alsof zijn
//! venster een knop vastpakt, beweegt en loslaat. De host moet begin, waarde en eind melden, en een waarde zonder
//! gebaar (de plug-in die iets terugmeldt) niet.
//!
//! cargo run -p ohmydaw-plugins --example au_gesture   (alleen op de Mac)

#[cfg(target_os = "macos")]
fn main() {
    use ohmydaw_plugins::auhost::Inst;
    use ohmydaw_plugins::proto::{GESTURE_BEGIN, GESTURE_END, GESTURE_MOVE};
    let list = ohmydaw_plugins::auhost::scan();
    let p = list.iter().find(|p| p.name == "AUDelay").expect("AUDelay niet gevonden");
    let (inst, _proc, _) = Inst::load(&p.id, 48000, 512, None, None).expect("laadt niet");
    let id = inst.params().first().expect("geen parameters").id;
    // Een waarde zonder gebaar: niets melden.
    inst.pretend_gesture(id, GESTURE_MOVE, 0.9);
    Inst::spin(0.2);
    let stray = inst.take_gestures();
    // Vastpakken, twee keer bewegen, loslaten.
    inst.pretend_gesture(id, GESTURE_BEGIN, 0.0);
    Inst::spin(0.1);
    inst.pretend_gesture(id, GESTURE_MOVE, 0.3);
    Inst::spin(0.1);
    inst.pretend_gesture(id, GESTURE_MOVE, 0.6);
    Inst::spin(0.1);
    inst.pretend_gesture(id, GESTURE_END, 0.0);
    Inst::spin(0.2);
    let got = inst.take_gestures();
    println!("zonder gebaar: {stray:?}");
    println!("met gebaar: {got:?}");
    let phases: Vec<u8> = got.iter().map(|g| g.2).collect();
    let ok = stray.is_empty()
        && phases.first() == Some(&GESTURE_BEGIN)
        && phases.last() == Some(&GESTURE_END)
        && got.iter().filter(|g| g.2 == GESTURE_MOVE).any(|g| (g.1 - 0.6).abs() < 0.01)
        && (got[0].1 - 0.9).abs() < 0.01;
    println!("{}", if ok { "alles goed" } else { "FOUT" });
    std::process::exit(if ok { 0 } else { 1 });
}

#[cfg(not(target_os = "macos"))]
fn main() {}
