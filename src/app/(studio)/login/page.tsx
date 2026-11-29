import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { LoginForm } from "@/components/studio/LoginForm";
import { enabledProviders } from "@/lib/oauth";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; new?: string; error?: string }> }) {
  const { next, new: fresh, error } = await searchParams;
  if (await currentUser()) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/studio");
  return <LoginForm lang={await getLang()} next={next ?? "/studio"} startNew={fresh === "1"} providers={enabledProviders()} error={error === "oauth" || error === "denied" ? error : undefined} />;
}
