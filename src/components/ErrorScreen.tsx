"use client";

// Ons eigen foutscherm in plaats van "This page couldn't load" van Next.js: het
// zegt wat er misging, stuurt dat naar de server (/api/client-error) en laat je
// de details kopiëren. Gebruikt door app/global-error.tsx en (studio)/error.tsx.

import { useEffect, useState } from "react";

async function appVersion(): Promise<string> {
  try {
    if (!("__TAURI_INTERNALS__" in window)) return "browser";
    const m = await import("@tauri-apps/api/app");
    return `app ${await m.getVersion()}`;
  } catch {
    return "app ?";
  }
}

export function ErrorScreen({ error, retry }: { error: Error & { digest?: string }; retry?: () => void }) {
  const [copied, setCopied] = useState(false);
  const [app, setApp] = useState("");
  const details = `${error.name}: ${error.message}${error.digest ? `\ndigest ${error.digest}` : ""}\n${typeof location !== "undefined" ? location.href : ""}\n${app}\n\n${error.stack ?? ""}`;

  useEffect(() => {
    let sent = false;
    void appVersion().then((v) => {
      setApp(v);
      if (sent) return;
      sent = true;
      void fetch("/api/client-error", {
        method: "POST",
        body: JSON.stringify({ message: `${error.name}: ${error.message}`, stack: error.stack, digest: error.digest, url: location.href, app: v }),
      }).catch(() => {});
    });
  }, [error]);

  const btn: React.CSSProperties = { font: "inherit", fontSize: 13, fontWeight: 600, padding: "7px 14px", borderRadius: 5, border: "1px solid #3a3a3d", background: "#2a2a2c", color: "#eee", cursor: "var(--cur-pointer, pointer)" };
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0b0c", color: "#e8e8e8", fontFamily: "system-ui, -apple-system, sans-serif", padding: 24 }}>
      <div style={{ width: "min(560px, 100%)", display: "grid", gap: 12 }}>
        <h1 style={{ margin: 0, fontSize: 20 }}>Something went wrong</h1>
        <p style={{ margin: 0, color: "#a8a8ad", fontSize: 14, lineHeight: 1.5 }}>
          OhMyDAW ran into an error. It has been reported. Your project is saved; reloading usually gets you going again.
        </p>
        <pre style={{ margin: 0, padding: 12, maxHeight: 180, overflow: "auto", background: "#151517", border: "1px solid #2a2a2d", borderRadius: 6, fontSize: 12, color: "#ff9d94", whiteSpace: "pre-wrap", userSelect: "text" }}>
          {error.name}: {error.message}
        </pre>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button style={{ ...btn, background: "#e8e8e8", color: "#111", borderColor: "#e8e8e8" }} onClick={() => location.reload()}>Reload</button>
          {retry && <button style={btn} onClick={() => retry()}>Try again</button>}
          <button style={btn} onClick={() => (history.length > 1 ? history.back() : location.replace(location.origin + "/studio"))}>Back</button>
          <button
            style={btn}
            onClick={() =>
              void navigator.clipboard?.writeText(details).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              })
            }
          >
            {copied ? "Copied" : "Copy details"}
          </button>
        </div>
      </div>
    </div>
  );
}
