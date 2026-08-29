"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { SpiritSpec } from "@/content/keys";
import { Motion } from "@/content/challenges";
import { buildSpirit, Cosmetics } from "@/lib/spiritMesh";

export type { Cosmetics, Eyewear } from "@/lib/spiritMesh";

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
