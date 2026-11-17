#!/bin/sh
# HUM-01 collector (OPS-01) - READ-ONLY audit of the Arch host. POSIX sh (checked with `sh -n` and by tests/hum-01-collect.test.ts).
#
#   hum-01-collect.sh --print                                    list every command, execute nothing
#   hum-01-collect.sh --repo <installed checkout> --out <new dir> [--allow-token-format-read]
#
# Contract (docs/arch/hum-01.md):
#   * Every command it can execute is listed in the closed set below. `--print` shows them.
#   * Only these are ever written: files under the new output directory (mode 0700, outside any Git tree, outside --repo).
#   * A credential file only receives `stat` (type, mode, owner, size, date). It is never opened, printed, copied, compared or hashed.
#   * Nothing is run inside a VM. No service is started, stopped or restarted. No login, no prompt, no network.
#   * Each step is independent. A missing prerequisite gives NOT_VERIFIED, never PASS. Statuses: OBSERVED, FAIL, NOT_VERIFIED.
#   * Exit code: 0 all OBSERVED; 1 some FAIL; 2 some NOT_VERIFIED (and no FAIL); 64 usage error.
#
# Closed set of external commands: systemctl (show only), msb (--version, --help, list --format json), nproc, grep, sed, cut,
# head, sort, cat (ONLY of /proc/pressure/*), ps, stat, find (no action flags), systemd-cgls, timeout, sha256sum (ONLY inside
# the output directory, for MANIFEST.sha256), id, uname, date, dirname, mkdir (only the output directory), realpath, git (only `-C $HOME rev-parse --is-inside-work-tree`), and, when
# --allow-token-format-read is given, the pinned bun running scripts/service.ts and scripts/f1-acceptance.ts of --repo.
# Steps 2 and 3 are off by default: the Cockpit's `service doctor` validates the format of its own local token file, which means
# opening it (content not printed). Criterion "credentials only get stat" wins; the operator opts in explicitly.
set -u
PRINT=no
REPO=
OUT=
ALLOW_TOKEN_READ=no
RC_SEEN=0
REPO_EXERCISED=no
usage() { printf 'usage: hum-01-collect.sh --print | --repo <dir> --out <new dir> [--allow-token-format-read]\n' >&2; exit 64; }
while [ "$#" -gt 0 ]; do
  case $1 in
    --print) PRINT=yes; shift ;;
    --repo) [ "$#" -ge 2 ] || usage; REPO=$2; shift 2 ;;
    --out) [ "$#" -ge 2 ] || usage; OUT=$2; shift 2 ;;
    --allow-token-format-read) ALLOW_TOKEN_READ=yes; shift ;;
    *) usage ;;
  esac
done
OS_RELEASE=${HUM01_OS_RELEASE:-/etc/os-release}
HOME_DIR=${HOME:-/nonexistent}
PROC=${HUM01_PROC:-/proc}

# ---------------------------------------------------------------------------------------------------------- output directory
if [ "$PRINT" = no ]; then
  [ -n "$OUT" ] || usage
  case $OUT in /*) ;; *) printf 'output directory must be absolute\n' >&2; exit 64 ;; esac
  case $OUT in *[!A-Za-z0-9_./+@:,-]*) printf 'output path has unsupported characters\n' >&2; exit 64 ;; esac
  if [ -n "$REPO" ]; then
    case $REPO in /*) ;; *) printf 'repo must be absolute\n' >&2; exit 64 ;; esac
    [ -d "$REPO" ] || { printf 'repo is not a directory\n' >&2; exit 64; }
    REPO_REAL=$(CDPATH= cd -- "$REPO" && pwd -P) || exit 64
    case "$OUT/" in "$REPO_REAL"/*|"$REPO"/*) printf 'output directory must be outside the repo\n' >&2; exit 64 ;; esac
  fi
  [ ! -e "$OUT" ] || { printf 'output directory already exists; give a new one\n' >&2; exit 64; }
  PARENT=$(dirname -- "$OUT")
  [ -d "$PARENT" ] || { printf 'parent of the output directory does not exist\n' >&2; exit 64; }
  PARENT_REAL=$(CDPATH= cd -- "$PARENT" && pwd -P) || exit 64
  # No Git tree above the output directory (walk up looking for .git).
  walk=$PARENT_REAL
  while :; do
    if [ -e "$walk/.git" ]; then printf 'output directory is inside a Git tree: %s\n' "$walk" >&2; exit 64; fi
    [ "$walk" = / ] && break
    walk=$(dirname -- "$walk")
  done
  umask 077
  mkdir -m 700 -- "$OUT" || { printf 'cannot make the output directory\n' >&2; exit 64; }
  mkdir -m 700 -- "$OUT/.work"
  : > "$OUT/.mark"
  : > "$OUT/status.tsv"
fi

# -------------------------------------------------------------------------------------------------------------------- masking
# Filters applied to everything a command prints before it reaches a file: Bearer/Basic values, URL credentials, known token
# prefixes and long opaque strings are replaced; launcher text also loses every assignment value. A heuristic: read before sharing.
f_mask() {
  sed -E \
    -e 's/(([Bb][Ee][Aa][Rr][Ee][Rr]|[Bb][Aa][Ss][Ii][Cc])[[:space:]]+)[^[:space:]"'"'"']+/\1<masked>/g' \
    -e 's#(://[^/:@[:space:]]+:)[^@[:space:]]+@#\1<masked>@#g' \
    -e 's/(sk-|ghp_|gho_|xox[abp]-|eyJ)[A-Za-z0-9_.-]{8,}/<masked>/g' \
    -e 's/[A-Za-z0-9+_-]{40,}/<masked>/g'
}
# Launcher text: every NAME=value assignment loses its value (environment variable values never reach the report).
f_assign() { sed -E -e 's/([A-Za-z_][A-Za-z0-9_-]*=)("[^"]*"|'"'"'[^'"'"']*'"'"'|[^[:space:]"'"'"']+)/\1<masked>/g'; }
f_json_names() { grep -E '"(name|status|state)"' | sed -E -e 's/^[[:space:]]+//' | f_mask; }
f_launcher() { cut -c1-240 | f_assign | f_mask; }
f_head40() { sed -n '1,40p' | f_mask; }
f_vmm() { grep -E '(^|[[:space:]])(msb|microsandbox|libkrun|krun|qemu|firecracker|cloud-hypervisor|crosvm)' ; }

# -------------------------------------------------------------------------------------------------------------- command runner
# x <output file> <command> [args...]: prints the command (--print) or executes it, its output passing through $FILTER into
# $OUT/<output file>. stderr goes to <output file>.err (masked). Returns the command's exit status.
FILTER=f_mask
XCWD=
x() {
  _f=$1; shift
  if [ "$PRINT" = yes ]; then printf '  %s\n' "$*"; return 0; fi
  _rcfile="$OUT/.work/rc"
  {
    if [ -n "$XCWD" ]; then
      ( cd "$XCWD" && BUN_TMPDIR="$OUT/.work/bun-tmp" BUN_INSTALL_CACHE_DIR="$OUT/.work/bun-cache" timeout 120 "$@" 2>"$OUT/.work/err"; printf '%s' "$?" > "$_rcfile" )
    elif command -v timeout >/dev/null 2>&1; then
      timeout 30 "$@" 2>"$OUT/.work/err"; printf '%s' "$?" > "$_rcfile"
    else
      "$@" 2>"$OUT/.work/err"; printf '%s' "$?" > "$_rcfile"
    fi
  } | $FILTER >> "$OUT/$_f"
  if [ -s "$OUT/.work/err" ]; then f_mask < "$OUT/.work/err" | head -n 20 >> "$OUT/$_f.err"; fi
  RC_SEEN=$(cat "$OUT/.work/rc" 2>/dev/null || printf 99)
  return "$RC_SEEN"
}
note() { # note <file> <text>: a literal line in an output file
  if [ "$PRINT" = yes ]; then return 0; fi
  printf '%s\n' "$2" >> "$OUT/$1"
}
have() { [ "$PRINT" = yes ] && return 0; command -v "$1" >/dev/null 2>&1; }
ANY_FAIL=0
ANY_NV=0
status() { # status <step> <OBSERVED|FAIL|NOT_VERIFIED> <reason>
  [ "$PRINT" = yes ] && return 0
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$OUT/status.tsv"
  printf '%-4s %-13s %s\n' "$1" "$2" "$3"
  case $2 in FAIL) ANY_FAIL=1 ;; NOT_VERIFIED) ANY_NV=1 ;; esac
}
heading() { [ "$PRINT" = yes ] && printf '\n%s\n' "$1"; return 0; }

is_arch() { [ "$PRINT" = yes ] && return 0; grep -q -E '^ID=("|'"'"')?arch("|'"'"')?[[:space:]]*$' "$OS_RELEASE" 2>/dev/null; }

# Step prerequisite: Arch host (else everything is NOT_VERIFIED, e.g. in the development VM) and the needed commands.
need() { # need <step> <command>...
  _step=$1; shift
  if ! is_arch; then status "$_step" NOT_VERIFIED not_arch_host; return 1; fi
  for _c in "$@"; do
    if ! have "$_c"; then status "$_step" NOT_VERIFIED "missing_command_$_c"; return 1; fi
  done
  return 0
}

if [ "$PRINT" = yes ]; then
  printf 'HUM-01 collector: commands that would be executed (nothing is executed now).\n'
  printf 'Every command runs under timeout(1) when present. Output passes through a masking filter before it is written under the output directory.\n'
  printf 'Host precondition: %s must say ID=arch (grep). Otherwise every step is NOT_VERIFIED.\n' "$OS_RELEASE"
fi

# ------------------------------------------------------------------------------------------------------------------- step 1
heading 'step 1 - where the service runs (A1)'
if need 1 systemctl; then
  FILTER=f_mask
  if x step1-unit.txt systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState \
     && { [ "$PRINT" = yes ] || grep -q '^WorkingDirectory=' "$OUT/step1-unit.txt"; }; then
    status 1 OBSERVED "unit properties read (a not-found or inactive unit is still a reading)"
  else status 1 NOT_VERIFIED systemctl_show_failed; fi
fi

# ----------------------------------------------------------------------------------------------- steps 2 and 3 (opt-in, see header)
BUN=
find_bun() {
  [ "$PRINT" = yes ] && { BUN='<pinned bun>'; return 0; }
  _want=$(head -n 1 "$REPO/.bun-version" 2>/dev/null || true)
  for _cand in "$REPO/tools/runtime/node_modules/.bin/bun" "$(command -v bun 2>/dev/null || true)"; do
    [ -n "$_cand" ] && [ -x "$_cand" ] || continue
    [ -n "$_want" ] && [ "$("$_cand" --version 2>/dev/null)" = "$_want" ] && { BUN=$_cand; return 0; }
  done
  return 1
}
bun_gate() { # bun_gate <step>
  if ! need "$1" systemctl; then return 1; fi
  if [ "$PRINT" = no ]; then
    if [ "$ALLOW_TOKEN_READ" != yes ]; then status "$1" NOT_VERIFIED needs_allow_token_format_read; return 1; fi
    if [ -z "$REPO" ]; then status "$1" NOT_VERIFIED repo_not_given; return 1; fi
    if ! find_bun; then status "$1" NOT_VERIFIED pinned_bun_unavailable; return 1; fi
  else find_bun; fi
  return 0
}
heading 'step 2 - service doctor (A1, health) - only with --allow-token-format-read; bun runs directly, never through scripts/cockpit (it makes a directory inside the repo)'
if bun_gate 2; then
  XCWD=$REPO; FILTER=f_mask; REPO_EXERCISED=yes
  x step2-doctor.txt "$BUN" --no-env-file scripts/service.ts doctor; _r=$?
  XCWD=
  case $_r in 0) status 2 OBSERVED "doctor exit 0" ;; 1) status 2 FAIL "doctor reported FAIL (see step2-doctor.txt)" ;; *) status 2 NOT_VERIFIED "doctor_exit_$_r" ;; esac
fi
heading 'step 3 - f1-accept real-readonly, no provider session (A2) - same opt-in'
if bun_gate 3; then
  XCWD=$REPO; FILTER=f_mask; REPO_EXERCISED=yes
  x step3-f1-real-readonly.txt "$BUN" --no-env-file scripts/f1-acceptance.ts real-readonly "${OUT:-OUTPUT_DIR}/f1-real-readonly"; _r=$?
  XCWD=
  case $_r in 0) status 3 OBSERVED "overall PASS reported by the tool" ;; 1) status 3 FAIL "tool reported FAIL (see step3 file)" ;; 2) status 3 NOT_VERIFIED "tool_overall_not_verified (service inactive or unprobed)" ;; *) status 3 NOT_VERIFIED "tool_exit_$_r" ;; esac
fi

# ------------------------------------------------------------------------------------------------------------------- step 4
heading 'step 4 - msb version, help, VM names and states (A6)'
MSB_LIST_OK=no
if need 4 msb; then
  FILTER=f_mask
  x step4-msb.txt msb --version; _a=$?
  x step4-msb.txt msb --help; _b=$?
  FILTER=f_json_names
  x step4-vms.txt msb list --format json; _c=$?
  FILTER=f_mask
  if [ "$_a" -ne 0 ] || [ "$_b" -ne 0 ]; then status 4 NOT_VERIFIED "msb_version_or_help_failed"
  elif [ "$_c" -ne 0 ]; then status 4 NOT_VERIFIED "msb_list_failed"
  elif [ "$PRINT" = no ] && [ ! -s "$OUT/step4-vms.txt" ]; then status 4 NOT_VERIFIED "msb_list_has_no_recognised_name_or_state_fields"
  else MSB_LIST_OK=yes; status 4 OBSERVED "version, help and VM names/states recorded (only name/status/state lines of the JSON are kept)"; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 5
heading 'step 5 - launchers read as text, values masked (A3). Launchers are never executed'
LAUNCH_PATTERN='OPENAI_API_KEY|CODEX_API_KEY|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|apiKeyHelper|codex-auth|claude-auth|auth\.json|\.credentials|CODEX_HOME|CLAUDE_CONFIG_DIR|XDG_|HOME=|--user|-u |--env|-e |--volume|-v |--mount|msb |/usr/local/bin/(codex|claude)'
if need 5 grep; then
  _found=0
  if [ "$PRINT" = yes ]; then _list='LAUNCHER'; else _list="$HOME_DIR/sandboxes/agent/*sandbox*.sh $HOME_DIR/bin/*sandbox*.sh $HOME_DIR/.local/bin/*sandbox*.sh"; fi
  [ "$PRINT" = yes ] && printf '  (LAUNCHER = each file matching ~/sandboxes/agent/*sandbox*.sh, ~/bin/*sandbox*.sh, ~/.local/bin/*sandbox*.sh)\n'
  for _l in $_list; do
    if [ "$PRINT" = no ]; then [ -f "$_l" ] || continue; fi
    _found=1
    note step5-launchers.txt "== $_l"
    FILTER=f_mask
    x step5-launchers.txt stat -c '%F %a %U:%G %s bytes %y' -- "$_l"
    FILTER=f_launcher
    x step5-launchers.txt grep -n -E -- "$LAUNCH_PATTERN" "$_l"
    FILTER=f_mask
  done
  if [ "$PRINT" = yes ]; then :
  elif [ "$_found" -eq 0 ]; then status 5 NOT_VERIFIED "no_launcher_found_under_sandboxes_agent_bin_or_local_bin"
  else status 5 OBSERVED "launcher lines about auth, users, env names and mounts recorded; env values masked"; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 6
heading 'step 6 - credential files: stat only, never opened (A4, host part)'
if need 6 stat find; then
  _seen=0
  for _c in "$HOME_DIR/.codex/auth.json" "$HOME_DIR/.claude/.credentials.json" "$HOME_DIR/.claude/oauth-token"; do
    if [ "$PRINT" = no ]; then [ -e "$_c" ] || [ -L "$_c" ] || { note step6-credentials-absent.txt "absent $_c"; continue; }; fi
    _seen=1
    x step6-credentials-stat.txt stat -c '%F %a %U:%G %s bytes %y %n' -- "$_c"
  done
  x step6-credential-paths.txt find "$HOME_DIR/sandboxes/agent" -maxdepth 4 '(' -name auth.json -o -name .credentials.json -o -name oauth-token ')' -print
  if [ "$PRINT" = no ]; then
    sort -u "$OUT/step6-credential-paths.txt" 2>/dev/null | while IFS= read -r _p; do
      [ -n "$_p" ] || continue
      stat -c '%F %a %U:%G %s bytes %y %n' -- "$_p" >> "$OUT/step6-credentials-stat.txt" 2>/dev/null
    done
    if [ -s "$OUT/step6-credentials-stat.txt" ]; then status 6 OBSERVED "credential files: type, mode, owner, size and date only"
    else status 6 NOT_VERIFIED "no_credential_file_path_found"; fi
  else printf '  stat -c ... -- <each credential file found above>\n'; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 7
heading 'step 7 - capacity of the host (A5)'
if need 7 nproc grep cat systemd-cgls head; then
  FILTER=f_mask
  x step7-capacity.txt nproc; _a=$?
  x step7-capacity.txt grep -E 'MemTotal|MemAvailable' "$PROC/meminfo"; _b=$?
  x step7-capacity.txt cat "$PROC/pressure/cpu" "$PROC/pressure/memory" "$PROC/pressure/io"; _c=$?
  FILTER=f_head40
  x step7-cgls.txt systemd-cgls --user --no-pager; _d=$?
  FILTER=f_mask
  if [ "$_a" -eq 0 ] && [ "$_b" -eq 0 ] && [ "$_c" -eq 0 ] && [ "$_d" -eq 0 ]; then status 7 OBSERVED "cpu count, memory, pressure and cgroup tree (first 40 lines)"
  else status 7 NOT_VERIFIED "capacity_probe_failed_cpu${_a}_mem${_b}_psi${_c}_cgls${_d}"; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 8
heading 'step 8 - VMM process name and memory for the VMs listed as running (A5)'
if need 8 ps; then
  if [ "$MSB_LIST_OK" != yes ] && [ "$PRINT" = no ]; then status 8 NOT_VERIFIED "step4_vm_list_unavailable"
  elif [ "$PRINT" = no ] && ! grep -q -i -w -E 'running|started' "$OUT/step4-vms.txt"; then status 8 NOT_VERIFIED "no_vm_listed_as_running"
  else
    FILTER=f_vmm
    note step8-vmm.txt 'pid rss(kB) etimes(s) comm'
    x step8-vmm.txt ps -eo pid=,rss=,etimes=,comm=; _a=$?
    FILTER=f_mask
    if [ "$PRINT" = yes ]; then :
    elif [ "$_a" -ne 0 ]; then status 8 NOT_VERIFIED "ps_failed"
    elif [ "$(grep -c . "$OUT/step8-vmm.txt")" -le 1 ]; then status 8 NOT_VERIFIED "no_vmm_process_matched_the_known_names"
    else status 8 OBSERVED "VMM processes: pid, rss, elapsed, command name (no arguments)"; fi
  fi
fi

# ----------------------------------------------------------------------------------------- extra reads for the install design
heading 'step h1 - data directory in use: only the COCKPIT_DATA_DIR line of cockpit.env, and the NAMES of its other keys (ADR-0011 H1, partial)'
ENV_FILE=$HOME_DIR/.config/engineering-cockpit/cockpit.env
TOKEN_FILE=$HOME_DIR/.config/engineering-cockpit/token
if need h1 grep stat; then
  if [ "$PRINT" = no ] && [ ! -f "$ENV_FILE" ]; then status h1 NOT_VERIFIED env_file_absent
  else
    FILTER=f_mask
    x h1-data-dir.txt grep -E '^(export[[:space:]]+)?COCKPIT_DATA_DIR=' "$ENV_FILE"; _a=$?
    x h1-env-key-names.txt grep -o -E '^(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' "$ENV_FILE"
    if [ "$PRINT" = yes ] || [ -e "$TOKEN_FILE" ] || [ -L "$TOKEN_FILE" ]; then x h1-token-stat.txt stat -c '%F %a %U:%G %s bytes %y %n' -- "$TOKEN_FILE"; else note h1-token-stat.txt "absent $TOKEN_FILE"; fi
    case $_a in 0) status h1 OBSERVED "COCKPIT_DATA_DIR line recorded; other keys: names only; token file: stat only" ;; 1) status h1 OBSERVED "COCKPIT_DATA_DIR not set in cockpit.env (key names recorded)" ;; *) status h1 NOT_VERIFIED "env_file_unreadable" ;; esac
  fi
fi

heading 'step h3 - where bun and msb come from: path, owner and mode of the file and of its resolved target; only --version is executed (ADR-0011 H3)'
if need h3 stat realpath; then
  _any=0
  for _n in bun msb; do
    _p=$(command -v "$_n" 2>/dev/null || true)
    if [ "$PRINT" = yes ]; then _p="PATH_OF_$_n"; fi
    if [ -z "$_p" ]; then note h3-resolve.txt "$_n: not found on PATH"; continue; fi
    _any=1
    note h3-resolve.txt "== $_n at $_p"
    x h3-resolve.txt stat -c '%U %a %n' -- "$_p"
    x h3-resolve.txt realpath -- "$_p"
    if [ "$PRINT" = no ]; then _t=$(realpath -- "$_p" 2>/dev/null || true); [ -n "$_t" ] && x h3-resolve.txt stat -c '%U %a %n' -- "$_t"; else x h3-resolve.txt stat -c '%U %a %n' -- "RESOLVED_TARGET_OF_$_n"; fi
    x h3-resolve.txt "$_p" --version
  done
  if [ "$PRINT" = yes ]; then :
  elif [ "$_any" -eq 1 ]; then status h3 OBSERVED "bun/msb path, owner, mode and resolved target recorded (absent ones noted)"
  else status h3 NOT_VERIFIED "neither_bun_nor_msb_on_path"; fi
fi

heading 'step h4 - is HOME inside a Git work tree (yes or no only) (ADR-0011 H4)'
if need h4 git; then
  FILTER=f_mask
  x h4-home-git.txt git -C "$HOME_DIR" rev-parse --is-inside-work-tree; _a=$?
  if [ "$PRINT" = yes ]; then :
  elif [ "$_a" -eq 0 ]; then status h4 OBSERVED "home_inside_work_tree=$(head -n 1 "$OUT/h4-home-git.txt")"
  elif grep -q 'not a git repository' "$OUT/h4-home-git.txt.err" 2>/dev/null; then note h4-home-git.txt false; status h4 OBSERVED "home_inside_work_tree=false"
  else status h4 NOT_VERIFIED "git_failed_for_another_reason_exit_$_a"; fi
fi

heading 'step h5 - host source paths of the volumes the launchers mount (text only, nothing executed) (ADR-0011 H5)'
f_volsrc() { grep -o -E -- '(--volume|-v|--mount)[= ]+["'"'"']?[^: "'"'"']+' | sed -E 's/^(--volume|-v|--mount)[= ]+["'"'"']?//' | f_mask; }
f_mountsrc() { grep -o -E -- '(src|source)=[^, "'"'"']+' | f_mask; }
if need h5 grep; then
  _found=0
  if [ "$PRINT" = yes ]; then _list='LAUNCHER'; else _list="$HOME_DIR/sandboxes/agent/*sandbox*.sh $HOME_DIR/bin/*sandbox*.sh $HOME_DIR/.local/bin/*sandbox*.sh"; fi
  for _l in $_list; do
    if [ "$PRINT" = no ]; then [ -f "$_l" ] || continue; fi
    _found=1
    note h5-volume-sources.txt "== $_l"
    FILTER=f_volsrc
    x h5-volume-sources.txt grep -E -- '--volume|-v |--mount' "$_l"
    FILTER=f_mountsrc
    x h5-volume-sources.txt grep -E -- '--mount' "$_l"
    FILTER=f_mask
  done
  if [ "$PRINT" = yes ]; then x h5-local-or-config.txt grep -n -E '[.]local|[.]config' '<output>/h5-volume-sources.txt'
  elif [ "$_found" -eq 0 ]; then status h5 NOT_VERIFIED "no_launcher_found"
  else
    x h5-local-or-config.txt grep -n -E '[.]local|[.]config' "$OUT/h5-volume-sources.txt"
    if [ -s "$OUT/h5-local-or-config.txt" ]; then _m=yes; else _m=no; fi
    status h5 OBSERVED "volume sources recorded; a source mentioning .local or .config: $_m"
  fi
fi

# --------------------------------------------------------------------------------------- nothing was written inside the repo
if [ "$PRINT" = yes ]; then
  heading 'check - nothing inside --repo changed while the collector worked'
  x repo-touched.txt find '<repo>' -newer '<output>/.mark' -print
  heading 'manifest - sha256 of every output file, computed inside the output directory'
  printf '  sha256sum <each file of the output directory>\n'
  exit 0
fi
if [ "$REPO_EXERCISED" = yes ]; then
  x repo-touched.txt find "$REPO" -newer "$OUT/.mark" -print
  if [ -s "$OUT/repo-touched.txt" ]; then status repo FAIL "files inside the repo are newer than the begin mark (see repo-touched.txt)"
  else status repo OBSERVED "no file inside the repo is newer than the begin mark"; fi
fi

# ----------------------------------------------------------------------------------------------------------- report, manifest
{
  printf '# HUM-01 report (names and states only)\n'
  printf 'date_utc: %s\nuser_uid: %s\nkernel: %s\nrepo: %s\n\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(id -u)" "$(uname -sr)" "${REPO:-not given}"
  printf 'step\tstatus\treason\n'
  cat "$OUT/status.tsv"
} > "$OUT/REPORT.md"
(
  cd "$OUT" || exit 1
  find . -path ./.work -prune -o -type f ! -name MANIFEST.sha256 -print | sort | while IFS= read -r _f; do sha256sum -- "$_f"; done > MANIFEST.sha256
)
printf 'output: %s (MANIFEST.sha256 written)\n' "$OUT"
[ "$ANY_FAIL" -eq 0 ] || exit 1
[ "$ANY_NV" -eq 0 ] || exit 2
exit 0
