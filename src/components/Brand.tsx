// Het merk: de OMD-meter en het woord, "OhMy" licht en "DAW" vet.

export function Brand({ className = "brand" }: { className?: string }) {
  return (
    <span className={className}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/omd.svg" alt="" className="brand-mark" />
      <span className="brand-word">OhMy<b>DAW</b></span>
    </span>
  );
}
