// Teksten voor sends en aux-sporen (alleen Engels, zie CLAUDE.md).
export const SENDS = {
  sends: "SENDS",
  sendTo: "SEND TO",
  newAux: { reverb: "New aux with Reverb", delay: "New aux with Delay" },
  auxName: { reverb: "Reverb", delay: "Delay" },
  pre: "Pre fader",
  off: "Off",
  pan: "Pan",
  remove: "Remove send",
  showAuto: "Show automation",
  aux: "AUX",
  /** In de tooltip: naam, niveau, pan. */
  slotTitle: (name: string, db: string, pan: string, pre: boolean, off: boolean) => `${name}  ${db} dB  ${pan}${pre ? "  pre" : ""}${off ? "  (off)" : ""}`,
  autoLabel: (name: string) => `Send ${name}`,
};
