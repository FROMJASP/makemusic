import { notFound } from "next/navigation";
import { ParityRunner } from "@/components/dev/ParityRunner";

// Alleen buiten productie: de vergelijking van de motor met de browser
// (scripts/parity.mjs). Rekent een vast proefproject uit zoals de export dat doet.
export default function ParityPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <ParityRunner />;
}
