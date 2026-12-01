"use client";

// Een fout die zelfs de layout onderuit haalt: ons eigen scherm, met html en body.
import { ErrorScreen } from "@/components/ErrorScreen";

export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <ErrorScreen error={error} retry={retry} />
      </body>
    </html>
  );
}
