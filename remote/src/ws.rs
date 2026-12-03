//! WebSocket (RFC 6455), alleen wat de server nodig heeft: de handdruk en frames
//! lezen en schrijven. Klein genoeg om zelf te doen, dus geen crate erbij.

use std::io::{self, Read, Write};

/// Grootste bericht dat we van een apparaat aannemen (docs/remote.md): een bewerking van de
/// tablet (plakken, dupliceren) kan groot zijn. Van de app naar een apparaat geldt geen grens.
pub const MAX_MSG: usize = 4 * 1024 * 1024;

pub enum Frame {
    Text(String),
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong,
    Close,
}

/// `Sec-WebSocket-Accept` bij een `Sec-WebSocket-Key`.
pub fn accept_key(key: &str) -> String {
    let mut s = key.trim().as_bytes().to_vec();
    s.extend_from_slice(b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11");
    base64(&sha1(&s))
}

/// Eén heel bericht lezen (stukken samengevoegd). Een frame van een browser moet gemaskeerd zijn.
pub fn read_msg(r: &mut impl Read) -> io::Result<Frame> {
    let mut buf: Vec<u8> = Vec::new();
    let mut first_op: Option<u8> = None;
    loop {
        let mut h = [0u8; 2];
        r.read_exact(&mut h)?;
        let fin = h[0] & 0x80 != 0;
        let op = h[0] & 0x0f;
        if h[1] & 0x80 == 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "unmasked frame"));
        }
        let mut len = (h[1] & 0x7f) as u64;
        if len == 126 {
            let mut b = [0u8; 2];
            r.read_exact(&mut b)?;
            len = u16::from_be_bytes(b) as u64;
        } else if len == 127 {
            let mut b = [0u8; 8];
            r.read_exact(&mut b)?;
            len = u64::from_be_bytes(b);
        }
        if len as usize + buf.len() > MAX_MSG {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "message too big"));
        }
        let mut mask = [0u8; 4];
        r.read_exact(&mut mask)?;
        let mut data = vec![0u8; len as usize];
        r.read_exact(&mut data)?;
        for (i, b) in data.iter_mut().enumerate() {
            *b ^= mask[i % 4];
        }
        match op {
            0x8 => return Ok(Frame::Close),
            0x9 => return Ok(Frame::Ping(data)),
            0xA => return Ok(Frame::Pong),
            0x0 => {
                if first_op.is_none() {
                    return Err(io::Error::new(io::ErrorKind::InvalidData, "stray continuation"));
                }
                buf.extend_from_slice(&data);
            }
            0x1 | 0x2 => {
                if first_op.is_some() {
                    return Err(io::Error::new(io::ErrorKind::InvalidData, "interleaved message"));
                }
                first_op = Some(op);
                buf = data;
            }
            _ => return Err(io::Error::new(io::ErrorKind::InvalidData, "unknown opcode")),
        }
        if fin {
            return Ok(match first_op {
                Some(0x1) => Frame::Text(String::from_utf8(buf).map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "not utf-8"))?),
                _ => Frame::Binary(buf),
            });
        }
    }
}

/// Een frame schrijven (van de server: niet gemaskeerd).
pub fn write_frame(w: &mut impl Write, op: u8, data: &[u8]) -> io::Result<()> {
    let mut h = Vec::with_capacity(10 + data.len());
    h.push(0x80 | op);
    if data.len() < 126 {
        h.push(data.len() as u8);
    } else if data.len() <= 0xffff {
        h.push(126);
        h.extend_from_slice(&(data.len() as u16).to_be_bytes());
    } else {
        h.push(127);
        h.extend_from_slice(&(data.len() as u64).to_be_bytes());
    }
    h.extend_from_slice(data);
    w.write_all(&h)?;
    w.flush()
}

pub fn write_close(w: &mut impl Write, code: u16) -> io::Result<()> {
    write_frame(w, 0x8, &code.to_be_bytes())
}

pub fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

/// SHA-1, alleen voor de handdruk (daar schrijft de norm hem voor).
pub fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut msg = data.to_vec();
    let bits = (data.len() as u64) * 8;
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bits.to_be_bytes());
    for block in msg.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([block[i * 4], block[i * 4 + 1], block[i * 4 + 2], block[i * 4 + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h[0], h[1], h[2], h[3], h[4]);
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = t;
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
    }
    let mut out = [0u8; 20];
    for (i, v) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&v.to_be_bytes());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handdruk_uit_de_norm() {
        // RFC 6455, paragraaf 1.3.
        assert_eq!(accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    #[test]
    fn frame_heen_en_terug() {
        // Een gemaskeerd frame zoals een browser het stuurt.
        let data = b"hallo";
        let mask = [1u8, 2, 3, 4];
        let mut f = vec![0x81, 0x80 | data.len() as u8];
        f.extend_from_slice(&mask);
        f.extend(data.iter().enumerate().map(|(i, b)| b ^ mask[i % 4]));
        match read_msg(&mut &f[..]).unwrap() {
            Frame::Text(t) => assert_eq!(t, "hallo"),
            _ => panic!(),
        }
        let mut out = Vec::new();
        write_frame(&mut out, 2, &[0u8; 300]).unwrap();
        assert_eq!(&out[..4], &[0x82, 126, 1, 44]);
    }
}
