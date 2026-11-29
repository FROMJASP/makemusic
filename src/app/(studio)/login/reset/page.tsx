import { getLang } from "@/i18n/server";
import { ResetForm } from "@/components/studio/ResetForms";

export const dynamic = "force-dynamic";

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <ResetForm lang={await getLang()} token={token ?? ""} />;
}
