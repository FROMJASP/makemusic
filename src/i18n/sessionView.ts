// Session View (docs/sessionview.md). Alleen Engels, zoals de rest van de app.
export const SV = {
  title: "Session",
  close: "Close",
  rec: "Rec",
  recHint: "Arrangement record: what you launch is written to the timeline when you stop",
  stopAll: "Stop all",
  back: "Back to arrangement",
  backHint: "Every track plays its timeline again from the next bar",
  addScene: "+ Scene",
  sceneHint: "Launch this row on the next bar",
  stopHint: "Stop this track on the next bar",
  remove: "Remove clip",
  send: "Send to session",
  sent: (track: string) => `In the session on ${track}`,
  appOnly: "The session plays in the desktop app",
};
