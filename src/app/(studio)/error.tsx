"use client";

// Een fout in de studio: ons eigen scherm met de oorzaak, gemeld aan de server.
import { ErrorScreen } from "@/components/ErrorScreen";

export default function StudioError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
