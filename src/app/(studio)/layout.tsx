import { Inter } from "next/font/google";
import "./studio.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

/** De studio: geen tabbladen of figuurtjes van de app, het hele venster is de DAW. */
export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return <div className={inter.variable}>{children}</div>;
}
