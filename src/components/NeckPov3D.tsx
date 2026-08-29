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
    const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 100);

    scene.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5a3e, 1.1));
    const key = new THREE.DirectionalLight(0xfff1d6, 1.5);
    key.position.set(2, 6, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    fill.position.set(-4, 2, 3);
    scene.add(fill);

    const root = new THREE.Group();
    scene.add(root);

    // De hals loopt van de kam (x = 0) weg naar de kop (x negatief).
    const neckEnd = -fretX(POV_FRETS + 1) - 0.5;
    const boardLength = Math.abs(neckEnd);

    const board = new THREE.Mesh(
      new THREE.BoxGeometry(boardLength, 0.22, NECK_WIDTH),
      new THREE.MeshStandardMaterial({ color: 0x4a3526, roughness: 0.75 }),
    );
    board.position.set(neckEnd / 2, 0, 0);
    root.add(board);

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(boardLength, 0.5, NECK_WIDTH + 0.18),
      new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 0.85 }),
    );
    back.position.set(neckEnd / 2, -0.34, 0);
    root.add(back);

    // Kam en frets
    const nut = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.3, NECK_WIDTH),
      new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.5 }),
    );
    nut.position.set(0.02, 0.06, 0);
    root.add(nut);

    const fretMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, metalness: 0.7, roughness: 0.3 });
    for (let f = 1; f <= POV_FRETS + 1; f++) {
      const fret = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, NECK_WIDTH), fretMat);
      fret.position.set(-fretX(f), 0.13, 0);
      root.add(fret);
    }

    // Posities in het hout
    const dotMat = new THREE.MeshStandardMaterial({ color: 0xe4dcc4, roughness: 0.6 });
    for (const f of DOTS) {
      if (f > POV_FRETS) continue;
      const mid = -(fretX(f) + fretX(f - 1)) / 2;
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 12), dotMat);
      dot.position.set(mid, 0.12, 0);
      root.add(dot);
    }
    if (POV_FRETS >= 12) {
      const mid = -(fretX(12) + fretX(11)) / 2;
      for (const z of [-0.45, 0.45]) {
        const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.02, 12), dotMat);
        dot.position.set(mid, 0.12, z);
        root.add(dot);
      }
    }

    // Snaar 6 (laag) ligt het verst van de camera en komt daardoor bovenin
    // beeld, precies zoals in een opname vanaf het hoofd van de speler.
    const stringZ = (stringNo: number) => (3.5 - stringNo) * (NECK_WIDTH / 6.4);
    for (let stringNo = 1; stringNo <= 6; stringNo++) {
      const radius = 0.009 + (stringNo - 1) * 0.005;
      const str = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, boardLength + 2.4, 6),
        new THREE.MeshStandardMaterial({ color: 0xd8d2c4, metalness: 0.65, roughness: 0.35 }),
      );
      str.rotation.z = Math.PI / 2;
      str.position.set(neckEnd / 2 + 1.1, 0.19, stringZ(stringNo));
      root.add(str);
    }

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

      const color = SHAPE_COLOR[shown[0].shape];
      const x = n.fret === 0 ? 0.28 : -(fretX(n.fret) + fretX(n.fret - 1)) / 2;
      const sprite = labelSprite(n.name, n.isRoot ? "#241f18" : color, n.isRoot ? color : "#f5efe0");
      sprite.position.set(x, 0.34, stringZ(n.string));
      root.add(sprite);
    }

    // Alleen de fretnummers die op een echte hals gemarkeerd staan.
    for (const f of [3, 5, 7, 9, 12]) {
      if (f > POV_FRETS) continue;
      const mid = -(fretX(f) + fretX(f - 1)) / 2;
      const label = labelSprite(String(f), "#c4b89c", "#efe6d0");
      label.scale.set(0.26, 0.26, 0.26);
      label.position.set(mid, 0.02, NECK_WIDTH / 2 + 0.3);
      root.add(label);
    }

    // Een stukje van de body rechtsonder, zodat het voelt als je eigen gitaar.
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.55, 0.45, 28),
      new THREE.MeshStandardMaterial({ color: 0xb5813f, roughness: 0.62 }),
    );
    body.rotation.x = Math.PI / 2;
    body.position.set(2.3, -0.34, 0.5);
    root.add(body);

    const soundhole = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 24),
      new THREE.MeshStandardMaterial({ color: 0x2c1f14, roughness: 0.9 }),
    );
    soundhole.rotation.x = -Math.PI / 2;
    soundhole.position.set(2.0, -0.1, 0.42);
    root.add(soundhole);

    // Camera op ooghoogte van de speler, kijkend langs de hals naar de kop.
    // De camera staat waar je hoofd staat: boven de body, aan jouw kant van de
    // gitaar, kijkend schuin naar links langs de hals. Daardoor ligt de lage E
    // bovenin beeld, precies zoals wanneer je zelf naar beneden kijkt.
    camera.position.set(3.9, 4.1, 2.6);
    camera.lookAt(-3.4, -0.3, 0.05);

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
    let yaw = 0;
    let pitch = 0;

    function onDown(e: PointerEvent) {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      renderer.domElement.setPointerCapture(e.pointerId);
    }
    function onMove(e: PointerEvent) {
      if (!dragging) return;
      yaw += (e.clientX - lastX) * 0.004;
      pitch = Math.max(-0.35, Math.min(0.5, pitch + (e.clientY - lastY) * 0.003));
      lastX = e.clientX;
      lastY = e.clientY;
    }
    function onUp() {
      dragging = false;
    }
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointercancel", onUp);

    let raf = 0;
    function frame() {
      raf = requestAnimationFrame(frame);
      root.rotation.y = yaw;
      root.rotation.z = pitch * 0.4;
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
  }, [songKey, shape, penta]);

  return <div ref={host} className={className} style={style} />;
}
