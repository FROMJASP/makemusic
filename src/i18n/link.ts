/** Teksten van Ableton Link (docs/link.md). Zo weinig mogelijk: de knop zegt LINK en het aantal apps. */
export const LINK = {
  title: "Ableton Link",
  on: "Link",
  startStop: "Start/Stop Sync",
  peers: (n: number) => (n === 1 ? "1 app connected" : `${n} apps connected`),
};
