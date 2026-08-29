"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { SpiritSpec, Headgear } from "@/content/keys";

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

/** Het lichaam. De vorm zegt iets over het karakter van de toonsoort. */
function buildBody(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  const base = mat(spec.colors[0]);
  const accent = mat(spec.colors[1]);

  switch (spec.body) {
    case "tall":
      g.add(mesh(new THREE.CylinderGeometry(0.42, 0.58, 1.25, 7), base, [0, 0.62, 0]));
      g.add(mesh(new THREE.SphereGeometry(0.58, 8, 6), accent, [0, 0.04, 0]));
      break;
    case "blocky":
      g.add(mesh(new THREE.BoxGeometry(1.05, 1.0, 0.85), base, [0, 0.5, 0]));
      g.add(mesh(new THREE.BoxGeometry(1.25, 0.22, 1.0), accent, [0, 0.02, 0]));
      break;
    case "spiky": {
      g.add(mesh(new THREE.DodecahedronGeometry(0.66), base, [0, 0.55, 0]));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = mesh(new THREE.ConeGeometry(0.13, 0.42, 4), accent, [
          Math.cos(a) * 0.6,
          0.55 + Math.sin(a) * 0.28,
          Math.sin(a) * 0.3,
        ]);
        spike.rotation.z = -a;
        g.add(spike);
      }
      break;
    }
    case "wisp":
      g.add(mesh(new THREE.ConeGeometry(0.6, 1.25, 7), mat(spec.colors[0], { transparent: true, opacity: 0.92 }), [0, 0.55, 0]));
      g.add(mesh(new THREE.TorusGeometry(0.5, 0.07, 6, 12), accent, [0, 0.06, 0]));
      break;
    default:
      g.add(mesh(new THREE.IcosahedronGeometry(0.7, 1), base, [0, 0.55, 0]));
  }
  return g;
}

function buildHeadgear(spec: SpiritSpec, gear: Headgear): THREE.Group {
  const g = new THREE.Group();
  const glow = new THREE.Color(spec.colors[2]);

  switch (gear) {
    case "crown": {
      const gold = mat(0xe2b54a, { metalness: 0.35, roughness: 0.4 });
      g.add(mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 8), gold, [0, 0.46, 0]));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.add(mesh(new THREE.ConeGeometry(0.08, 0.24, 4), gold, [Math.cos(a) * 0.31, 0.61, Math.sin(a) * 0.31]));
      }
      break;
    }
    case "hood": {
      const hood = mesh(
        new THREE.SphereGeometry(0.6, 8, 6, 0, Math.PI * 2, 0, Math.PI / 1.7),
        mat(spec.colors[1], { side: THREE.DoubleSide }),
        [0, 0.14, -0.05],
      );
      g.add(hood);
      break;
    }
    case "leaf": {
      for (const [x, rot, color] of [
        [-0.16, 0.5, 0x88aa55],
        [0.16, -0.5, 0xa8c46d],
      ] as const) {
        const leaf = mesh(new THREE.IcosahedronGeometry(0.24), mat(color), [x, 0.56, 0]);
        leaf.scale.set(1, 0.42, 0.5);
        leaf.rotation.z = rot;
        g.add(leaf);
      }
      break;
    }
    case "horns":
      for (const s of [-1, 1]) {
        const horn = mesh(new THREE.ConeGeometry(0.1, 0.42, 5), mat(0x4a4552), [s * 0.3, 0.5, 0]);
        horn.rotation.z = -s * 0.5;
        g.add(horn);
      }
      break;
    case "halo": {
      const halo = mesh(
        new THREE.TorusGeometry(0.34, 0.035, 6, 20),
        new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 0.8, flatShading: true }),
        [0, 0.62, 0],
      );
      halo.rotation.x = Math.PI / 2.2;
      g.add(halo);
      break;
    }
    case "tophat": {
      const felt = mat(0x3a3540);
      g.add(mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.05, 10), felt, [0, 0.5, 0]));
      g.add(mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.46, 10), felt, [0, 0.74, 0]));
      break;
    }
    case "flame":
      g.add(
        mesh(
          new THREE.ConeGeometry(0.2, 0.5, 6),
          new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1, flatShading: true }),
          [0, 0.66, 0],
        ),
      );
      break;
  }
  return g;
}

function buildEyes(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  const eye = mat(DARK, { roughness: 0.5 });
  const closed = spec.eyes === "closed" || spec.eyes === "sleepy";

  for (const x of [-0.19, 0.19]) {
    if (closed) {
      const lid = mesh(new THREE.TorusGeometry(0.09, 0.022, 5, 10, Math.PI), eye, [x, 0.1, 0.44]);
      lid.rotation.x = Math.PI / 2;
      g.add(lid);
    } else {
      const r = spec.eyes === "wide" ? 0.1 : 0.075;
      const e = mesh(new THREE.SphereGeometry(r, 8, 6), eye, [x, 0.1, 0.44]);
      if (spec.eyes === "sharp") e.scale.set(1, 0.55, 1);
      g.add(e);
    }
  }
  return g;
}

function buildEyewear(kind: Eyewear): THREE.Group {
  const g = new THREE.Group();
  if (kind === "none") return g;
  const frame = mat(0x2a2630, { metalness: 0.3, roughness: 0.4 });

  if (kind === "monocle") {
    const m = mesh(new THREE.TorusGeometry(0.14, 0.025, 6, 16), mat(0xd9b64a, { metalness: 0.5 }), [0.19, 0.1, 0.47]);
    m.rotation.x = Math.PI / 2;
    g.add(m);
    return g;
  }

  for (const x of [-0.19, 0.19]) {
    if (kind === "shades") {
      g.add(mesh(new THREE.BoxGeometry(0.3, 0.19, 0.05), frame, [x, 0.1, 0.47]));
    } else {
      const lens = mesh(new THREE.TorusGeometry(0.14, 0.022, 6, 16), frame, [x, 0.1, 0.47]);
      lens.rotation.x = Math.PI / 2;
      g.add(lens);
    }
  }
  g.add(mesh(new THREE.BoxGeometry(0.12, 0.025, 0.02), frame, [0, 0.1, 0.47]));
  return g;
}

function buildItem(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  const accent = spec.colors[1];
  const glow = new THREE.Color(spec.colors[2]);
  g.position.set(0.78, 0.62, 0.1);

  switch (spec.item) {
    case "sword":
      g.rotation.z = -0.22;
      g.add(mesh(new THREE.BoxGeometry(0.09, 1.0, 0.03), mat(0xcfd6dd, { metalness: 0.45, roughness: 0.32 }), [0, 0.5, 0]));
      g.add(mesh(new THREE.BoxGeometry(0.3, 0.06, 0.08), mat(0x8a6a34), [0, -0.06, 0]));
      break;
    case "lantern": {
      g.add(mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), mat(accent, { transparent: true, opacity: 0.65 }), [0, 0, 0]));
      g.add(
        mesh(
          new THREE.SphereGeometry(0.1, 8, 6),
          new THREE.MeshStandardMaterial({ color: glow, emissive: glow, emissiveIntensity: 1.6 }),
          [0, 0, 0],
        ),
      );
      const light = new THREE.PointLight(glow, 2.4, 2.6);
      g.add(light);
      break;
    }
    case "flower":
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5), mat(0x7c9a52), [0, -0.2, 0]));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        g.add(mesh(new THREE.IcosahedronGeometry(0.08), mat(spec.colors[2]), [Math.cos(a) * 0.11, 0.08, Math.sin(a) * 0.11]));
      }
      g.add(mesh(new THREE.SphereGeometry(0.07, 8, 6), mat(0xe7c44f), [0, 0.08, 0]));
      break;
    case "book":
      g.position.set(0.72, 0.55, 0.16);
      g.rotation.set(0.2, -0.4, 0.1);
      g.add(mesh(new THREE.BoxGeometry(0.42, 0.52, 0.1), mat(accent), [0, 0, 0]));
      g.add(mesh(new THREE.BoxGeometry(0.36, 0.46, 0.02), mat(0xf2ead6), [0, 0, 0.055]));
      break;
    case "bell":
      g.add(mesh(new THREE.ConeGeometry(0.2, 0.3, 8), mat(0xdcb64c, { metalness: 0.45, roughness: 0.35 }), [0, 0, 0]));
      g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0x8a6a34), [0, -0.18, 0]));
      break;
  }
  return g;
}

function buildAura(spec: SpiritSpec): THREE.Group {
  const g = new THREE.Group();
  if (spec.aura === "none") return g;

  const glow = new THREE.Color(spec.colors[2]);
  const smoke = spec.aura === "smoke";
  const rain = spec.aura === "rain";
  const count = spec.aura === "sparkle" ? 16 : 12;

  const material = new THREE.MeshStandardMaterial({
    color: glow,
    emissive: glow,
    emissiveIntensity: smoke ? 0.1 : 0.9,
    transparent: true,
    opacity: smoke ? 0.34 : 0.9,
    flatShading: true,
  });

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 0.95 + (i % 3) * 0.22;
    const size = 0.05 + (i % 3) * 0.022;
    const geo = rain
      ? new THREE.BoxGeometry(0.02, 0.16, 0.02)
      : smoke
        ? new THREE.IcosahedronGeometry(size * 2.2)
        : new THREE.OctahedronGeometry(size);
    const bit = new THREE.Mesh(geo, material);
    bit.position.set(Math.cos(a) * r, 0.3 + (i % 5) * 0.32, Math.sin(a) * r);
    bit.userData.speed = 0.3 + (i % 4) * 0.12;
    g.add(bit);
  }
  return g;
}

function buildSpirit(spec: SpiritSpec, cosmetics?: Cosmetics) {
  const root = new THREE.Group();
  const bob = new THREE.Group();

  bob.add(buildBody(spec));

  const head = new THREE.Group();
  head.position.y = 1.18;
  head.add(mesh(new THREE.IcosahedronGeometry(0.52, 1), mat(spec.colors[0])));
  head.add(buildHeadgear(spec, cosmetics?.hat ?? spec.head));
  head.add(buildEyes(spec));
  head.add(buildEyewear(cosmetics?.eyewear ?? "none"));
  bob.add(head);

  bob.add(buildItem(spec));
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
  className,
}: {
  spec: SpiritSpec;
  cosmetics?: Cosmetics;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 1.05, 4.4);
    camera.lookAt(0, 0.55, 0);

    scene.add(new THREE.HemisphereLight(0xfff3d6, 0x6b5a3e, 1.25));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(3.2, 5, 3);
    key.castShadow = true;
    scene.add(key);
    const rim = new THREE.DirectionalLight(new THREE.Color(spec.colors[2]), 0.5);
    rim.position.set(-3, 2, -2);
    scene.add(rim);

    const { root, bob, aura } = buildSpirit(spec, cosmetics);
    root.position.y = -0.55;
    scene.add(root);

    // Zachte schaduwvlek onder het figuur.
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 24),
      new THREE.MeshBasicMaterial({ color: 0x4a3c28, transparent: true, opacity: 0.16 }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -0.54;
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

      bob.position.y = Math.sin(t * 0.9) * 0.055;
      bob.rotation.z = Math.sin(t * 0.6) * 0.022;

      aura.rotation.y = t * 0.16;
      aura.children.forEach((c, i) => {
        c.position.y += Math.sin(t * (c.userData.speed ?? 0.4) + i) * 0.0022;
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
  }, [spec, cosmetics]);

  return <div ref={host} className={className} />;
}
