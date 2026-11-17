#!/usr/bin/env bash
# Official gate: the hermetic F1 acceptance, one at a time on the machine, with measurements. (bash)
#
#   scripts/gate.sh --task [--out DIR]          task branch: the artifact-manifest step does NOT fail the gate
#   scripts/gate.sh --integration [--out DIR]   complete, manifest included
#
# Exit: 0 PASS, 1 FAIL, 2 NOT_VERIFIED. A red gate whose lowest MemAvailable was under 400 MB is NOT_VERIFIED (FIRST-WAVE s7).
# Queue: flock on GATE_LOCK (default /worktrees/.ck-gate.lock when /worktrees exists, else ${TMPDIR:-/tmp}/ck-gate-<uid>.lock).
# Needs the Bun from .bun-version on PATH (the acceptance runs through scripts/cockpit). Installs nothing, no network.
# Test-only overrides (never set in real use): GATE_TEST_ACCEPT_CMD (receives the out dir as $1),
#   GATE_TEST_MEMINFO (file read instead of /proc/meminfo), GATE_TEST_PROCS (file read instead of ps), GATE_SAMPLE_SECS.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODE=""; OUT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --task) MODE=task ;;
    --integration) MODE=integration ;;
    --out) shift; OUT="${1:-}" ;;
    *) echo "uso: scripts/gate.sh (--task|--integration) [--out DIR]" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$MODE" ] || { echo "uso: scripts/gate.sh (--task|--integration) [--out DIR]" >&2; exit 2; }

if [ -n "${GATE_LOCK:-}" ]; then LOCK="$GATE_LOCK"
elif [ -d /worktrees ]; then LOCK=/worktrees/.ck-gate.lock
else LOCK="${TMPDIR:-/tmp}/ck-gate-$(id -u).lock"; fi
SAMPLE="${GATE_SAMPLE_SECS:-2}"
MEMINFO="${GATE_TEST_MEMINFO:-/proc/meminfo}"
mem_mb() { awk '/MemAvailable/{print int($2/1024); f=1} END{if(!f) print -1}' "$MEMINFO" 2>/dev/null; }
load1() { cut -d' ' -f1 /proc/loadavg; }
zombies() {
  if [ -n "${GATE_TEST_PROCS:-}" ]; then cat "$GATE_TEST_PROCS"; else ps -eo stat=,comm= ; fi |
    awk '$1 ~ /^Z/ && tolower($2) ~ /chrom/ {n++} END{print n+0}'
}
zombies_all() {
  if [ -n "${GATE_TEST_PROCS:-}" ]; then cat "$GATE_TEST_PROCS"; else ps -eo stat=,comm= ; fi | awk '$1 ~ /^Z/ {n++} END{print n+0}'
}
pid_max() { cat "${GATE_TEST_PIDMAX:-/proc/sys/kernel/pid_max}" 2>/dev/null || echo 0; }
now() { date +%s; }

[ -n "$OUT" ] || OUT="$ROOT/.cache/gate/$MODE-$(date -u +%Y%m%dT%H%M%SZ)-$$"
mkdir -p "$OUT" || exit 2
OUT="$(cd "$OUT" && pwd)"

# --- queue ---
exec 9>>"$LOCK" || { echo "gate: cannot open lock $LOCK" >&2; exit 2; }
T0=$(now)
if ! flock -n 9; then
  echo "gate: waiting for the gate lock ($LOCK) held by another run..."
  flock 9
fi
T1=$(now)
WAIT=$((T1 - T0))
[ "$WAIT" -gt 0 ] && echo "gate: lock acquired after waiting ${WAIT} s"

# --- measurement ---
START_ISO=$(date -u +%FT%TZ)
LOAD_START=$(load1)
MEM_START=$(mem_mb)
MINFILE="$OUT/.minmem"; echo "$MEM_START" > "$MINFILE"
(
  while :; do
    m=$(mem_mb); cur=$(cat "$MINFILE" 2>/dev/null || echo "$m")
    if [ "$m" -ge 0 ] 2>/dev/null && { [ "$cur" -lt 0 ] || [ "$m" -lt "$cur" ]; }; then echo "$m" > "$MINFILE.tmp" && mv "$MINFILE.tmp" "$MINFILE"; fi
    sleep "$SAMPLE"
  done
) 9>&- &
SAMPLER=$!
cleanup() { kill "$SAMPLER" 2>/dev/null; wait "$SAMPLER" 2>/dev/null; }
trap 'cleanup; exit 130' INT TERM

echo "gate: mode=$MODE out=$OUT MemAvailable=${MEM_START} MB load1=${LOAD_START}"
T2=$(now)
if [ -n "${GATE_TEST_ACCEPT_CMD:-}" ]; then
  sh -c "$GATE_TEST_ACCEPT_CMD" gate-accept "$OUT" 9>&- >"$OUT/accept.stdout.log" 2>&1; ACODE=$?
else
  ( cd "$ROOT" && ./scripts/cockpit f1-accept hermetic "$OUT" ) 9>&- >"$OUT/accept.stdout.log" 2>&1; ACODE=$?
fi
T3=$(now)

# last sample, then stop sampler
m=$(mem_mb); cur=$(cat "$MINFILE"); if [ "$m" -ge 0 ] && { [ "$cur" -lt 0 ] || [ "$m" -lt "$cur" ]; }; then echo "$m" > "$MINFILE"; fi
cleanup; trap - INT TERM
MEM_MIN=$(cat "$MINFILE"); MEM_END=$(mem_mb); LOAD_END=$(load1); ZOMB=$(zombies)
ZALL=$(zombies_all); PIDMAX=$(pid_max)
ZRATIO=$(awk -v z="$ZALL" -v m="$PIDMAX" 'BEGIN{ if (m>0) printf "%.3f", z/m; else print "0" }')
PIDWARN=false; [ "$PIDMAX" -gt 0 ] && [ $((ZALL * 100)) -gt $((PIDMAX * 60)) ] && PIDWARN=true
DUR=$((T3 - T2)); TOTAL=$((T3 - T0))
COMMIT=$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)
if [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no 2>/dev/null)" ]; then DIRTY=true; else DIRTY=false; fi

# --- per-step results from the acceptance report.json (pretty-printed: "id" then "status" inside each step) ---
REPORT="$OUT/report.json"
STEPS=""; FAILED=0; NV=0; NSTEPS=0
if [ -f "$REPORT" ]; then
  STEPS=$(awk '/^      "id":/{gsub(/[",]/,"",$2); id=$2} /^      "status":/{gsub(/[",]/,"",$2); print id " " $2}' "$REPORT")
fi
if [ -n "$STEPS" ]; then
  while read -r id st; do
    NSTEPS=$((NSTEPS+1))
    eff=$st
    if [ "$MODE" = task ] && [ "$id" = artifact ] && [ "$st" != PASS ]; then eff="IGNORED($st)"; fi
    case "$eff" in PASS|IGNORED*) ;; FAIL) FAILED=$((FAILED+1)) ;; *) NV=$((NV+1)) ;; esac
    printf '%-14s %-24s %s\n' "$eff" "$id" ""
  done <<EOF2 | tee "$OUT/.steps" >/dev/null
$STEPS
EOF2
  # re-count (the while ran in a subshell)
  FAILED=$(awk '$1=="FAIL"{n++} END{print n+0}' "$OUT/.steps")
  NV=$(awk '$1!="PASS" && $1!="FAIL" && $1 !~ /^IGNORED/{n++} END{print n+0}' "$OUT/.steps")
  NSTEPS=$(wc -l < "$OUT/.steps")
fi

if [ "$NSTEPS" -eq 0 ]; then
  # no usable report: trust only the acceptance exit code
  if [ "$ACODE" -eq 0 ]; then RESULT=NOT_VERIFIED; REASON="no report.json steps to confirm exit 0"; elif [ "$ACODE" -eq 2 ]; then RESULT=NOT_VERIFIED; REASON="acceptance exit 2, no report"; else RESULT=FAIL; REASON="acceptance exit $ACODE, no report"; fi
elif [ "$FAILED" -gt 0 ]; then RESULT=FAIL; REASON="$FAILED failing step(s)"
elif [ "$NV" -gt 0 ]; then RESULT=NOT_VERIFIED; REASON="$NV step(s) not verified"
elif [ "$ACODE" -ne 0 ] && ! { [ "$MODE" = task ] && [ "$ACODE" -eq 1 ]; }; then RESULT=FAIL; REASON="all steps pass but acceptance exit $ACODE"
else RESULT=PASS; REASON="all steps pass"; fi
if [ "$RESULT" = FAIL ] && [ "$MEM_MIN" -ge 0 ] && [ "$MEM_MIN" -lt 400 ]; then
  RESULT=NOT_VERIFIED; REASON="red with lowest MemAvailable ${MEM_MIN} MB < 400 MB (resource-starved, not a verdict)"
fi
case "$RESULT" in PASS) CODE=0 ;; FAIL) CODE=1 ;; *) CODE=2 ;; esac

# --- result files ---
cat > "$OUT/gate-result.json" <<EOF2
{
  "gate": "$MODE",
  "result": "$RESULT",
  "exit_code": $CODE,
  "reason": "$REASON",
  "commit": "$COMMIT",
  "tree_dirty": $DIRTY,
  "started": "$START_ISO",
  "duration_s": $DUR,
  "lock_wait_s": $WAIT,
  "total_s": $TOTAL,
  "mem_available_mb": { "start": $MEM_START, "min": $MEM_MIN, "end": $MEM_END },
  "load1": { "start": "$LOAD_START", "end": "$LOAD_END" },
  "chromium_zombies_end": $ZOMB,
  "zombies_total_end": $ZALL,
  "pid_max": $PIDMAX,
  "zombie_pid_ratio": $ZRATIO,
  "acceptance_exit": $ACODE,
  "lock": "$LOCK"
}
EOF2
{
  echo "# Gate $MODE: $RESULT"
  echo
  echo "- commit: \`$COMMIT\` (tree dirty: $DIRTY) - $REASON"
  echo "- duration: ${DUR} s (+ ${WAIT} s waiting for the lock)"
  echo "- MemAvailable MB: start $MEM_START, min $MEM_MIN, end $MEM_END"
  echo "- load1: start $LOAD_START, end $LOAD_END; Chromium zombies at end: $ZOMB; all zombies: $ZALL of pid_max $PIDMAX (ratio $ZRATIO)"
} > "$OUT/gate-result.md"
rm -f "$MINFILE" "$MINFILE.tmp"

# --- one-screen summary ---
echo
echo "== gate $MODE =="
[ -s "$OUT/.steps" ] && sed 's/ *$//' "$OUT/.steps" | sed 's/^/  /'
echo "result:   $RESULT (exit $CODE) - $REASON"
echo "duration: ${DUR} s run + ${WAIT} s lock wait = ${TOTAL} s"
echo "memory:   MemAvailable MB start=$MEM_START min=$MEM_MIN end=$MEM_END"
echo "load1:    start=$LOAD_START end=$LOAD_END   chromium zombies: $ZOMB"
echo "zombies:  total=$ZALL pid_max=$PIDMAX ratio=$ZRATIO"
[ "$PIDWARN" = true ] && echo "WARNING: zombies are over 60% of pid_max ($ZALL/$PIDMAX); the process table is nearly full (read-only warning, exit code unchanged)"
echo "commit:   $COMMIT (tree dirty: $DIRTY)"
echo "files:    $OUT/gate-result.json  $OUT/report.md"
exit "$CODE"
