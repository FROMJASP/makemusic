import { getLang } from "@/i18n/server";
import { RemoteEdit } from "@/components/studio/RemoteEdit";

/** Een extra Edit- of Mix-venster (docs/vensters.md). Het project komt van het hoofdvenster. */
export default async function WindowPage() {
  const lang = await getLang();
  return <RemoteEdit lang={lang} />;
}
