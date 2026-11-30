// Er staat nooit meer dan één menu in de kopbalk open: wie opengaat, zegt het,
// en de rest gaat dicht.

const EVENT = "studio:menu";

export function announceMenu(id: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
}

/** Luister of een ander menu openging; geeft een opruimfunctie terug. */
export function onOtherMenu(id: string, close: () => void) {
  const f = (e: Event) => {
    if ((e as CustomEvent<string>).detail !== id) close();
  };
  window.addEventListener(EVENT, f);
  return () => window.removeEventListener(EVENT, f);
}
