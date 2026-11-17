#!/bin/sh
# HUM-01 collector (OPS-01, round 3: minimal). READ-ONLY audit of the operator's Arch host. POSIX sh.
#
#   sh hum-01-collect.sh --help
#   sh hum-01-collect.sh --print            every command it runs, in order; runs nothing
#   sh hum-01-collect.sh --out <new dir>    run, as the operator account (uid 0 is refused)
#
# Contract (docs/arch/hum-01.md; checked by tests/hum-01-collect.test.ts):
#  * It runs no code and no binary of the repository, nor of any Git tree: every tool is located with `command -v` and
#    `realpath`, and a tool whose path or resolved path lies under a directory holding .git is not used. Bun, scripts/cockpit,
#    `service doctor` and `f1-accept` are never run.
#  * x() is the only executor. Tools: systemctl --user show, stat, grep -c|-q with a constant pattern, cut (cockpit.env),
#    wc -l, cat (/proc/meminfo, /proc/pressure/*, /etc/os-release), ps, nproc, command -v, realpath,
#    git -C $HOME rev-parse --is-inside-work-tree, msb --version|--help|list, sha256sum, date, id, mkdir.
#  * What leaves: counts, numbers, words of closed vocabularies, and validated paths (systemd properties, bun/msb location,
#    COCKPIT_DATA_DIR). Never launcher text, variable names, volume sources, VM names or values of cockpit.env.
#    Raw command output is held only in variables named R_*; no R_* variable is ever written or printed.
#  * A credential file only receives stat. A launcher or cockpit.env that is a symbolic or hard link is not read.
#  * Writes only under the new output directory. No service, VM, session, prompt or network operation.
#  * Statuses OBSERVED, NOT_VERIFIED. Exit: 0 all OBSERVED; 2 some NOT_VERIFIED; 3 test mode that would end 0; 64 usage/refusal.
#  * HUM01_TEST=1 is the test mode: uid 0 and the hooks HUM01_OS_RELEASE, HUM01_PROC are accepted, and every output file
#    starts with mode=TEST.

# Exported bash functions (BASH_FUNC_name%%) would shadow these names even under sh: drop them before anything runs.
unset -f command printf cd umask realpath systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir 2>/dev/null

# >>> declared variables (the static check accepts assignments to these names only)
NL='
'
IFS=$NL
FILES='status.tsv
REPORT.md
step1-unit.txt
step4-msb.txt
step5-launchers.txt
step6-credentials.txt
step7-capacity.txt
step8-vmm.txt
h1-cockpit-env.txt
h3-bun-msb.txt
h4-home-git.txt'
PRINT=no MODE=HOST OUT= OS_RELEASE=/etc/os-release PROC=/proc HOME_DIR=${HOME:-/nonexistent} TOOLS_OK= IS_ARCH=no
ENV_FILE="$HOME_DIR/.config/engineering-cockpit/cockpit.env"
ANY_NV=0 STEP= Q=0 T= TN= D= L= W= CRED= LINE= OKV= OKW= OKS= LINKS= XDEST= XRC=0
N=0 N2=0 A=0 B=0 C=0 CERR=0 SKIP_LINK=0 SKIP_HARD=0 HEADERS=0
C_RUNNING=0 C_STOPPED=0 C_CREATED=0 C_PAUSED=0 C_EXITED=0 C_ERROR=0 C_OTHER=0
R_OUT= R_P= R_T= R_H= R_LN= R_S= R_V=
# <<< declared variables
set -u
set -f
umask 077

# x <- | MANIFEST.sha256> <command> [arguments]: the only executor. With --print it shows the command and runs nothing.
# Otherwise stdin is /dev/null, stderr is discarded, stdout goes to R_OUT (-) or to the manifest, the exit status to XRC.
x() {
  XDEST=$1
  shift
  if [ "$PRINT" = yes ]; then
    printf ' %s' '' "$@"
    printf '\n'
    R_OUT=
    XRC=0
    return 0
  fi
  if [ "$XDEST" = - ]; then
    R_OUT=$("$@" 2>/dev/null </dev/null)
    XRC=$?
  else
    "$@" 2>/dev/null </dev/null >"$OUT/MANIFEST.sha256"
    XRC=$?
  fi
}
put() { [ "$PRINT" = yes ] || printf '%s\n' "$2" >> "$OUT/$1"; }
die() { printf '%s\n' "$1" >&2; exit 64; }
usage() { die 'usage: sh hum-01-collect.sh --help | --print | --out <new directory, absolute, outside any Git tree>'; }
begin() { STEP=$1; [ "$PRINT" = no ] || printf '\nstep %s - %s\n' "$1" "$2"; }
status() { # status <OBSERVED|NOT_VERIFIED> <reason: a literal of this script>
  [ "$PRINT" = no ] || return 0
  [ "$1" = OBSERVED ] || ANY_NV=1
  printf '%s\t%s\t%s\n' "$STEP" "$1" "$2" >> "$OUT/status.tsv"
  printf '| %s | %s | %s |\n' "$STEP" "$1" "$2" >> "$OUT/REPORT.md"
  printf '%-3s %-13s %s\n' "$STEP" "$1" "$2"
}
in_git_tree() { # in_git_tree <absolute path>: true when the path or one of its parents holds .git (or it is not absolute)
  R_S=$1
  case $R_S in /*) ;; *) return 0 ;; esac
  while [ -n "$R_S" ]; do
    [ -e "$R_S/.git" ] && return 0
    R_S=${R_S%/*}
  done
  [ -e /.git ]
}
usable() { case "$TOOLS_OK " in *" $1 "*) return 0 ;; esac; return 1; }
need() { # need <tool>...: true on an Arch host when every tool passed the location check; otherwise NOT_VERIFIED
  [ "$PRINT" = no ] || return 0
  if [ "$IS_ARCH" != yes ]; then status NOT_VERIFIED not_arch_host; return 1; fi
  for TN in "$@"; do
    usable "$TN" || { status NOT_VERIFIED "tool_missing_or_inside_a_git_tree_$TN"; return 1; }
  done
}
ok() { # ok <num|dec|name|path> <value>: OKV = the value when it has only the characters of its class, else a fixed word
  OKV=unrecognised_format
  case $2 in '') OKV=empty; return 1 ;; esac
  case $1:$2 in num:*[!0-9]*|dec:*[!0-9.]*|name:*[!A-Za-z0-9._-]*|path:[!/]*|path:*[!A-Za-z0-9._/@+-]*) return 1 ;; esac
  [ "${#2}" -le 200 ] || return 1
  OKV=$2
}
odd() { # odd <line> <quote character>: true when the line holds an odd number of that character
  R_S=$1
  N2=0
  while [ -n "$R_S" ]; do case $R_S in *"$2"*) R_S=${R_S#*"$2"}; N2=$((N2 + 1)) ;; *) break ;; esac; done
  case $N2 in *[13579]) return 0 ;; esac
  return 1
}
lstrip() { R_S=$1; R_S=${R_S#"${R_S%%[! 	]*}"}; }
parse_stat() { # parse_stat <%F|%a|%U|%G|%h|%s|%Y>: OKS = validated fields, LINKS = hard link count
  R_S=$1
  case ${R_S%%|*} in 'regular file') OKW=regular_file ;; 'regular empty file') OKW=regular_empty_file ;; 'symbolic link') OKW=symbolic_link ;; directory) OKW=directory ;; *) OKW=other ;; esac
  R_S=${R_S#*|}; ok num "${R_S%%|*}"; OKS="type=$OKW mode=$OKV"
  R_S=${R_S#*|}; ok name "${R_S%%|*}"; OKS="$OKS owner=$OKV"
  R_S=${R_S#*|}; ok name "${R_S%%|*}"; OKS="$OKS group=$OKV"
  R_S=${R_S#*|}; ok num "${R_S%%|*}"; OKS="$OKS links=$OKV"; LINKS=$OKV
  R_S=${R_S#*|}; ok num "${R_S%%|*}"; OKS="$OKS size=$OKV"
  R_S=${R_S#*|}; ok num "$R_S"; OKS="$OKS mtime_epoch=$OKV"
}
cnt() { # cnt <key>: appends key=<count> from the grep -c or wc -l that just ran
  if [ "$XRC" -le 1 ] && ok num "${R_OUT%% *}"; then LINE="$LINE $1=$OKV"; else LINE="$LINE $1=error"; CERR=1; fi
}

while [ "$#" -gt 0 ]; do
  case $1 in
    --help) printf '%s\n' 'HUM-01 read-only collector. --print lists every command; docs/arch/hum-01.md explains each step.' 'Runs no code or binary of the repository or of any Git tree. Writes only under --out.'; exit 0 ;;
    --print) PRINT=yes; shift ;;
    --out) [ "$#" -ge 2 ] || usage; OUT=$2; shift 2 ;;
    *) usage ;;
  esac
done
if [ "${HUM01_TEST:-}" = 1 ]; then
  MODE=TEST
  OS_RELEASE=${HUM01_OS_RELEASE:-/etc/os-release}
  PROC=${HUM01_PROC:-/proc}
  printf 'MODO DE TESTE (HUM01_TEST=1): nothing here is a reading of a real host\n'
elif [ -n "${HUM01_OS_RELEASE:-}${HUM01_PROC:-}" ]; then
  die 'the hooks HUM01_OS_RELEASE and HUM01_PROC need HUM01_TEST=1'
fi

# ------------------------------------------------------------------------------- where the tools are (nothing from a Git tree)
if [ "$PRINT" = yes ]; then
  printf '%s\n' 'HUM-01 collector: the commands below are executed in this order; none is executed now. <...> is known only then.' \
    'Every output line is built from counts, closed-vocabulary words and validated paths by this script.' \
    'unset -f of every tool name; command -V of each (a shell function or alias stops the collector)' \
    'tools: command -v realpath, then test -e <each parent of it>/.git (it must not be a link)' \
    'for each T in systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir:' \
    '  command -v T; realpath -- <its path>; test -e <each parent of both paths>/.git (a tool in a Git tree is not used)'
  OUT=${OUT:-<parent>/<out>}
else
  for T in command printf cd umask realpath systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir; do
    x - command -V "$T"
    case $R_OUT in *unction*|*alias*) die "refusing: $T is a shell function or alias; use a clean environment (docs/arch/hum-01.md)" ;; esac
  done
  x - command -v realpath
  R_P=$R_OUT
  if [ -f "$R_P" ] && [ ! -L "$R_P" ] && ! in_git_tree "$R_P" && cd -P "${R_P%/*}/" && ! in_git_tree "$PWD"; then TOOLS_OK=' realpath'; fi
  usable realpath || die 'realpath is missing, is a link, or lies in a Git tree'
  for T in systemctl stat grep cut wc cat ps nproc git msb sha256sum date id mkdir; do
    x - command -v "$T"
    R_P=$R_OUT
    case $R_P in /*) ;; *) continue ;; esac
    x - realpath -- "$R_P"
    R_T=$R_OUT
    if [ "$XRC" -eq 0 ] && [ -n "$R_T" ] && ! in_git_tree "$R_P" && ! in_git_tree "$R_T"; then TOOLS_OK="$TOOLS_OK $T"; fi
  done
  for TN in id mkdir sha256sum; do usable "$TN" || die "required tool missing or inside a Git tree: $TN"; done
fi

# ---------------------------------------------------------------------------------------------- account and output directory
x - id -u
if [ "$PRINT" = no ]; then
  ok num "$R_OUT" || die 'cannot read the uid'
  [ "$OKV" != 0 ] || [ "$MODE" = TEST ] || die 'refusing uid 0: use the operator account'
  [ -n "$OUT" ] || usage
  case $OUT in /*) ;; *) die 'the output directory must be an absolute path' ;; esac
  case $OUT in */|*/./*|*/../*|*/.|*/..|*[!A-Za-z0-9._/@+-]*) die 'the output path has unsupported characters or . or .. parts' ;; esac
  [ ! -e "$OUT" ] && [ ! -L "$OUT" ] || die 'the output directory already exists: give a new one'
fi
x - realpath -- "${OUT%/*}/"
if [ "$PRINT" = no ]; then
  ok path "$R_OUT" || die 'the parent of the output directory does not resolve'
  in_git_tree "$OKV" && die 'the output directory would be inside a Git tree (resolved path)'
  OUT="${OKV%/}/${OUT##*/}"
fi
x - mkdir -m 700 -- "$OUT"
[ "$XRC" -eq 0 ] || die 'cannot make the output directory'
put status.tsv "mode=$MODE"; put REPORT.md "mode=$MODE"; put step1-unit.txt "mode=$MODE"; put step4-msb.txt "mode=$MODE"
put step5-launchers.txt "mode=$MODE"; put step6-credentials.txt "mode=$MODE"; put step7-capacity.txt "mode=$MODE"; put step8-vmm.txt "mode=$MODE"
put h1-cockpit-env.txt "mode=$MODE"; put h3-bun-msb.txt "mode=$MODE"; put h4-home-git.txt "mode=$MODE"
put REPORT.md '# HUM-01 report: counts, closed-vocabulary words and validated paths only'
[ "$MODE" = HOST ] || put REPORT.md 'MODO DE TESTE (HUM01_TEST=1): NOT a reading of a real host'
put REPORT.md 'Steps 2 and 3 (service doctor, f1-accept real-readonly) are outside this collector: docs/arch/hum-01.md.'
R_OUT=
[ "$PRINT" = no ] && ! usable date || x - date -u +%Y%m%dT%H%M%SZ
ok name "$R_OUT"; put REPORT.md "date_utc=$OKV"
put REPORT.md '| step | status | reason |'
put REPORT.md '| --- | --- | --- |'
R_OUT=
[ "$PRINT" = no ] && ! usable cat || x - cat "$OS_RELEASE"
for R_LN in $R_OUT; do
  case $R_LN in ID=arch|ID=\"arch\"|ID=\'arch\') IS_ARCH=yes ;; esac
done

# -------------------------------------------------------------------------------------------------------------------- step 1
begin 1 'where the service runs (A1): property paths validated, ExecStart reduced to its executable path, states by vocabulary'
if need systemctl; then
  x - systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState
  N=0
  for R_LN in $R_OUT; do
    case $R_LN in
      WorkingDirectory=*) ok path "${R_LN#WorkingDirectory=}"; put step1-unit.txt "WorkingDirectory=$OKV"; N=1 ;;
      ExecStart=) put step1-unit.txt 'ExecStart_path=empty' ;;
      ExecStart=*) R_V=${R_LN#*path=}; ok path "${R_V%% *}"; put step1-unit.txt "ExecStart_path=$OKV" ;;
      EnvironmentFiles=*) R_V=${R_LN#EnvironmentFiles=}; ok path "${R_V%% *}"; put step1-unit.txt "EnvironmentFiles_path=$OKV" ;;
      ActiveState=*)
        case ${R_LN#*=} in active) OKW=active ;; inactive) OKW=inactive ;; failed) OKW=failed ;; activating) OKW=activating ;; deactivating) OKW=deactivating ;; maintenance) OKW=maintenance ;; *) OKW=other_value ;; esac
        put step1-unit.txt "ActiveState=$OKW" ;;
      LoadState=*)
        case ${R_LN#*=} in loaded) OKW=loaded ;; not-found) OKW=not-found ;; bad-setting) OKW=bad-setting ;; error) OKW=error ;; masked) OKW=masked ;; *) OKW=other_value ;; esac
        put step1-unit.txt "LoadState=$OKW" ;;
    esac
  done
  if [ "$XRC" -eq 0 ] && [ "$N" -eq 1 ]; then status OBSERVED 'unit properties read (an inactive or not-found unit is still a reading)'
  else status NOT_VERIFIED systemctl_show_failed; fi
fi

# -------------------------------------------------------------------------------------------------------------------- step 4
begin 4 'msb (A6): version number, number of help lines, number of VMs and count per state word; no VM name'
if need msb; then
  x - msb --version
  A=$XRC
  R_V=${R_OUT%%"$NL"*}
  R_V=${R_V##* }
  ok dec "${R_V#v}"; put step4-msb.txt "msb_version=$OKV"
  x - msb --help
  B=$XRC
  N=0
  for R_LN in $R_OUT; do N=$((N + 1)); done
  put step4-msb.txt "help_lines=$N"
  x - msb list
  C=$XRC
  N=0
  for R_LN in $R_OUT; do
    lstrip "$R_LN"
    case $R_S in '['*|'{'*) N=-1; break ;; esac
    case " $R_S " in *[!A-Za-z0-9_.-]NAME[!A-Za-z0-9_.-]*) HEADERS=$((HEADERS + 1)); continue ;; esac
    N=$((N + 1))
    N2=0
    OKW=other
    for W in running stopped created paused exited error Running Stopped Created Paused Exited Error; do
      case " $R_S " in *[!A-Za-z0-9_.-]"$W"[!A-Za-z0-9_.-]*) N2=$((N2 + 1)); OKW=$W ;; esac
    done
    [ "$N2" -eq 1 ] || OKW=other
    case $OKW in
      running|Running) C_RUNNING=$((C_RUNNING + 1)) ;; stopped|Stopped) C_STOPPED=$((C_STOPPED + 1)) ;;
      created|Created) C_CREATED=$((C_CREATED + 1)) ;; paused|Paused) C_PAUSED=$((C_PAUSED + 1)) ;;
      exited|Exited) C_EXITED=$((C_EXITED + 1)) ;; error|Error) C_ERROR=$((C_ERROR + 1)) ;; *) C_OTHER=$((C_OTHER + 1)) ;;
    esac
  done
  if [ "$A" -ne 0 ] || [ "$B" -ne 0 ]; then status NOT_VERIFIED msb_version_or_help_failed
  elif [ "$C" -ne 0 ]; then status NOT_VERIFIED msb_list_failed
  elif [ "$N" -lt 0 ]; then put step4-msb.txt 'list_format=json_not_counted'; status NOT_VERIFIED msb_list_printed_json_which_this_collector_does_not_count
  else
    put step4-msb.txt "list_format=table header_lines=$HEADERS vm_rows=$N"
    put step4-msb.txt "state_running=$C_RUNNING state_stopped=$C_STOPPED state_created=$C_CREATED state_paused=$C_PAUSED state_exited=$C_EXITED state_error=$C_ERROR state_other_or_ambiguous=$C_OTHER"
    status OBSERVED 'msb version, help line count, VM rows and state counts (no name)'
  fi
fi

# -------------------------------------------------------------------------------------------------------------------- step 5
# Fixed patterns only; every verb is written with a one-letter bracket so the literal verb never appears in this script.
launcher() { # launcher <directory key>: stat and line counts of "$L"; never its text
  N=$((N + 1))
  x - stat -c '%F|%a|%U|%G|%h|%s|%Y' -- "$L"
  parse_stat "$R_OUT"
  LINE="launcher=$N dir=$1 $OKS"
  if [ "$PRINT" = no ] && [ "$LINKS" != 1 ]; then SKIP_HARD=$((SKIP_HARD + 1)); put step5-launchers.txt "$LINE not_read=hard_link"; return 0; fi
  x - wc -l "$L"; cnt lines
  x - grep -c -E 'msb[[:space:]]+r[u]n([[:space:]]|$)' "$L"; cnt msb_run
  x - grep -c -E 'msb[[:space:]]+e[x]ec([[:space:]]|$)' "$L"; cnt msb_exec
  x - grep -c -E 'msb[[:space:]]+st[a]rt([[:space:]]|$)' "$L"; cnt msb_start
  x - grep -c -E 'msb[[:space:]]+st[o]p([[:space:]]|$)' "$L"; cnt msb_stop
  x - grep -c -E 'msb[[:space:]]+rem[o]ve([[:space:]]|$)' "$L"; cnt msb_remove
  x - grep -c -E 'msb[[:space:]]+cr[e]ate([[:space:]]|$)' "$L"; cnt msb_create
  x - grep -c -E '[-][-]volume' "$L"; cnt flag_volume
  x - grep -c -E '[[:space:]][-]v[[:space:]]' "$L"; cnt flag_v
  x - grep -c -E '[-][-]mount' "$L"; cnt flag_mount
  x - grep -c -E '[-][-]env' "$L"; cnt flag_env
  x - grep -c -E '[[:space:]][-]e[[:space:]]' "$L"; cnt flag_e
  x - grep -c -F '.local/share' "$L"; cnt local_share
  x - grep -c -F '.local/state' "$L"; cnt local_state
  x - grep -c -F '.config' "$L"; cnt dot_config
  put step5-launchers.txt "$LINE"
}
begin 5 'launchers (A3, ADR-0011 H5): stat and counts of fixed patterns per line; no text, no variable name, no volume source'
if need stat grep wc realpath; then
  N=0
  if [ "$PRINT" = yes ]; then
    printf '  for each L = ~/sandboxes/agent/*sandbox*.sh, ~/bin/*sandbox*.sh, ~/.local/bin/*sandbox*.sh that is a regular file, not a link, in a directory whose resolved path is the expected one:\n'
    L='<L>'
    launcher print
  else
    x - realpath -- "$HOME_DIR"
    R_H=${R_OUT%/}
    for D in sandboxes/agent bin .local/bin; do
      x - realpath -- "$HOME_DIR/$D"
      [ "$XRC" -eq 0 ] || continue
      if [ "$R_OUT" != "$R_H/$D" ]; then SKIP_LINK=$((SKIP_LINK + 1)); continue; fi
      set +f
      for L in "$HOME_DIR/$D"/*sandbox*.sh; do
        set -f
        if [ -L "$L" ]; then SKIP_LINK=$((SKIP_LINK + 1)); continue; fi
        [ -f "$L" ] || continue
        case $D in sandboxes/agent) launcher sandboxes_agent ;; bin) launcher bin ;; *) launcher local_bin ;; esac
      done
      set -f
    done
  fi
  put step5-launchers.txt "launchers_found=$N not_read_hard_link=$SKIP_HARD skipped_symbolic_link=$SKIP_LINK"
  if [ "$CERR" -ne 0 ]; then status NOT_VERIFIED a_launcher_count_failed
  elif [ "$((N - SKIP_HARD))" -gt 0 ]; then status OBSERVED 'launcher stat and pattern counts only'
  else status NOT_VERIFIED no_regular_launcher_read; fi
fi

# -------------------------------------------------------------------------------------------------------------------- step 6
begin 6 'credential files (A4, host part): stat only, never opened; labelled by kind, never by path'
if need stat; then
  N=0
  [ "$PRINT" = yes ] || set +f
  for CRED in "$HOME_DIR/.codex/auth.json" "$HOME_DIR/.claude/.credentials.json" "$HOME_DIR/.claude/oauth-token" "$HOME_DIR/.config/engineering-cockpit/token" \
    "$HOME_DIR"/sandboxes/agent/*/auth.json "$HOME_DIR"/sandboxes/agent/*/.codex/auth.json "$HOME_DIR"/sandboxes/agent/*/.credentials.json \
    "$HOME_DIR"/sandboxes/agent/*/.claude/.credentials.json "$HOME_DIR"/sandboxes/agent/*/oauth-token "$HOME_DIR"/sandboxes/agent/*/.claude/oauth-token; do
    set -f
    [ "$PRINT" = yes ] || [ -e "$CRED" ] || [ -L "$CRED" ] || continue
    case $CRED in
      "$HOME_DIR/.codex/auth.json") LINE=credential=codex_auth_json ;;
      "$HOME_DIR/.claude/.credentials.json") LINE=credential=claude_credentials_json ;;
      "$HOME_DIR/.claude/oauth-token") LINE=credential=claude_oauth_token ;;
      "$HOME_DIR/.config/engineering-cockpit/token") LINE=credential=cockpit_token ;;
      */auth.json) LINE=credential=sandboxes_agent_auth_json ;;
      */.credentials.json) LINE=credential=sandboxes_agent_credentials_json ;;
      *) LINE=credential=sandboxes_agent_oauth_token ;;
    esac
    x - stat -c '%F|%a|%U|%G|%h|%s|%Y' -- "$CRED"
    [ "$XRC" -eq 0 ] || continue
    parse_stat "$R_OUT"
    N=$((N + 1))
    put step6-credentials.txt "$LINE $OKS"
  done
  set -f
  put step6-credentials.txt "credential_files_stated=$N"
  if [ "$N" -gt 0 ]; then status OBSERVED 'credential files: stat fields only'; else status NOT_VERIFIED no_credential_file_found; fi
fi

# -------------------------------------------------------------------------------------------------------------------- step 7
psi() { # psi <resource>: avg10, avg60, avg300 of the some and full lines
  [ "$XRC" -eq 0 ] || CERR=1
  for R_LN in $R_OUT; do
    case $R_LN in 'some '*) OKW=some ;; 'full '*) OKW=full ;; *) continue ;; esac
    LINE="psi_$1_$OKW"
    for W in avg10 avg60 avg300; do R_V=${R_LN#*"$W"=}; ok dec "${R_V%% *}"; LINE="$LINE $W=$OKV"; done
    put step7-capacity.txt "$LINE"
  done
}
begin 7 'host capacity (A5): cpu count, memory, pressure'
if need nproc cat; then
  CERR=0
  x - nproc
  [ "$XRC" -eq 0 ] || CERR=1
  ok num "$R_OUT"; put step7-capacity.txt "cpus=$OKV"
  x - cat "$PROC/meminfo"
  [ "$XRC" -eq 0 ] || CERR=1
  for R_LN in $R_OUT; do
    case $R_LN in
      MemTotal:*) lstrip "${R_LN#*:}"; ok num "${R_S% kB}"; put step7-capacity.txt "MemTotal_kB=$OKV" ;;
      MemAvailable:*) lstrip "${R_LN#*:}"; ok num "${R_S% kB}"; put step7-capacity.txt "MemAvailable_kB=$OKV" ;;
    esac
  done
  x - cat "$PROC/pressure/cpu"; psi cpu
  x - cat "$PROC/pressure/memory"; psi memory
  x - cat "$PROC/pressure/io"; psi io
  if [ "$CERR" -eq 0 ]; then status OBSERVED 'cpu count, memory and pressure'; else status NOT_VERIFIED capacity_probe_failed; fi
fi

# -------------------------------------------------------------------------------------------------------------------- step 8
begin 8 'VMM processes (A5): count and RSS per process of a known VMM name; no pid, no VM name, no arguments'
if need ps; then
  x - ps -eo rss=,comm=
  N=0
  for R_LN in $R_OUT; do
    lstrip "$R_LN"
    R_V=${R_S%%[ 	]*}
    lstrip "${R_S#"$R_V"}"
    case $R_S in
      msb) OKW=msb ;; microsandbox) OKW=microsandbox ;; libkrun) OKW=libkrun ;; krun) OKW=krun ;; firecracker) OKW=firecracker ;;
      cloud-hypervisor) OKW=cloud-hypervisor ;; crosvm) OKW=crosvm ;; qemu-system-*) OKW=qemu-system ;; *) continue ;;
    esac
    ok num "$R_V"
    N=$((N + 1))
    put step8-vmm.txt "vmm_process=$OKW rss_kb=$OKV"
  done
  put step8-vmm.txt "vmm_processes=$N"
  if [ "$XRC" -ne 0 ]; then status NOT_VERIFIED ps_failed
  elif [ "$N" -eq 0 ]; then status NOT_VERIFIED no_process_with_a_known_vmm_name
  else status OBSERVED 'VMM process count and RSS'; fi
fi

# ----------------------------------------------------------------------------------------------------------------------- h1
begin h1 'cockpit.env (ADR-0011 H1): COCKPIT_DATA_DIR present or absent, its value only as a validated absolute path; count of other keys'
if need stat grep cut; then
  if [ "$PRINT" = no ] && { [ -L "$ENV_FILE" ] || [ ! -f "$ENV_FILE" ]; }; then status NOT_VERIFIED cockpit_env_absent_or_symbolic_link
  else
    x - stat -c '%F|%a|%U|%G|%h|%s|%Y' -- "$ENV_FILE"
    parse_stat "$R_OUT"
    put h1-cockpit-env.txt "cockpit_env $OKS"
    if [ "$PRINT" = no ] && [ "$LINKS" != 1 ]; then status NOT_VERIFIED cockpit_env_is_a_hard_link_not_read
    else
      CERR=0
      x - grep -c -E '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$ENV_FILE"
      [ "$XRC" -le 1 ] && ok num "$R_OUT" || CERR=1
      A=$OKV
      x - grep -c -E '^[[:space:]]*(export[[:space:]]+)?COCKPIT_DATA_DIR=' "$ENV_FILE"
      [ "$XRC" -le 1 ] && ok num "$R_OUT" || CERR=1
      B=$OKV
      x - cut -c 1-4096 "$ENV_FILE"
      [ "$XRC" -eq 0 ] || CERR=1
      R_V=
      for R_LN in $R_OUT; do
        odd "$R_LN" '"' && Q=1
        odd "$R_LN" "'" && Q=1
        lstrip "$R_LN"
        case $R_S in COCKPIT_DATA_DIR=*) R_V=${R_S#COCKPIT_DATA_DIR=} ;; esac
      done
      if [ "$CERR" -ne 0 ]; then status NOT_VERIFIED cockpit_env_count_or_read_failed
      else
        if [ "$B" -eq 0 ]; then put h1-cockpit-env.txt 'COCKPIT_DATA_DIR=absent'
        elif [ "$Q" -eq 0 ] && ok path "$R_V"; then put h1-cockpit-env.txt "COCKPIT_DATA_DIR=present value=$OKV"
        else put h1-cockpit-env.txt 'COCKPIT_DATA_DIR=present value_format=unrecognised'; fi
        put h1-cockpit-env.txt "COCKPIT_DATA_DIR_lines=$B other_key_lines=$((A - B))"
        status OBSERVED 'COCKPIT_DATA_DIR and key count; no key name, no other value'
      fi
    fi
  fi
fi

# ----------------------------------------------------------------------------------------------------------------------- h3
begin h3 'where bun and msb come from (ADR-0011 H3): path, resolved target, owner, mode, and whether the target lies in a Git tree; neither is executed here'
if need realpath stat; then
  N=0
  for T in bun msb; do
    x - command -v "$T"
    R_P=$R_OUT
    [ "$PRINT" = no ] || R_P='<path>'
    case $R_P in /*|'<path>') ;; *) put h3-bun-msb.txt "$T=not_on_path"; continue ;; esac
    N=$((N + 1))
    ok path "$R_P"; LINE="$T path=$OKV"
    x - realpath -- "$R_P"
    R_T=$R_OUT
    [ "$PRINT" = no ] || R_T='<target>'
    ok path "$R_T"; LINE="$LINE target=$OKV"
    if in_git_tree "$R_T"; then LINE="$LINE target_in_git_tree=yes"; else LINE="$LINE target_in_git_tree=no"; fi
    x - stat -c '%U|%a' -- "$R_P"
    ok name "${R_OUT%%|*}"; LINE="$LINE owner=$OKV"
    ok num "${R_OUT#*|}"; LINE="$LINE mode=$OKV"
    x - stat -c '%U|%a' -- "$R_T"
    ok name "${R_OUT%%|*}"; LINE="$LINE target_owner=$OKV"
    ok num "${R_OUT#*|}"; LINE="$LINE target_mode=$OKV"
    put h3-bun-msb.txt "$LINE"
  done
  if [ "$N" -gt 0 ]; then status OBSERVED 'bun and msb location, owner and mode'; else status NOT_VERIFIED neither_bun_nor_msb_on_path; fi
fi

# ----------------------------------------------------------------------------------------------------------------------- h4
begin h4 'is HOME inside a Git work tree (ADR-0011 H4): true or false only'
if need git; then
  x - git -C "$HOME_DIR" rev-parse --is-inside-work-tree
  if [ "$XRC" -eq 0 ] && [ "$R_OUT" = true ]; then OKW=true
  elif [ "$XRC" -eq 0 ] && [ "$R_OUT" = false ]; then OKW=false
  elif in_git_tree "$HOME_DIR"; then OKW=
  else OKW=false; fi
  if [ -n "$OKW" ]; then put h4-home-git.txt "home_inside_work_tree=$OKW git_exit=$XRC"; status OBSERVED "home_inside_work_tree=$OKW"
  else status NOT_VERIFIED git_gave_no_answer_and_a_git_directory_is_above_home; fi
fi

# ------------------------------------------------------------------------------------------------------------------ manifest
begin manifest 'sha256 of every output file, inside the output directory'
[ "$PRINT" = yes ] || cd "$OUT" || die 'cannot enter the output directory'
x MANIFEST.sha256 sha256sum -- $FILES
[ "$PRINT" = no ] || exit 0
[ "$XRC" -eq 0 ] || { ANY_NV=1; printf 'MANIFEST.sha256 could not be written\n' >&2; }
[ "$MODE" = HOST ] || printf 'MODO DE TESTE: the summary above is NOT a reading of a real host\n'
printf 'output: %s (MANIFEST.sha256 covers every file)\n' "$OUT"
[ "$ANY_NV" -eq 0 ] || exit 2
[ "$MODE" = HOST ] || exit 3
exit 0
