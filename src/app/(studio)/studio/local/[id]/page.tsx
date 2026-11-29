import { notFound } from "next/navigation";
import { accountOf, currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { LocalStudio } from "@/components/studio/LocalStudio";

export const dynamic = "force-dynamic";

/** Een project dat alleen op deze computer staat. De browser haalt het zelf uit zijn opslag. */
export default async function LocalStudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await currentUser();
  return <LocalStudio id={id} lang={await getLang()} account={user ? await accountOf(user) : null} />;
}
