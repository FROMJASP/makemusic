import type { Metadata, Viewport } from "next";
import { Phone } from "@/components/remote/Phone";

// OhMyDAW op telefoon en tablet (docs/remote.md). In de app serveert de server van
// Remote deze pagina; hier staat hij voor ontwikkelen en de headless test.
export const metadata: Metadata = { title: "OhMyDAW Remote", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "OhMyDAW", statusBarStyle: "black-translucent" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover", themeColor: "#1c1c1d" };

export default function RemotePage() {
  return <Phone />;
}
