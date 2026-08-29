import { CornerVine } from "@/components/Character";

/** De perkamentkaart waarin de quest-schermen staan. */
export function PanelPage({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-7">
      <div className="panel rise relative overflow-hidden p-5 sm:p-7">
        <CornerVine corner="tl" />
        <CornerVine corner="br" />
        <div className="relative">{children}</div>
      </div>
    </div>
  );
}
