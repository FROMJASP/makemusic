import { accountOf, currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { FileStudio } from "@/components/studio/FileStudio";

export const dynamic = "force-dynamic";

/** Een project uit een map op schijf (alleen in de desktop-app). */
export default async function FileStudioPage({ searchParams }: { searchParams: Promise<{ path?: string }> }) {
  const { path } = await searchParams;
  const user = await currentUser();
  return <FileStudio path={path ?? ""} lang={await getLang()} account={user ? await accountOf(user) : null} />;
}
