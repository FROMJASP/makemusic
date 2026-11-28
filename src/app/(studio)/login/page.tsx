import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getLang } from "@/i18n/server";
import { LoginForm } from "@/components/studio/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; new?: string }> }) {
  const { next, new: fresh } = await searchParams;
  if (await currentUser()) redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/studio");
  return <LoginForm lang={await getLang()} next={next ?? "/studio"} startNew={fresh === "1"} />;
}
