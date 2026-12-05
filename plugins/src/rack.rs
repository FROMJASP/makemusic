//! Het gekoppelde rack (docs/rack.md): de vensters van de plug-ins van één spoor naast of onder
//! elkaar, ieder op zijn eigen maat, aan elkaar vast. Hier alleen het rekenwerk (zonder vensters),
//! zodat het te testen is; `host.rs` zet de vensters neer.
//!
//! Alles in fysieke pixels. Een rij (horizontaal) of kolom (verticaal) gaat verder op een nieuwe
//! rij of kolom als hij breder of hoger wordt dan het scherm. De plekken hangen alleen af van de
//! maten en het scherm, niet van waar het rack staat: zo is uit één verschoven venster terug te
//! rekenen waar het begin van het rack moet staan (`origin_from`).

/// De plek van elk venster ten opzichte van het eerste, op volgorde.
pub fn offsets(sizes: &[(u32, u32)], vertical: bool, limit: Option<u32>) -> Vec<(i32, i32)> {
    let limit = limit.filter(|l| *l > 0).map(|l| l as i64).unwrap_or(i64::MAX);
    let mut out = Vec::with_capacity(sizes.len());
    // Langs: de richting van het rack; dwars: de richting waarin een nieuwe rij begint.
    let (mut along, mut across, mut band) = (0i64, 0i64, 0i64);
    for &(w, h) in sizes {
        let (len, thick) = if vertical { (h as i64, w as i64) } else { (w as i64, h as i64) };
        if along > 0 && along + len > limit {
            along = 0;
            across += band;
            band = 0;
        }
        let (x, y) = if vertical { (across, along) } else { (along, across) };
        out.push((x as i32, y as i32));
        along += len;
        band = band.max(thick);
    }
    out
}

/// Waar het begin van het rack moet staan als venster `k` op `pos` staat.
pub fn origin_from(sizes: &[(u32, u32)], vertical: bool, limit: Option<u32>, k: usize, pos: (i32, i32)) -> (i32, i32) {
    let o = offsets(sizes, vertical, limit);
    let (dx, dy) = o.get(k).copied().unwrap_or((0, 0));
    (pos.0 - dx, pos.1 - dy)
}

/// De plekken op het scherm vanaf `origin`.
pub fn place(sizes: &[(u32, u32)], vertical: bool, limit: Option<u32>, origin: (i32, i32)) -> Vec<(i32, i32)> {
    offsets(sizes, vertical, limit).into_iter().map(|(x, y)| (origin.0 + x, origin.1 + y)).collect()
}

/// Of een gemelde plek de plek is die we zelf zetten (dan niet opnieuw schikken).
pub fn is_expected(want: (i32, i32), got: (i32, i32)) -> bool {
    (want.0 - got.0).abs() <= 2 && (want.1 - got.1).abs() <= 2
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn naast_elkaar_ieder_op_eigen_maat() {
        let s = [(400, 300), (600, 500), (200, 100)];
        assert_eq!(offsets(&s, false, None), vec![(0, 0), (400, 0), (1000, 0)]);
        assert_eq!(offsets(&s, true, None), vec![(0, 0), (0, 300), (0, 800)]);
    }

    #[test]
    fn past_het_niet_dan_een_nieuwe_rij() {
        let s = [(400, 300), (600, 500), (200, 100), (900, 50)];
        // Scherm 1100 breed: 400 + 600 past, de derde (200) niet meer.
        assert_eq!(offsets(&s, false, Some(1100)), vec![(0, 0), (400, 0), (0, 500), (200, 500)]);
        // Verticaal 700 hoog: 300 + 500 past niet, nieuwe kolom zo breed als de breedste ervoor.
        assert_eq!(offsets(&s, true, Some(700)), vec![(0, 0), (400, 0), (400, 500), (400, 600)]);
    }

    #[test]
    fn een_venster_groter_dan_het_scherm_staat_alleen() {
        let s = [(2000, 300), (100, 100)];
        assert_eq!(offsets(&s, false, Some(1000)), vec![(0, 0), (0, 300)]);
    }

    #[test]
    fn terugrekenen_uit_een_verschoven_venster() {
        let s = [(400, 300), (600, 500), (200, 100)];
        let o = origin_from(&s, false, Some(1100), 2, (50, 900));
        assert_eq!(o, (50, 400));
        assert_eq!(place(&s, false, Some(1100), o)[2], (50, 900));
        assert_eq!(place(&s, false, Some(1100), o)[0], (50, 400));
    }

    #[test]
    fn eigen_plek_herkennen() {
        assert!(is_expected((10, 10), (12, 9)));
        assert!(!is_expected((10, 10), (14, 10)));
    }
}
