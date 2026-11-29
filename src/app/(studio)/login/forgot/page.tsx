import { getLang } from "@/i18n/server";
import { ForgotForm } from "@/components/studio/ResetForms";

export const dynamic = "force-dynamic";

export default async function ForgotPage() {
  return <ForgotForm lang={await getLang()} />;
}
