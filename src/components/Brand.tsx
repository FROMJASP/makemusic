// Het merk: de OMD-meter en het woord, "OhMy" licht en "DAW" vet.

export function Brand({ className = "brand" }: { className?: string }) {
  return (
    <span className={className}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/omd.svg" alt="" className="brand-mark" />
      <span className="brand-word">OhMy<b>DAW</b></span>
      {/* We bouwen nog volop: zeg dat overal waar het merk staat. Weg bij de eerste echte versie. */}
      <span className="brand-stage" title="OhMyDAW is in pre-alpha: things change and break often.">pre-alpha</span>
    </span>
  );
}
