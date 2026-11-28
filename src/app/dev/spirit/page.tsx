import { notFound } from "next/navigation";
import { SpiritRender } from "./SpiritRender";

/**
 * Alleen lokaal: één figuurtje groot op een doorzichtige achtergrond, om er
 * beeldmateriaal van te maken (ontwerpborden, de site). /dev/spirit?key=C
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { key } = await searchParams;
  return <SpiritRender keyId={key ?? "C"} />;
}
