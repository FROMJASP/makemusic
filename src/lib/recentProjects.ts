// Projectmappen die op deze computer open zijn geweest, nieuwste eerst. Per
// computer, zoals "Recent" in Pro Tools en Logic. Alleen pad, titel en tijd.

const KEY = "ohmydaw-recent";
const MAX = 30;

export interface Recent {
  file: string;
  title: string;
  openedAt: string;
}

export function recentProjects(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as Recent[];
    return Array.isArray(v) ? v.filter((r) => r && typeof r.file === "string") : [];
  } catch {
    return [];
  }
}

function save(list: Recent[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {}
}

export function rememberRecent(file: string, title: string) {
  save([{ file, title, openedAt: new Date().toISOString() }, ...recentProjects().filter((r) => r.file !== file)]);
}

export function forgetRecent(file: string) {
  save(recentProjects().filter((r) => r.file !== file));
}

/** Het adres in de studio voor een projectbestand. */
export const fileHref = (file: string) => `/studio/file?path=${encodeURIComponent(file)}`;
