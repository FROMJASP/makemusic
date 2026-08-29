"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Key } from "@/lib/theory";
import { cagedBoxes, fretboardNotes, CagedShape, TUNING, FRETS } from "@/lib/caged";

const SHAPE_COLOR: Record<CagedShape, string> = {
  C: "#c2555f",
  A: "#6f9438",
  G: "#7a68ac",
  E: "#cf8329",
  D: "#3d7ba6",
};

const SCALE_LENGTH = 13; // hele mensuur in scene-eenheden
const NECK_WIDTH = 1.9;
const DOTS = [3, 5, 7, 9];
/** Zittend zie je vooral de eerste twaalf frets; daarboven wordt het onleesbaar. */
const POV_FRETS = 12;

/** Afstand van de kam tot fret n, volgens de gelijkzwevende stemming. */
function fretX(n: number): number {
  return SCALE_LENGTH * (1 - 1 / Math.pow(2, n / 12));
}

/** Tekst als kleine sprite, zodat er notennamen op de hals kunnen staan. */
function labelSprite(text: string, color: string, bg: string): THREE.Sprite {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.fillStyle = "#241f18";
  ctx.font = "bold 62px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, size / 2, size / 2 + 3);

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  sprite.scale.set(0.34, 0.34, 0.34);
  return sprite;
}

/**
 * De hals vanuit het gezichtspunt van de speler: je kijkt over je eigen gitaar
 * naar beneden. De lage E ligt daardoor bovenin beeld, andersom dan in een
 * akkoorddiagram, en dat is precies waar het bij veel mensen misgaat.
 */
export function NeckPov3D({
  songKey,
  shape,
  penta,
  className,
  style,
}: {
  songKey: Key;
  shape: CagedShape | null;
  penta: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const host = useRef<HTMLDivElement>(null);
  // De camerastand leeft buiten het effect, zodat hij blijft staan als je een
  // andere vorm kiest. Anders sprong het beeld terug bij elke klik.
  const view = useRef<{ az: number; el: number; r: number } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);

    scene.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5a3e, 1.1));
    const key = new THREE.DirectionalLight(0xfff1d6, 1.5);
    key.position.set(2, 6, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    fill.position.set(-4, 2, 3);
    scene.add(fill);

    const root = new THREE.Group();
    scene.add(root);

    // De kam ligt ver weg (negatieve x), de body dichtbij (positieve x). De
    // frets liggen daartussen en komen steeds dichter bij elkaar richting de
    // body, zoals op een echte hals. Dit stond eerst omgekeerd, waardoor de
    // hals aan de verkeerde kant van de kam zat.
    const NUT_X = -7.2;
    const HEEL_X = NUT_X + fretX(POV_FRETS + 2);
    const fretPos = (f: number) => NUT_X + fretX(f);
    const slotPos = (f: number) => (f === 0 ? NUT_X - 0.34 : (fretPos(f) + fretPos(f - 1)) / 2);

    const boardLength = HEEL_X - NUT_X + 0.5;
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(boardLength, 0.22, NECK_WIDTH),
      new THREE.MeshStandardMaterial({ color: 0x4a3526, roughness: 0.75 }),
    );
    board.position.set(NUT_X + boardLength / 2 - 0.1, 0, 0);
    root.add(board);

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(boardLength, 0.5, NECK_WIDTH + 0.18),
      new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 0.85 }),
    );
    back.position.set(NUT_X + boardLength / 2 - 0.1, -0.34, 0);
    root.add(back);

    const nut = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.3, NECK_WIDTH),
      new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.5 }),
    );
    nut.position.set(NUT_X - 0.04, 0.06, 0);
    root.add(nut);

    const fretMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, metalness: 0.7, roughness: 0.3 });
    for (let f = 1; f <= POV_FRETS + 1; f++) {
      const fret = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, NECK_WIDTH), fretMat);
      fret.position.set(fretPos(f), 0.13, 0);
      root.add(fret);
    }

    const dotMat = new THREE.MeshStandardMaterial({ color: 0xe4dcc4, roughness: 0.6 });
    for (const f of DOTS) {
      if (f > POV_FRETS) continue;
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), dotMat);
      dot.position.set(slotPos(f), 0.12, 0);
      root.add(dot);
    }
    if (POV_FRETS >= 12) {
      for (const z of [-0.42, 0.42]) {
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), dotMat);
        dot.position.set(slotPos(12), 0.12, z);
        root.add(dot);
      }
    }

    // Snaar 6 (laag) ligt het verst van de camera en komt daardoor bovenin
    // beeld, precies zoals wanneer je zelf naar beneden kijkt.
    const stringZ = (stringNo: number) => (3.5 - stringNo) * (NECK_WIDTH / 6.4);
    const bodyX = HEEL_X + 1.35;
    const bridgeX = bodyX + 0.95;
    const stringStart = NUT_X - 0.1;
    const stringLength = bridgeX - stringStart;
    for (let stringNo = 1; stringNo <= 6; stringNo++) {
      const radius = 0.009 + (stringNo - 1) * 0.005;
      const str = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, stringLength, 6),
        new THREE.MeshStandardMaterial({ color: 0xd8d2c4, metalness: 0.65, roughness: 0.35 }),
      );
      str.rotation.z = Math.PI / 2;
      str.position.set(stringStart + stringLength / 2, 0.19, stringZ(stringNo));
      root.add(str);
    }

    // De kop, voorbij de kam en iets naar achteren gekanteld.
    const headstock = new THREE.Group();
    headstock.position.set(NUT_X - 0.08, 0.02, 0);
    headstock.rotation.z = 0.16;
    const headWood = new THREE.MeshStandardMaterial({ color: 0x6b4c30, roughness: 0.8 });
    const headPlate = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.16, NECK_WIDTH * 0.92), headWood);
    headPlate.position.set(-0.78, -0.02, 0);
    headstock.add(headPlate);

    const pegMat = new THREE.MeshStandardMaterial({ color: 0xd6d2c8, metalness: 0.6, roughness: 0.35 });
    const buttonMat = new THREE.MeshStandardMaterial({ color: 0x2f2a26, roughness: 0.6 });
    for (let i = 0; i < 3; i++) {
      for (const side of [-1, 1]) {
        const px = -0.42 - i * 0.42;
        const pz = side * (NECK_WIDTH * 0.42);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 8), pegMat);
        post.position.set(px, 0.1, pz);
        headstock.add(post);
        const button = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.22), buttonMat);
        button.position.set(px, -0.14, pz * 1.25);
        headstock.add(button);
      }
    }
    root.add(headstock);

    // De noten van de toonsoort
    const boxes = cagedBoxes(songKey);
    const allowed = penta
      ? songKey.mode === "major"
        ? [1, 2, 3, 5, 6]
        : [1, 3, 4, 5, 7]
      : [1, 2, 3, 4, 5, 6, 7];

    const active = shape ? boxes.find((b) => b.shape === shape) : null;

    for (const n of fretboardNotes(songKey)) {
      if (n.degree === null || !allowed.includes(n.degree)) continue;
      if (n.fret > POV_FRETS) continue;
      const inShapes = boxes.filter((b) => n.fret >= b.from && n.fret <= b.to);
      if (active && (n.fret < active.from || n.fret > active.to)) continue;
      const shown = active ? [active] : inShapes;
      if (shown.length === 0) continue;

      // Zonder keuze blijft alles neutraal; kies je een vorm, dan kleurt die.
      const color = active ? SHAPE_COLOR[active.shape] : "#9a866a";
      const sprite = labelSprite(n.name, n.isRoot ? "#241f18" : color, n.isRoot ? color : "#f5efe0");
      sprite.position.set(slotPos(n.fret), 0.34, stringZ(n.string));
      root.add(sprite);
    }

    for (const f of [3, 5, 7, 9, 12]) {
      if (f > POV_FRETS) continue;
      const label = labelSprite(String(f), "#c4b89c", "#efe6d0");
      label.scale.set(0.26, 0.26, 0.26);
      label.position.set(slotPos(f), 0.02, NECK_WIDTH / 2 + 0.3);
      root.add(label);
    }

    // De body ligt plat: het blad wijst omhoog, net als bij de hals. Eerder
    // stond de cilinder op zijn kant, waardoor het een wiel leek.
    const BODY_TOP = -0.02;
    const bodyDepth = 0.42;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(1.85, 1.85, bodyDepth, 34),
      new THREE.MeshStandardMaterial({ color: 0xb5813f, roughness: 0.62 }),
    );
    body.position.set(bodyX + 0.25, BODY_TOP - bodyDepth / 2, 0);
    root.add(body);

    const soundhole = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 26),
      new THREE.MeshStandardMaterial({ color: 0x241a11, roughness: 0.95 }),
    );
    soundhole.rotation.x = -Math.PI / 2;
    soundhole.position.set(bodyX - 0.25, BODY_TOP + 0.005, 0);
    root.add(soundhole);

    const rosette = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.035, 8, 30),
      new THREE.MeshStandardMaterial({ color: 0x7a5a34, roughness: 0.7 }),
    );
    rosette.rotation.x = -Math.PI / 2;
    rosette.position.set(bodyX - 0.25, BODY_TOP + 0.01, 0);
    root.add(rosette);

    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.22, NECK_WIDTH + 0.25),
      new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.8 }),
    );
    bridge.position.set(bridgeX, BODY_TOP + 0.09, 0);
    root.add(bridge);

    // De camera staat waar je hoofd staat: boven de body, aan jouw kant, en
    // kijkt langs de hals naar de kam.
    // De camera draait om een punt halverwege de hals: azimut om de verticale
    // as, hoogte eroverheen, en de afstand als zoom.
    const target = new THREE.Vector3(NUT_X + 2.4, -0.15, 0);

    if (!view.current) {
      const home = new THREE.Vector3(bodyX + 1.1, 3.3, 2.35).sub(target);
      const r = home.length();
      view.current = { az: Math.atan2(home.x, home.z), el: Math.asin(home.y / r), r };
    }

    function place() {
      const v = view.current!;
      camera.position.set(
        target.x + v.r * Math.cos(v.el) * Math.sin(v.az),
        target.y + v.r * Math.sin(v.el),
        target.z + v.r * Math.cos(v.el) * Math.cos(v.az),
      );
      camera.lookAt(target);
    }
    place();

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

    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    function onDown(e: PointerEvent) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    }
    function onMove(e: PointerEvent) {
      if (!dragging) return;
      const v = view.current!;
      v.az -= (e.clientX - lastX) * 0.006;
      // Niet onder de gitaar door en niet recht van boven.
      v.el = Math.max(-0.15, Math.min(1.25, v.el + (e.clientY - lastY) * 0.005));
      lastX = e.clientX;
      lastY = e.clientY;
      place();
    }
    function onUp() {
      dragging = false;
    }
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      // Trackpad-knijpen komt binnen als wheel met ctrlKey; beide voelen gelijk.
      const v = view.current!;
      const step = e.ctrlKey ? e.deltaY * 0.012 : e.deltaY * 0.0016;
      v.r = Math.max(2.6, Math.min(17, v.r * (1 + step)));
      place();
    }
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointercancel", onUp);

    let raf = 0;
    function frame() {
      raf = requestAnimationFrame(frame);
      renderer.render(scene, camera);
    }
    frame();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("wheel", onWheel);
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
  }, [songKey, shape, penta]);

  return <div ref={host} className={className} style={style} />;
}
