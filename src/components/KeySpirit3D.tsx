"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { SpiritSpec, Headgear } from "@/content/keys";
import { Motion } from "@/content/challenges";

export type Eyewear = "none" | "round" | "shades" | "monocle";

export interface Cosmetics {
  hat?: Headgear;
  eyewear?: Eyewear;
}

const DARK = 0x231f24;

function mat(color: THREE.ColorRepresentation, opts: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.72, metalness: 0.05, ...opts });
}

function mesh(geo: THREE.BufferGeometry, material: THREE.Material, pos?: [number, number, number]) {
  const m = new THREE.Mesh(geo, material);
  if (pos) m.position.set(...pos);
  m.castShadow = true;
  m.receiveShadow = false;
  return m;
}

interface Proportions {
  headSize: number;
  headY: number;
  headZ: number;
  armY: number;
  armSpan: number;
  itemAt: [number, number, number];
}

const PROPS: Record<string, Proportions> = {
  sprite: { headSize: 0.56, headY: 1.12, headZ: 0, armY: 0.72, armSpan: 0.52, itemAt: [0.78, 0.62, 0.12] },
  sage:   { headSize: 0.46, headY: 1.58, headZ: 0, armY: 1.1,  armSpan: 0.46, itemAt: [0.7, 1.0, 0.14] },
  knight: { headSize: 0.48, headY: 1.52, headZ: 0, armY: 1.12, armSpan: 0.6,  itemAt: [0.86, 1.05, 0.14] },
  wisp:   { headSize: 0.52, headY: 1.28, headZ: 0, armY: 0.86, armSpan: 0.5,  itemAt: [0.74, 0.8, 0.12] },
  beast:  { headSize: 0.5,  headY: 0.98, headZ: 0.62, armY: 0.5, armSpan: 0.0, itemAt: [0.0, 0.0, 0.0] },
  tower:  { headSize: 0.42, headY: 1.92, headZ: 0, armY: 1.35, armSpan: 0.44, itemAt: [0.66, 1.2, 0.12] },
};

/** Romp en onderlichaam. Het silhouet doet het meeste werk. */
function buildTorso(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  const base = mat(spec.colors[0]);
  const accent = mat(spec.colors[1]);

  switch (spec.silhouette) {
    case "sage": {
      const robe = mesh(new THREE.ConeGeometry(0.68, 1.5, 9), base, [0, 0.75, 0]);
      g.add(robe);
      g.add(mesh(new THREE.SphereGeometry(0.34, 9, 7), accent, [0, 1.26, 0]));
      break;
    }
    case "knight": {
      const chest = mesh(new THREE.BoxGeometry(0.92, 0.85, 0.6), base, [0, 1.02, 0]);
      chest.geometry.translate(0, 0, 0);
      g.add(chest);
      g.add(mesh(new THREE.BoxGeometry(0.62, 0.42, 0.5), accent, [0, 0.55, 0]));
      break;
    }
    case "wisp": {
      g.add(mesh(new THREE.ConeGeometry(0.62, 1.5, 9), mat(spec.colors[0], { transparent: true, opacity: 0.86 }), [0, 0.7, 0]));
      break;
    }
    case "beast": {
      const body = mesh(new THREE.CapsuleGeometry(0.42, 0.72, 4, 10), base, [0, 0.72, 0]);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      g.add(mesh(new THREE.SphereGeometry(0.3, 8, 6), accent, [0, 0.74, -0.5]));
      break;
    }
    case "tower": {
      g.add(mesh(new THREE.CylinderGeometry(0.34, 0.5, 1.9, 8), base, [0, 1.0, 0]));
      g.add(mesh(new THREE.TorusGeometry(0.4, 0.06, 6, 14), accent, [0, 1.25, 0]));
      break;
    }
    default: {
      g.add(mesh(new THREE.IcosahedronGeometry(0.6, 1), base, [0, 0.68, 0]));
      break;
    }
  }
  return g;
}

function buildLower(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  const dark = mat(new THREE.Color(spec.colors[1]).multiplyScalar(0.75));

  switch (spec.lower) {
    case "legs": {
      const four = spec.silhouette === "beast";
      const xs = four ? [-0.26, 0.26] : [-0.2, 0.2];
      const zs = four ? [-0.34, 0.38] : [0];
      for (const z of zs) {
        for (const x of xs) {
          g.add(mesh(new THREE.CylinderGeometry(0.1, 0.09, four ? 0.5 : 0.42, 6), dark, [x, four ? 0.25 : 0.21, z]));
          g.add(mesh(new THREE.BoxGeometry(0.22, 0.1, 0.3), dark, [x, 0.05, z + 0.05]));
        }
      }
      break;
    }
    case "robe":
      g.add(mesh(new THREE.ConeGeometry(0.74, 0.55, 9), dark, [0, 0.27, 0]));
      break;
    case "tail": {
      const tail = mesh(new THREE.ConeGeometry(0.5, 0.75, 8), mat(spec.colors[0], { transparent: true, opacity: 0.6 }), [0, 0.28, 0]);
      tail.rotation.x = Math.PI;
      g.add(tail);
      break;
    }
    default: {
      const orb = mesh(new THREE.IcosahedronGeometry(0.16), mat(spec.colors[2], { emissive: new THREE.Color(spec.colors[2]), emissiveIntensity: 0.5 }), [0, 0.1, 0]);
      g.add(orb);
      break;
    }
  }
  return g;
}

function buildShoulders(spec: SpiritSpec, p: Proportions): THREE.Group {
  const g = new THREE.Group();
  const accent = mat(spec.colors[1]);
  const y = p.armY + 0.16;

  switch (spec.shoulders) {
    case "pauldrons":
      for (const s of [-1, 1]) {
        const pl = mesh(new THREE.SphereGeometry(0.28, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(spec.colors[1], { metalness: 0.35, roughness: 0.4, side: THREE.DoubleSide }), [s * (p.armSpan + 0.08), y, 0]);
        pl.rotation.z = -s * 0.25;
        g.add(pl);
      }
      break;
    case "ruff": {
      const ruff = mesh(new THREE.TorusGeometry(0.42, 0.13, 7, 16), accent, [0, y + 0.06, 0]);
      ruff.rotation.x = Math.PI / 2;
      ruff.scale.set(1, 1, 0.55);
      g.add(ruff);
      break;
    }
    case "wings":
      for (const s of [-1, 1]) {
        const wing = mesh(new THREE.ConeGeometry(0.26, 1.0, 4), mat(spec.colors[2], { transparent: true, opacity: 0.72 }), [s * (p.armSpan + 0.16), y + 0.28, -0.22]);
        wing.rotation.set(0.25, 0, -s * 0.55);
        wing.scale.set(0.5, 1, 1);
        g.add(wing);
      }
      break;
    case "cloak": {
      const cloak = mesh(
        new THREE.SphereGeometry(0.78, 10, 8, 0, Math.PI, 0, Math.PI / 1.6),
        mat(new THREE.Color(spec.colors[1]).multiplyScalar(0.85), { side: THREE.DoubleSide }),
        [0, y - 0.1, -0.14],
      );
      cloak.rotation.y = -Math.PI / 2;
      cloak.scale.set(1, 1.1, 0.7);
      g.add(cloak);
      break;
    }
  }
  return g;
}

function buildArms(spec: SpiritSpec, p: Proportions): THREE.Group {
  const g = new THREE.Group();
  if (spec.silhouette === "beast") return g;
  const skin = mat(new THREE.Color(spec.colors[0]).multiplyScalar(0.92));

  for (const s of [-1, 1]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.085, 0.42, 4, 8), skin, [s * p.armSpan, p.armY - 0.1, 0.04]);
    arm.rotation.z = s * 0.22;
    g.add(arm);
    g.add(mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(spec.colors[1]), [s * (p.armSpan + 0.1), p.armY - 0.36, 0.06]));
  }
  return g;
}

function buildHead(spec: SpiritSpec, p: Proportions): THREE.Group {
  const g = new THREE.Group();
  const skin = mat(spec.colors[0]);
  const r = p.headSize;

  const skull = mesh(new THREE.IcosahedronGeometry(r, 2), skin);
  switch (spec.face) {
    case "long":
      skull.scale.set(0.86, 1.22, 0.9);
      break;
    case "wide":
      skull.scale.set(1.2, 0.86, 1.0);
      break;
    case "beak":
      skull.scale.set(0.95, 0.95, 1.05);
      g.add(mesh(new THREE.ConeGeometry(r * 0.34, r * 0.9, 5), mat(spec.colors[1]), [0, -0.02, r * 0.9]).rotateX(Math.PI / 2));
      break;
  }
  g.add(skull);
  return g;
}

function buildHeadgear(spec: SpiritSpec, gear: Headgear, r: number): THREE.Group {
  const g = new THREE.Group();
  const glow = new THREE.Color(spec.colors[2]);
  const top = r * 0.9;

  switch (gear) {
    case "crown": {
      const gold = mat(0xe2b54a, { metalness: 0.45, roughness: 0.32 });
      g.add(mesh(new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.12, 9), gold, [0, top, 0]));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.add(mesh(new THREE.ConeGeometry(0.075, 0.26, 4), gold, [Math.cos(a) * r * 0.62, top + 0.16, Math.sin(a) * r * 0.62]));
      }
      break;
    }
    case "hood": {
      const hood = mesh(
        new THREE.SphereGeometry(r * 1.2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 1.7),
        mat(spec.colors[1], { side: THREE.DoubleSide }),
        [0, r * 0.22, -0.06],
      );
      g.add(hood);
      break;
    }
    case "veil": {
      const veil = mesh(
        new THREE.ConeGeometry(r * 1.35, r * 2.1, 10, 1, true),
        mat(spec.colors[1], { transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
        [0, r * 0.35, 0],
      );
      g.add(veil);
      break;
    }
    case "mask": {
      const mask = mesh(new THREE.BoxGeometry(r * 1.55, r * 0.72, 0.1), mat(0xe8e2d4, { roughness: 0.5 }), [0, r * 0.16, r * 0.86]);
      g.add(mask);
      break;
    }
    case "leaf":
      for (const [x, rot, color] of [[-0.16, 0.5, 0x88aa55], [0.16, -0.5, 0xa8c46d]] as const) {
        const leaf = mesh(new THREE.IcosahedronGeometry(r * 0.5), mat(color), [x, top + 0.08, 0]);
        leaf.scale.set(1, 0.4, 0.5);
        leaf.rotation.z = rot;
        g.add(leaf);
      }
      break;
    case "horns":
      for (const s of [-1, 1]) {
        const horn = mesh(new THREE.ConeGeometry(0.1, 0.46, 5), mat(0x4a4552), [s * r * 0.62, top - 0.02, 0]);
        horn.rotation.z = -s * 0.55;
        g.add(horn);
      }
      break;
    case "antlers":
      for (const s of [-1, 1]) {
        const stem = mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.5, 5), mat(0x6b5a44), [s * r * 0.5, top + 0.2, 0]);
        stem.rotation.z = -s * 0.35;
        g.add(stem);
        for (const [dy, len] of [[0.1, 0.24], [0.24, 0.2]] as const) {
          const branch = mesh(new THREE.CylinderGeometry(0.025, 0.035, len, 5), mat(0x6b5a44), [s * (r * 0.5 + 0.16), top + 0.24 + dy, 0]);
          branch.rotation.z = -s * 1.05;
          g.add(branch);
        }
      }
      break;
    case "halo": {
      const halo = mesh(
        new THREE.TorusGeometry(r * 0.72, 0.035, 8, 24),
        new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.1, flatShading: true }),
        [0, top + 0.28, 0],
      );
      halo.rotation.x = Math.PI / 2.2;
      g.add(halo);
      break;
    }
    case "tophat": {
      const felt = mat(0x3a3540, { roughness: 0.85 });
      g.add(mesh(new THREE.CylinderGeometry(r * 0.95, r * 0.95, 0.05, 12), felt, [0, top + 0.04, 0]));
      g.add(mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.62, 0.5, 12), felt, [0, top + 0.3, 0]));
      g.add(mesh(new THREE.TorusGeometry(r * 0.6, 0.03, 6, 16), mat(spec.colors[2]), [0, top + 0.12, 0]).rotateX(Math.PI / 2));
      break;
    }
    case "straw": {
      const straw = mat(0xd9c187, { roughness: 0.9 });
      g.add(mesh(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.05, 14), straw, [0, top + 0.02, 0]));
      g.add(mesh(new THREE.SphereGeometry(r * 0.85, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2), straw, [0, top + 0.03, 0]));
      g.add(mesh(new THREE.TorusGeometry(r * 0.86, 0.03, 6, 16), mat(spec.colors[1]), [0, top + 0.16, 0]).rotateX(Math.PI / 2));
      break;
    }
    case "crest": {
      const crest = mat(spec.colors[2], { roughness: 0.55 });
      for (let i = 0; i < 5; i++) {
        const fin = mesh(new THREE.ConeGeometry(0.07, 0.26 + Math.sin((i / 4) * Math.PI) * 0.18, 4), crest, [
          0,
          top + 0.1,
          -r * 0.5 + (i / 4) * r,
        ]);
        fin.rotation.x = -0.2;
        g.add(fin);
      }
      break;
    }
    case "flame":
      g.add(
        mesh(
          new THREE.ConeGeometry(0.2, 0.56, 6),
          new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.3, flatShading: true }),
          [0, top + 0.3, 0],
        ),
      );
      break;
  }
  return g;
}

function buildEyes(spec: SpiritSpec, r: number): THREE.Group {
  const g = new THREE.Group();
  const eye = mat(DARK, { roughness: 0.35 });
  const white = mat(0xf6f2e8, { roughness: 0.6 });
  const closed = spec.eyes === "closed" || spec.eyes === "sleepy";
  const gap = r * 0.38;
  const z = r * (spec.face === "beak" ? 0.78 : 0.86);
  const y = r * 0.16;

  for (const x of [-gap, gap]) {
    if (closed) {
      const lid = mesh(new THREE.TorusGeometry(r * 0.2, 0.024, 6, 12, Math.PI), eye, [x, y, z]);
      lid.rotation.x = Math.PI / 2;
      g.add(lid);
    } else {
      const rad = spec.eyes === "wide" ? r * 0.24 : r * 0.17;
      const sclera = mesh(new THREE.SphereGeometry(rad, 10, 8), white, [x, y, z - rad * 0.35]);
      const pupil = mesh(new THREE.SphereGeometry(rad * 0.62, 10, 8), eye, [x, y, z + rad * 0.2]);
      if (spec.eyes === "sharp") {
        sclera.scale.set(1, 0.5, 1);
        pupil.scale.set(1, 0.5, 1);
      }
      g.add(sclera, pupil);
    }
  }
  return g;
}

function buildEyewear(kind: Eyewear, r: number): THREE.Group {
  const g = new THREE.Group();
  if (kind === "none") return g;
  const frame = mat(0x2a2630, { metalness: 0.4, roughness: 0.35 });
  const gap = r * 0.38;
  const z = r * 0.92;
  const y = r * 0.16;

  if (kind === "monocle") {
    const m = mesh(new THREE.TorusGeometry(r * 0.28, 0.024, 8, 18), mat(0xd9b64a, { metalness: 0.6 }), [gap, y, z]);
    m.rotation.x = Math.PI / 2;
    g.add(m);
    return g;
  }

  for (const x of [-gap, gap]) {
    if (kind === "shades") {
      g.add(mesh(new THREE.BoxGeometry(r * 0.56, r * 0.34, 0.05), frame, [x, y, z]));
    } else {
      const lens = mesh(new THREE.TorusGeometry(r * 0.27, 0.022, 8, 18), frame, [x, y, z]);
      lens.rotation.x = Math.PI / 2;
      g.add(lens);
    }
  }
  g.add(mesh(new THREE.BoxGeometry(gap, 0.025, 0.02), frame, [0, y, z]));
  return g;
}

function buildItem(spec: SpiritSpec, at: [number, number, number]): THREE.Group {
  const g = new THREE.Group();
  const accent = spec.colors[1];
  const glow = new THREE.Color(spec.colors[2]);
  g.position.set(...at);

  switch (spec.item) {
    case "sword":
      g.rotation.z = -0.22;
      g.add(mesh(new THREE.BoxGeometry(0.09, 1.0, 0.03), mat(0xcfd6dd, { metalness: 0.55, roughness: 0.26 }), [0, 0.5, 0]));
      g.add(mesh(new THREE.BoxGeometry(0.3, 0.07, 0.09), mat(0x8a6a34), [0, -0.06, 0]));
      g.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), mat(accent), [0, -0.16, 0]));
      break;
    case "staff":
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.6, 7), mat(0x7a6244), [0, 0.5, 0]));
      g.add(
        mesh(
          new THREE.IcosahedronGeometry(0.15),
          new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.2, flatShading: true }),
          [0, 1.32, 0],
        ),
      );
      break;
    case "lantern": {
      g.add(mesh(new THREE.BoxGeometry(0.28, 0.34, 0.28), mat(accent, { transparent: true, opacity: 0.55 }), [0, 0, 0]));
      g.add(mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 12), mat(0x8a6a34), [0, 0.22, 0]).rotateY(Math.PI / 2));
      g.add(
        mesh(
          new THREE.SphereGeometry(0.1, 10, 8),
          new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.8 }),
          [0, 0, 0],
        ),
      );
      g.add(new THREE.PointLight(glow, 2.6, 2.8));
      break;
    }
    case "chain":
      for (let i = 0; i < 4; i++) {
        const link = mesh(new THREE.TorusGeometry(0.09, 0.026, 6, 12), mat(0x6c6a70, { metalness: 0.6, roughness: 0.4 }), [0, -i * 0.15, 0]);
        link.rotation.y = i % 2 ? Math.PI / 2 : 0;
        g.add(link);
      }
      break;
    case "flower":
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 5), mat(0x7c9a52), [0, -0.22, 0]));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const petal = mesh(new THREE.IcosahedronGeometry(0.085), mat(spec.colors[2]), [Math.cos(a) * 0.11, 0.1, Math.sin(a) * 0.11]);
        petal.scale.set(1, 0.5, 1);
        g.add(petal);
      }
      g.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), mat(0xe7c44f), [0, 0.11, 0]));
      break;
    case "book":
      g.rotation.set(0.2, -0.4, 0.1);
      g.add(mesh(new THREE.BoxGeometry(0.44, 0.54, 0.11), mat(accent), [0, 0, 0]));
      g.add(mesh(new THREE.BoxGeometry(0.38, 0.48, 0.02), mat(0xf2ead6), [0, 0, 0.06]));
      break;
    case "kite":
      g.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.1, 4), mat(0xbfae8c), [0, -0.1, 0]));
      g.add(
        mesh(new THREE.OctahedronGeometry(0.22), mat(spec.colors[2], { transparent: true, opacity: 0.85 }), [0.1, 0.85, 0])
          .rotateZ(0.4),
      );
      break;
    case "hourglass":
      g.add(mesh(new THREE.ConeGeometry(0.16, 0.24, 8), mat(spec.colors[1], { transparent: true, opacity: 0.6 }), [0, 0.12, 0]));
      g.add(
        mesh(new THREE.ConeGeometry(0.16, 0.24, 8), mat(spec.colors[1], { transparent: true, opacity: 0.6 }), [0, -0.12, 0])
          .rotateX(Math.PI),
      );
      g.add(mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 8), mat(0x8a6a34), [0, 0.24, 0]));
      g.add(mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 8), mat(0x8a6a34), [0, -0.24, 0]));
      break;
    case "bell":
      g.add(mesh(new THREE.ConeGeometry(0.21, 0.32, 9), mat(0xdcb64c, { metalness: 0.55, roughness: 0.3 }), [0, 0, 0]));
      g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0x8a6a34), [0, -0.19, 0]));
      break;
  }
  return g;
}

function buildAura(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  if (spec.aura === "none") return g;

  const glow = new THREE.Color(spec.colors[2]);
  const kind = spec.aura;

  if (kind === "rings") {
    for (let i = 0; i < 3; i++) {
      const ring = mesh(
        new THREE.TorusGeometry(1.05 + i * 0.14, 0.018, 6, 32),
        new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 0.7, transparent: true, opacity: 0.55 }),
        [0, 0.5 + i * 0.34, 0],
      );
      ring.rotation.x = Math.PI / 2 + (i - 1) * 0.16;
      ring.userData.speed = 0.2 + i * 0.14;
      g.add(ring);
    }
    return g;
  }

  const smoke = kind === "smoke";
  const rain = kind === "rain";
  const petals = kind === "petals";
  const embers = kind === "embers";
  const count = kind === "sparkle" ? 16 : petals ? 14 : 12;

  const material = new THREE.MeshStandardMaterial({
    color: glow,
    emissive: glow,
    emissiveIntensity: smoke ? 0.08 : embers ? 1.6 : 0.9,
    transparent: true,
    opacity: smoke ? 0.3 : petals ? 0.85 : 0.9,
    flatShading: true,
  });

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 0.95 + (i % 3) * 0.22;
    const size = 0.05 + (i % 3) * 0.022;
    const geo = rain
      ? new THREE.BoxGeometry(0.02, 0.18, 0.02)
      : smoke
        ? new THREE.IcosahedronGeometry(size * 2.4)
        : petals
          ? new THREE.IcosahedronGeometry(size * 1.5)
          : embers
            ? new THREE.OctahedronGeometry(size * 0.75)
            : new THREE.OctahedronGeometry(size);
    const bit = new THREE.Mesh(geo, material);
    if (petals) bit.scale.set(1, 0.35, 0.7);
    bit.position.set(Math.cos(a) * r, 0.3 + (i % 5) * 0.32, Math.sin(a) * r);
    bit.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    bit.userData.speed = 0.3 + (i % 4) * 0.12;
    g.add(bit);
  }
  return g;
}

function buildSpirit(spec: SpiritSpec, cosmetics?: Cosmetics) {
  const root = new THREE.Group();
  const bob = new THREE.Group();
  const p = PROPS[spec.silhouette] ?? PROPS.sprite;

  bob.add(buildTorso(spec));
  bob.add(buildLower(spec));
  bob.add(buildShoulders(spec, p));
  bob.add(buildArms(spec, p));

  const head = new THREE.Group();
  head.position.set(0, p.headY, p.headZ);
  head.add(buildHead(spec, p));
  head.add(buildHeadgear(spec, cosmetics?.hat ?? spec.head, p.headSize));
  head.add(buildEyes(spec, p.headSize));
  head.add(buildEyewear(cosmetics?.eyewear ?? "none", p.headSize));
  bob.add(head);

  if (spec.item !== "none" && spec.silhouette !== "beast") {
    bob.add(buildItem(spec, p.itemAt));
  }

  root.add(bob);
  const aura = buildAura(spec);
  root.add(aura);

  return { root, bob, aura };
}

/**
 * Het 3D-figuurtje van een toonsoort, rechtstreeks in three.js. Alles is
 * opgebouwd uit primitieven: geen modelbestanden nodig, en een hoed of bril is
 * gewoon een extra mesh in een slot.
 */
export function KeySpirit3D({
  spec,
  cosmetics,
  motion = "idle",
  className,
  style,
}: {
  spec: SpiritSpec;
  cosmetics?: Cosmetics;
  motion?: Motion;
  className?: string;
  style?: React.CSSProperties;
}) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";

    const scene = new THREE.Scene();
    const tallness = spec.silhouette === "tower" ? 1.35 : spec.silhouette === "beast" ? 0.8 : 1;
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0.35, 1.0 * tallness, 4.6 + tallness * 0.5);
    camera.lookAt(0, 0.62 * tallness, 0);

    // Drie lichten: warm sleutellicht, koele vulling, gekleurde rand.
    scene.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5a3e, 0.9));
    const key = new THREE.DirectionalLight(0xfff1d6, 2.1);
    key.position.set(3.4, 5.2, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 14;
    key.shadow.camera.left = -3;
    key.shadow.camera.right = 3;
    key.shadow.camera.top = 3;
    key.shadow.camera.bottom = -3;
    key.shadow.bias = -0.0012;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.55);
    fill.position.set(-3.5, 1.6, 2.2);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(new THREE.Color(spec.colors[2]), 1.1);
    rim.position.set(-1.6, 2.6, -3.4);
    scene.add(rim);

    const { root, bob, aura } = buildSpirit(spec, cosmetics);
    root.position.y = -0.55;
    scene.add(root);

    // Vloer die alleen de schaduw opvangt, zodat het perkament zichtbaar blijft.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.55;
    floor.receiveShadow = true;
    scene.add(floor);

    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.92, 28),
      new THREE.MeshBasicMaterial({ color: 0x4a3c28, transparent: true, opacity: 0.12 }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -0.545;
    scene.add(blob);

    let dragging = false;
    let lastX = 0;
    let spin = 0;
    let velocity = 0.0045;

    function onDown(e: PointerEvent) {
      dragging = true;
      lastX = e.clientX;
      renderer.domElement.setPointerCapture(e.pointerId);
    }
    function onMove(e: PointerEvent) {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      spin += dx * 0.01;
      velocity = dx * 0.0016;
    }
    function onUp() {
      dragging = false;
    }
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointercancel", onUp);

    function resize() {
      const w = el!.clientWidth;
      const h = el!.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const clock = new THREE.Clock();
    let raf = 0;

    function frame() {
      raf = requestAnimationFrame(frame);
      const t = clock.getElapsedTime();

      if (!dragging) {
        spin += velocity;
        velocity += (0.0045 - velocity) * 0.02;
      }
      root.rotation.y = spin;

      // Elke quest geeft het figuur een eigen houding.
      switch (motion) {
        case "bounce": {
          const hop = Math.abs(Math.sin(t * 2.1));
          bob.position.y = hop * 0.22;
          bob.scale.set(1 + (1 - hop) * 0.06, 1 - (1 - hop) * 0.07, 1 + (1 - hop) * 0.06);
          bob.rotation.z = Math.sin(t * 2.1) * 0.05;
          break;
        }
        case "spin":
          bob.position.y = Math.sin(t * 1.1) * 0.05;
          bob.rotation.y = t * 1.1;
          break;
        case "sway":
          bob.position.y = Math.sin(t * 0.7) * 0.03;
          bob.rotation.z = Math.sin(t * 0.85) * 0.13;
          bob.rotation.y = Math.sin(t * 0.42) * 0.22;
          break;
        case "rise": {
          const phase = (t % 3) / 3;
          const lift = Math.sin(phase * Math.PI);
          bob.position.y = lift * 0.42;
          bob.rotation.z = Math.sin(t * 1.4) * 0.03;
          break;
        }
        case "march": {
          const step = Math.sin(t * 3.1);
          bob.position.y = Math.abs(step) * 0.08;
          bob.rotation.x = step * 0.06;
          bob.rotation.y = Math.sin(t * 1.55) * 0.12;
          break;
        }
        case "brood":
          bob.position.y = -0.05 + Math.sin(t * 0.5) * 0.02;
          bob.rotation.x = 0.14;
          bob.rotation.z = Math.sin(t * 0.35) * 0.04;
          break;
        default:
          bob.position.y = Math.sin(t * 0.9) * 0.055;
          bob.rotation.z = Math.sin(t * 0.6) * 0.022;
      }

      aura.rotation.y = t * 0.16;
      aura.children.forEach((c, i) => {
        c.position.y += Math.sin(t * (c.userData.speed ?? 0.4) + i) * 0.0022;
        if (c.userData.speed && c.type === "Mesh") c.rotation.z += 0.004;
      });

      renderer.render(scene, camera);
    }
    frame();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointercancel", onUp);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mm = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mm)) mm.forEach((x) => x.dispose());
        else mm?.dispose();
      });
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [spec, cosmetics, motion]);

  return <div ref={host} className={className} style={style} />;
}
