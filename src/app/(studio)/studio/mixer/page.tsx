import { getLang } from "@/i18n/server";
import { RemoteMix } from "@/components/studio/RemoteMix";

/** Het Mix-venster als los venster, voor een tweede scherm. Het project zelf staat in het hoofdvenster. */
export default async function MixerPage() {
  const lang = await getLang();
  return <RemoteMix lang={lang} />;
}
