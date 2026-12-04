// Spraak naar tekst (docs/stt.md). Alleen Engels, zoals de rest van de app.
export const STT = {
  menu: "Transcribe",
  trackMenu: "Transcribe track",
  appOnly: "Transcribe works in the desktop app",
  askModel: (mb: number) => `Transcribing needs a speech model (${mb} MB). It is downloaded once and stays on this computer; your audio never leaves it.`,
  askTitle: "Download speech model",
  download: "Download",
  downloading: "Downloading the speech model",
  transcribing: "Transcribing",
  cancel: "Cancel",
  failed: "Transcribing failed",
  nothing: "No speech found",
  done: (n: number) => `${n} lines in Notes`,
};
