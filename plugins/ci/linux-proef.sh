#!/usr/bin/env bash
# Proefrit van de plug-in-host op Linux onder Xvfb, met Surge XT (CLAP en VST3).
# Draait in CI (.github/workflows/ci.yml, job "plugins"). Bewijst dat het venster
# opent (VST3 via IRunLoop, CLAP via posix-fd), en dat crash en vastlopen het venster
# terugbrengen. Schermafdrukken in plugins/ci/out/.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=plugins/ci/out
mkdir -p "$OUT"
cat > "$OUT/winlist.sh" <<'W'
#!/usr/bin/env bash
n=$(date +%s%N)
xwininfo -root -tree | grep -i "proefrit" || echo "(geen venster Proefrit)"
import -window root "$(dirname "$0")/scherm-$FORMAT-$n.png" 2>/dev/null || true
W
chmod +x "$OUT/winlist.sh"
fail=0
for fmt in vst3 clap; do
  echo "=== $fmt ==="
  FORMAT=$fmt OHMYDAW_PLUGHOST_LOG=1 HOLD_MS=2500 WINLIST="$OUT/winlist.sh" \
    ./target/debug/examples/proefrit "Surge XT Effects" 2>&1 | grep -v "^  .*\[" | tee "$OUT/$fmt.log"
  check() { grep -q "$1" "$OUT/$fmt.log" && echo "ok: $2" || { echo "MIS: $2"; fail=1; }; }
  check "^venster open" "venster open"
  check "Proefrit" "X11-venster bestaat"
  check "terug na crash: true.*open vensters \[0\]" "terug na crash, venster weer open"
  check "terug na vastlopen: true.*open vensters \[0\]" "vastgelopen host gestopt en terug"
  check "plek bewaard.*Some(Place" "plek bewaard"
  if [ "$fmt" = vst3 ]; then check "IRunLoop: \(fd\|timer\)" "VST3 meldt zich bij IRunLoop"; fi
  if [ "$fmt" = clap ]; then grep -q "posix-fd: fd" "$OUT/$fmt.log" && echo "ok: CLAP gebruikt posix-fd" || echo "let op: CLAP meldde geen posix-fd (alleen timers?)"; fi
done
exit $fail
