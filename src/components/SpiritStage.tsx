"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import * as THREE from "three";
import { SpiritSpec } from "@/content/keys";
import { buildSpirit } from "@/lib/spiritMesh";

/**
 * Eén WebGL-venster voor alle figuurtjes op de pagina. Een browser geeft je maar
 * een handvol contexten, dus vierentwintig losse canvassen kan niet. In plaats
 * daarvan tekent dit ene canvas elk figuur in het rechthoekje van zijn eigen
 * kaartje, met scissor. Zo leeft elk model echt in plaats van een foto te zijn.
 */

interface Item {
  el: HTMLElement;
  spec: SpiritSpec;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  bob: THREE.Group;
  aura: THREE.Group;
  seed: number;
  /** Alleen het figuur waar je overheen gaat beweegt; de rest staat stil. */
  hover: boolean;
  /** Waar het blokje stond toen we het figuur er voor het laatst in tekenden. */
  rect: DOMRectReadOnly;
}

interface Stage {
  add: (el: HTMLElement, spec: SpiritSpec) => () => void;
}

const StageContext = createContext<Stage | null>(null);

function makeScene(spec: SpiritSpec) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);

  scene.add(new THREE.HemisphereLight(0xfff4dc, 0x6b5a3e, 0.95));
  const key = new THREE.DirectionalLight(0xfff1d6, 2);
  key.position.set(3.4, 5.2, 3.2);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5);
  fill.position.set(-3.5, 1.6, 2.2);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(new THREE.Color(spec.colors[2]), 1);
  rim.position.set(-1.6, 2.6, -3.4);
  scene.add(rim);

  const { root, bob, aura } = buildSpirit(spec);
  root.position.y = -0.55;
  scene.add(root);

  // Camera om het figuur heen zetten in plaats van een vaste afstand: een
  // toren en een kleine bol vullen anders heel verschillende stukken beeld.
  // De aura telt niet mee, die zou het figuur wegduwen.
  const box = new THREE.Box3().setFromObject(bob);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const reach = Math.max(size.x, size.y * 1.06);
  const dist = (reach / 2 / Math.tan((34 / 2) * (Math.PI / 180))) * 1.16;
  camera.position.set(center.x + dist * 0.1, center.y + dist * 0.11, center.z + dist);
  camera.lookAt(center);

  return { scene, camera, bob, aura };
}

export function SpiritStage({ children }: { children: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const items = useRef<Item[]>([]);
  // Opnieuw tekenen hoeft alleen als er iets verschoven of veranderd is.
  const dirty = useRef(true);
  const api = useRef<Stage>({
    add: (el, spec) => {
      const built = makeScene(spec);
      const item: Item = {
        el,
        spec,
        seed: items.current.length * 1.7,
        hover: false,
        rect: new DOMRect(),
        ...built,
      };
      const enter = () => {
        item.hover = true;
      };
      const leave = () => {
        item.hover = false;
        item.bob.position.y = 0;
        item.bob.rotation.y = 0;
        dirty.current = true;
      };
      el.addEventListener("pointerenter", enter);
      el.addEventListener("pointerleave", leave);
      dirty.current = true;

      items.current.push(item);
      return () => {
        el.removeEventListener("pointerenter", enter);
        el.removeEventListener("pointerleave", leave);
        dirty.current = true;
        items.current = items.current.filter((i) => i !== item);
        built.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          const mm = m.material as THREE.Material | THREE.Material[] | undefined;
          if (Array.isArray(mm)) mm.forEach((x) => x.dispose());
          else mm?.dispose();
        });
      };
    },
  });

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.autoClear = false;
    // Zonder expliciete alpha wist het canvas naar zwart en verdween de pagina.
    renderer.setClearColor(0x000000, 0);
    el.appendChild(renderer.domElement);
    Object.assign(renderer.domElement.style, {
      position: "fixed",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none",
    });

    function resize() {
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      dirty.current = true;
    }
    resize();
    window.addEventListener("resize", resize);

    // Scrollen verplaatst de kaartjes, dus dan moet er opnieuw getekend worden.
    const onScroll = () => {
      dirty.current = true;
    };
    window.addEventListener("scroll", onScroll, true);

    const clock = new THREE.Clock();
    let raf = 0;
    let last = 0;

    function frame() {
      raf = requestAnimationFrame(frame);
      const t = clock.getElapsedTime();
      if (t - last < 1 / 30) return;
      last = t;

      // Kaartjes komen binnen met een animatie: ze schuiven omhoog terwijl ze
      // scherper worden. Dit canvas ligt er los overheen, dus als we niet elke
      // keer opmeten waar een blokje nu staat, blijft het figuur op de plek van
      // de eerste tekening hangen en springt het later ineens goed. Meten is
      // goedkoop zolang er niets verandert; de browser heeft het antwoord al.
      let shifted = false;
      for (const item of items.current) {
        const r = item.el.getBoundingClientRect();
        if (
          r.left !== item.rect.left ||
          r.top !== item.rect.top ||
          r.width !== item.rect.width ||
          r.height !== item.rect.height
        ) {
          shifted = true;
        }
        item.rect = r;
      }

      // Stilstaande figuurtjes hoeven niet opnieuw getekend te worden. Alleen
      // als er iets verschoven is of als er eentje beweegt onder de muis.
      const moving = items.current.some((i) => i.hover);
      if (!dirty.current && !moving && !shifted) return;
      dirty.current = false;

      const h = window.innerHeight;
      renderer.setScissorTest(false);
      renderer.clear(true, true, true);
      renderer.setScissorTest(true);

      for (const item of items.current) {
        const r = item.rect;
        if (r.width < 4 || r.bottom < 0 || r.top > h || r.right < 0 || r.left > window.innerWidth) {
          continue;
        }
        if (item.hover) {
          item.bob.position.y = Math.sin(t * 1.6) * 0.06;
          item.bob.rotation.y = t * 1.1;
          item.aura.rotation.y = t * 0.4;
        }

        const x = Math.round(r.left);
        const y = Math.round(h - r.bottom);
        const w = Math.round(r.width);
        const hh = Math.round(r.height);
        renderer.setViewport(x, y, w, hh);
        renderer.setScissor(x, y, w, hh);
        item.camera.aspect = w / hh;
        item.camera.updateProjectionMatrix();
        renderer.render(item.scene, item.camera);
      }
    }
    frame();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <StageContext.Provider value={api.current}>
      <div ref={host} className="pointer-events-none fixed inset-0 z-30" aria-hidden />
      {children}
    </StageContext.Provider>
  );
}

/** Plek waar één figuur getekend wordt. Zelf leeg; het canvas doet het werk. */
export function SpiritLive({ spec, size = 48 }: { spec: SpiritSpec; size?: number }) {
  const stage = useContext(StageContext);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!stage || !box.current) return;
    return stage.add(box.current, spec);
  }, [stage, spec]);

  // pointerEvents aan, anders merkt het blokje de muis niet op.
  return <div ref={box} style={{ width: size, height: size, pointerEvents: "auto" }} aria-hidden />;
}
