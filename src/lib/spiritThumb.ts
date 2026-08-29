// Miniaturen van de figuren: één keer in 3D gerenderd en daarna als plaatje
// hergebruikt. Zo staat overal hetzelfde model, ook in lijsten waar je geen
// vierentwintig WebGL-vensters kunt openzetten.

import * as THREE from "three";
import { SpiritSpec } from "@/content/keys";
import { buildSpirit } from "./spiritMesh";

const cache = new Map<string, string>();
let renderer: THREE.WebGLRenderer | null = null;

function getRenderer(size: number): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
  }
  renderer.setPixelRatio(2);
  renderer.setSize(size, size, false);
  return renderer;
}

/** Rendert het figuur één keer en geeft een data-URL terug. */
export function spiritThumb(id: string, spec: SpiritSpec, size = 128): string | null {
  if (typeof window === "undefined") return null;
  const key = `${id}@${size}`;
  const hit = cache.get(key);
  if (hit) return hit;

  try {
    const gl = getRenderer(size);
    const scene = new THREE.Scene();

    const tall = spec.silhouette === "tower" ? 1.3 : spec.silhouette === "beast" ? 0.85 : 1;
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
    camera.position.set(0.3, 1.05 * tall, 4.5 + tall * 0.6);
    camera.lookAt(0, 0.6 * tall, 0);

    scene.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5a3e, 0.95));
    const key1 = new THREE.DirectionalLight(0xfff1d6, 2);
    key1.position.set(3.4, 5.2, 3.2);
    scene.add(key1);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
    fill.position.set(-3.5, 1.6, 2.2);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(new THREE.Color(spec.colors[2]), 1);
    rim.position.set(-1.6, 2.6, -3.4);
    scene.add(rim);

    const { root } = buildSpirit(spec);
    root.position.y = -0.55;
    scene.add(root);

    gl.render(scene, camera);
    const url = gl.domElement.toDataURL("image/png");

    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mm = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mm)) mm.forEach((x) => x.dispose());
      else mm?.dispose();
    });

    cache.set(key, url);
    return url;
  } catch {
    return null;
  }
}
