// Is er iemand ingelogd, voor het bewaren van indeling, workspaces en templates op de server
// (/api/prefs)? Zonder account weigert de server met 401; dat gaf bij elke wijziging een
// foutregel in de console (bugjacht 4-12-2026). Projects en het hoofd-Edit-venster melden het
// (`setPrefsAccount`); een venster dat het niet weet (een extra venster) probeert het gewoon,
// en een 401 zet het hier uit tot iemand inlogt.

let signedIn: boolean | null = null;

export function setPrefsAccount(on: boolean): void {
  signedIn = on;
}

/** Mag er naar /api/prefs: ingelogd, of onbekend. */
export function prefsAllowed(): boolean {
  return signedIn !== false;
}

/** Na een antwoord van /api/prefs: een 401 betekent geen account. */
export function notePrefsResponse(r: Response): Response {
  if (r.status === 401) signedIn = false;
  return r;
}
