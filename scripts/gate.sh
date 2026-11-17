#!/usr/bin/env bash
# Official gate: the hermetic F1 acceptance, one at a time on the machine, with measurements. (bash)
#
#   scripts/gate.sh --task [--out DIR]          task branch: the artifact-manifest step does NOT fail the gate
#   scripts/gate.sh --integration [--out DIR]   complete, manifest included
#
# Exit: 0 PASS, 1 FAIL, 2 NOT_VERIFIED (also usage errors and interruption). A red gate whose lowest MemAvailable was
# under 400 MB is NOT_VERIFIED (FIRST-WAVE s7). Memory that could not be read never triggers that rule; it is reported.
# Queue: flock on GATE_LOCK (default /worktrees/.ck-gate.lock when /worktrees exists, else ${TMPDIR:-/tmp}/ck-gate-<uid>.lock).
# The acceptance inherits the lock, so even if the gate is SIGKILLed the lock stays held until the acceptance ends.
# --out must be a directory without report.json or gate-result.json (evidence is never overwritten).
# Needs the Bun from .bun-version on PATH (the acceptance runs through scripts/cockpit). Installs nothing, no network.
# Test-only overrides (any GATE_TEST_* variable is recorded as test_overrides, the summary says TEST, and --integration is
# refused unless GATE_TEST_ALLOW_INTEGRATION=1): GATE_TEST_ACCEPT_CMD (receives the out dir as $1), GATE_TEST_MEMINFO,
# GATE_TEST_PROCS (file read instead of ps), GATE_TEST_PIDMAX (file), GATE_TEST_ALLOW_INTEGRATION. Also GATE_SAMPLE_SECS.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USAGE="uso: scripts/gate.sh (--task|--integration) [--out DIR]"
die() { echo "gate: $*" >&2; echo "$USAGE" >&2; exit 2; }

MODE=""; OUT=""; OUT_SET=0
while [ $# -gt 0 ]; do
  case "$1" in
    --task|--integration)
      [ -z "$MODE" ] || die "mode given more than once or conflicting ($MODE and ${1#--})"
      MODE="${1#--}" ;;
    --out)
      [ "$OUT_SET" -eq 0 ] || die "--out given more than once"
      [ $# -ge 2 ] || die "--out needs a directory"
      case "$2" in ''|--*) die "--out needs a directory (got '$2')" ;; esac
      OUT="$2"; OUT_SET=1; shift ;;
    *) die "unknown argument '$1'" ;;
  esac
  shift
done
[ -n "$MODE" ] || die "mode required"

TEST_OVERRIDES=$(env | sed -n 's/^\(GATE_TEST_[A-Za-z0-9_]*\)=.*/\1/p' | sort | paste -sd, -)
if [ "$MODE" = integration ] && [ -n "$TEST_OVERRIDES" ] && [ "${GATE_TEST_ALLOW_INTEGRATION:-}" != 1 ]; then
  die "--integration refused: test overrides are set ($TEST_OVERRIDES)"
fi

if [ -n "${GATE_LOCK:-}" ]; then LOCK="$GATE_LOCK"
elif [ -d /worktrees ]; then LOCK=/worktrees/.ck-gate.lock
else LOCK="${TMPDIR:-/tmp}/ck-gate-$(id -u).lock"; fi
SAMPLE="${GATE_SAMPLE_SECS:-2}"
MEMINFO="${GATE_TEST_MEMINFO:-/proc/meminfo}"
num_or() { case "$1" in ''|*[!0-9]*) echo "$2" ;; *) echo "$1" ;; esac; }
json_str() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr -d '\000-\037'; }
mem_mb() { num_or "$(awk '/MemAvailable/{print int($2/1024); exit}' "$MEMINFO" 2>/dev/null)" -1; }
load1() { local v; v=$(cut -d' ' -f1 /proc/loadavg 2>/dev/null); case "$v" in ''|*[!0-9.]*) echo -1 ;; *) echo "$v" ;; esac; }
procs() { if [ -n "${GATE_TEST_PROCS:-}" ]; then cat "$GATE_TEST_PROCS" 2>/dev/null; else ps -eo stat=,comm= 2>/dev/null; fi; }
zombies() { procs | awk '$1 ~ /^Z/ && tolower($2) ~ /chrom/ {n++} END{print n+0}'; }
zombies_all() { procs | awk '$1 ~ /^Z/ {n++} END{print n+0}'; }
pid_max() { num_or "$(cat "${GATE_TEST_PIDMAX:-/proc/sys/kernel/pid_max}" 2>/dev/null)" -1; }
now() { date +%s; }

[ -n "$OUT" ] || OUT="$ROOT/.cache/gate/$MODE-$(date -u +%Y%m%dT%H%M%SZ)-$$"
mkdir -p "$OUT" || die "cannot create $OUT"
OUT="$(cd "$OUT" && pwd)"
for f in report.json gate-result.json; do
  [ ! -e "$OUT/$f" ] || die "--out $OUT already contains $f; use an empty directory (nothing is deleted)"
done

# --- queue ---
exec 9>>"$LOCK" || die "cannot open lock $LOCK"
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
GATEPID=$$
(
  # no lock descriptor; ends by itself when the gate process is gone (even after SIGKILL)
  while kill -0 "$GATEPID" 2>/dev/null; do
    m=$(mem_mb); cur=$(cat "$MINFILE" 2>/dev/null || echo "$m")
    if [ "$m" -ge 0 ] && { [ "$cur" -lt 0 ] || [ "$m" -lt "$cur" ]; }; then echo "$m" > "$MINFILE.tmp" && mv "$MINFILE.tmp" "$MINFILE"; fi
    sleep "$SAMPLE" 9>&-
  done
) 9>&- &
SAMPLER=$!
stop_sampler() { kill "$SAMPLER" 2>/dev/null; wait "$SAMPLER" 2>/dev/null; }

ACC=""; ACODE=-1; INTERRUPTED=""
T2=$(now)

finalize() {
  local m cur T3 STEPS="" NSTEPS=0 FAILED=0 NV=0 ART="" RESULT REASON CODE
  T3=$(now)
  m=$(mem_mb); cur=$(cat "$MINFILE"); if [ "$m" -ge 0 ] && { [ "$cur" -lt 0 ] || [ "$m" -lt "$cur" ]; }; then echo "$m" > "$MINFILE"; fi
  stop_sampler
  local MEM_MIN MEM_END LOAD_END ZOMB ZALL PIDMAX ZRATIO PIDWARN DUR TOTAL COMMIT DIRTY MEM_OK TESTFLAG
  MEM_MIN=$(cat "$MINFILE"); MEM_END=$(mem_mb); LOAD_END=$(load1); ZOMB=$(zombies)
  ZALL=$(zombies_all); PIDMAX=$(pid_max)
  ZRATIO=$(awk -v z="$ZALL" -v m="$PIDMAX" 'BEGIN{ if (m>0) printf "%.3f", z/m; else print "0" }')
  PIDWARN=false; [ "$PIDMAX" -gt 0 ] && [ $((ZALL * 100)) -gt $((PIDMAX * 60)) ] && PIDWARN=true
  DUR=$((T3 - T2)); TOTAL=$((T3 - T0))
  COMMIT=$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo unknown)
  if [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no 2>/dev/null)" ]; then DIRTY=true; else DIRTY=false; fi
  if [ "$MEM_MIN" -ge 0 ]; then MEM_OK=true; else MEM_OK=false; fi

  # per-step results from the acceptance report.json (pretty-printed: "id" then "status" inside each step)
  : > "$OUT/.steps"
  if [ -z "$INTERRUPTED" ] && [ -f "$OUT/report.json" ]; then
    awk '/^      "id":/{gsub(/[",]/,"",$2); id=$2} /^      "status":/{gsub(/[",]/,"",$2); print id " " $2}' "$OUT/report.json" |
    while read -r id st; do
      eff=$st
      if [ "$MODE" = task ] && [ "$id" = artifact ] && [ "$st" != PASS ]; then eff="IGNORED($st)"; fi
      printf '%-14s %s\n' "$eff" "$id"
    done > "$OUT/.steps"
  fi
  FAILED=$(awk '$1=="FAIL"{n++} END{print n+0}' "$OUT/.steps")
  NV=$(awk '$1!="PASS" && $1!="FAIL" && $1 !~ /^IGNORED/{n++} END{print n+0}' "$OUT/.steps")
  NSTEPS=$(wc -l < "$OUT/.steps")
  ART=$(awk '$2=="artifact"{print $1}' "$OUT/.steps")

  if [ -n "$INTERRUPTED" ]; then RESULT=NOT_VERIFIED; REASON="interrupted by $INTERRUPTED before the acceptance finished"
  elif [ "$NSTEPS" -eq 0 ]; then
    if [ "$ACODE" -eq 0 ]; then RESULT=NOT_VERIFIED; REASON="no report.json steps to confirm exit 0"
    elif [ "$ACODE" -eq 2 ]; then RESULT=NOT_VERIFIED; REASON="acceptance exit 2, no report"
    else RESULT=FAIL; REASON="acceptance exit $ACODE, no report"; fi
  elif [ "$FAILED" -gt 0 ]; then RESULT=FAIL; REASON="$FAILED failing step(s)"
  elif [ "$NV" -gt 0 ]; then RESULT=NOT_VERIFIED; REASON="$NV step(s) not verified"
  elif [ "$ACODE" -eq 0 ]; then RESULT=PASS; REASON="all steps pass"
  elif [ "$MODE" = task ] && [ "$ACODE" -eq 1 ] && [ -n "$ART" ] && [ "$ART" != PASS ]; then RESULT=PASS; REASON="all steps pass (artifact step ignored in task mode)"
  else RESULT=FAIL; REASON="acceptance exit $ACODE not explained by the report (task mode needs a non-passing artifact step for exit 1)"; fi
  if [ "$RESULT" = FAIL ]; then
    if [ "$MEM_OK" = false ]; then REASON="$REASON; MemAvailable could not be read, 400 MB rule not applied"
    elif [ "$MEM_MIN" -lt 400 ]; then RESULT=NOT_VERIFIED; REASON="red with lowest MemAvailable ${MEM_MIN} MB < 400 MB (resource-starved, not a verdict)"; fi
  fi
  case "$RESULT" in PASS) CODE=0 ;; FAIL) CODE=1 ;; *) CODE=2 ;; esac

  local TOJ="[]"; [ -n "$TEST_OVERRIDES" ] && TOJ="[\"$(printf '%s' "$TEST_OVERRIDES" | sed 's/,/","/g')\"]"
  cat > "$OUT/gate-result.json" <<EOF2
{
  "gate": "$MODE",
  "result": "$RESULT",
  "exit_code": $CODE,
  "reason": "$(json_str "$REASON")",
  "test_overrides": $TOJ,
  "commit": "$(json_str "$COMMIT")",
  "tree_dirty": $DIRTY,
  "started": "$START_ISO",
  "duration_s": $DUR,
  "lock_wait_s": $WAIT,
  "total_s": $TOTAL,
  "mem_readable": $MEM_OK,
  "mem_available_mb": { "start": $MEM_START, "min": $MEM_MIN, "end": $MEM_END },
  "load1": { "start": $LOAD_START, "end": $LOAD_END },
  "chromium_zombies_end": $ZOMB,
  "zombies_total_end": $ZALL,
  "pid_max": $PIDMAX,
  "zombie_pid_ratio": $ZRATIO,
  "acceptance_exit": $ACODE,
  "lock": "$(json_str "$LOCK")"
}
EOF2
  TESTFLAG=""; [ -n "$TEST_OVERRIDES" ] && TESTFLAG="TEST (real outcome would be $RESULT; overrides: $TEST_OVERRIDES)"
  {
    echo "# Gate $MODE: ${TESTFLAG:-$RESULT}"
    echo
    echo "- commit: \`$COMMIT\` (tree dirty: $DIRTY) - $REASON"
    echo "- duration: ${DUR} s (+ ${WAIT} s waiting for the lock)"
    echo "- MemAvailable MB: start $MEM_START, min $MEM_MIN, end $MEM_END (readable: $MEM_OK)"
    echo "- load1: start $LOAD_START, end $LOAD_END; Chromium zombies at end: $ZOMB; all zombies: $ZALL of pid_max $PIDMAX (ratio $ZRATIO)"
    echo "- test overrides: ${TEST_OVERRIDES:-none}"
  } > "$OUT/gate-result.md"

  echo
  echo "== gate $MODE =="
  [ -s "$OUT/.steps" ] && sed 's/^/  /' "$OUT/.steps"
  echo "result:   ${TESTFLAG:-$RESULT} (exit $CODE) - $REASON"
  echo "duration: ${DUR} s run + ${WAIT} s lock wait = ${TOTAL} s"
  echo "memory:   MemAvailable MB start=$MEM_START min=$MEM_MIN end=$MEM_END (readable: $MEM_OK)"
  echo "load1:    start=$LOAD_START end=$LOAD_END   chromium zombies: $ZOMB"
  echo "zombies:  total=$ZALL pid_max=$PIDMAX ratio=$ZRATIO"
  [ "$PIDWARN" = true ] && echo "WARNING: zombies are over 60% of pid_max ($ZALL/$PIDMAX); the process table is nearly full (read-only warning, exit code unchanged)"
  echo "commit:   $COMMIT (tree dirty: $DIRTY)"
  echo "gate result:       $OUT/gate-result.json  $OUT/gate-result.md"
  echo "acceptance report: $OUT/report.md  (written by f1-accept)"
  rm -f "$MINFILE" "$MINFILE.tmp"
  return "$CODE"
}

on_signal() {
  INTERRUPTED="$1"
  trap '' INT TERM
  if [ -n "$ACC" ]; then
    kill -TERM -- "-$ACC" 2>/dev/null
    ( sleep 5; kill -KILL -- "-$ACC" 2>/dev/null ) 9>&- &
    local wd=$!
    wait "$ACC" 2>/dev/null
    kill "$wd" 2>/dev/null; wait "$wd" 2>/dev/null
  fi
  finalize; exit $?
}
trap 'on_signal SIGTERM' TERM
trap 'on_signal SIGINT' INT

echo "gate: mode=$MODE out=$OUT MemAvailable=${MEM_START} MB load1=${LOAD_START}${TEST_OVERRIDES:+ test-overrides=$TEST_OVERRIDES}"
# The acceptance runs in its own session (so a signal can end its whole group) and keeps the lock descriptor (9) open.
if [ -n "${GATE_TEST_ACCEPT_CMD:-}" ]; then
  setsid sh -c "$GATE_TEST_ACCEPT_CMD" gate-accept "$OUT" </dev/null >"$OUT/accept.stdout.log" 2>&1 &
else
  setsid sh -c 'cd "$1" && exec ./scripts/cockpit f1-accept hermetic "$2"' gate-accept "$ROOT" "$OUT" </dev/null >"$OUT/accept.stdout.log" 2>&1 &
fi
ACC=$!
wait "$ACC"; ACODE=$?
trap - INT TERM
finalize; exit $?
