import { Inter } from "next/font/google";
import "./site.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

/** De landingspagina, in dezelfde donkere stijl als de studio. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <div className={inter.variable}>{children}</div>;
}
