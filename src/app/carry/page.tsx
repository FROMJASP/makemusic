// Alleen voor de verhuizing van een oude app naar het eigen scherm (src/lib/carry.ts):
// een verborgen venster van de nieuwe app opent deze pagina op ohmydaw.com.
import { CarryPage } from "@/components/CarryPage";

export const metadata = { robots: { index: false } };

export default function Carry() {
  return <CarryPage />;
}
