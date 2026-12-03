import type { Viewport } from "next";
import { Tablet } from "@/components/studio/Tablet";

// OhMyDAW op de tablet (docs/tablet.md): Edit en mixer van het project dat in de app open staat.
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: "cover", themeColor: "#1c1c1d" };

export default function Page() {
  return <Tablet />;
}
