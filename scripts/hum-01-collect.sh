#!/bin/sh
# HUM-01 collector (OPS-01) - READ-ONLY audit of the Arch host. POSIX sh (checked with `sh -n` and by tests/hum-01-collect.test.ts).
#
#   hum-01-collect.sh --help                                     what it does, and what the opt-in steps execute underneath
#   hum-01-collect.sh --print                                    list every command, execute nothing
#   hum-01-collect.sh --repo <installed checkout> --out <new dir>
#   hum-01-collect.sh --repo <dir> --out <new dir> --execute-installation-checkout-code --manifest-sha256 <64 hex>
#
# Contract (docs/arch/hum-01.md):
#   * Output is built ONLY by positive extraction: for each source (launcher, msb list, ExecStart, cockpit.env, tool output) a
#     filter says what may leave (variable NAMES without values, flag names, volume source paths, name/status/state pairs,
#     the executable path without arguments, the COCKPIT_DATA_DIR line). Nothing else is written; whatever matches no pattern is
#     only counted ("unclassified_lines=N"). There is no masking of whole lines anywhere.
#   * Only files under the new output directory are written (mode 0700, outside any Git tree, outside --repo, real paths compared).
#   * A credential file only receives `stat`. It is never opened, printed, copied, compared or hashed.
#   * Launchers that are symbolic links are not read.
#   * No command is executed inside a VM. No service is started, stopped or restarted. No session, no prompt, no network.
#   * Without --execute-installation-checkout-code no binary or script from inside --repo is executed (not even for a version).
#   * Each step is independent. A missing prerequisite gives NOT_VERIFIED, never PASS. Statuses: OBSERVED, FAIL, NOT_VERIFIED.
#   * Exit code: 0 all OBSERVED; 1 some FAIL; 2 some NOT_VERIFIED (and no FAIL); 64 usage error.
#   * Refuses to work as uid 0. Test hooks (HUM01_OS_RELEASE, HUM01_PROC) exist only with HUM01_TEST=1 and then the output says MODO DE TESTE.
#
# Closed set of external commands: systemctl (show only), msb (--version, --help, list --format json), nproc, grep, sed, cut,
# head, sort, cat (ONLY of /proc/pressure/*), ps, stat, find (no action flags), systemd-cgls, timeout, sha256sum (output directory
# and, with the opt-in, docs/artifact.sha256 of --repo), id, uname, date, dirname, mkdir (only the output directory), realpath,
# git (only `-C $HOME rev-parse --is-inside-work-tree`), and, with the opt-in, bun running scripts/service.ts and
# scripts/f1-acceptance.ts of --repo.
set -u
export LC_ALL=C
export GIT_CONFIG_NOSYSTEM=1
export GIT_CONFIG_GLOBAL=/dev/null
PRINT=no
REPO=
OUT=
EXEC_CHECKOUT=no
MANIFEST_SHA=
REPO_REAL=
OUT_REAL=
RC_SEEN=0
REPO_EXERCISED=no
BUN_SOURCE=
TEST_MODE=no
[ "${HUM01_TEST:-}" = 1 ] && TEST_MODE=yes

explain_tools() {
  printf 'With --execute-installation-checkout-code --manifest-sha256 <hash>, steps 2 and 3 execute CODE and the Bun of the installed checkout.\n'
  printf 'Before anything is executed: sha256sum --check --strict --quiet docs/artifact.sha256 inside --repo, and the SHA-256 of docs/artifact.sha256 itself must equal <hash>.\n'
  printf 'What those tools do underneath (read from their code): systemctl --user show-environment and show; journalctl --user -u <unit> -n 5000\n'
  printf '(read into memory, never printed); loginctl show-user (Linger); git rev-parse (short commit); they open the Cockpit token file to check its FORMAT\n'
  printf '(at most 257 bytes, only valid/invalid is kept); read /proc/<pid>/environ and cmdline of the service when active (only names are used);\n'
  printf 'execute "<each directory of PATH from cockpit.env>/bun --version"; and make unauthenticated GETs on 127.0.0.1 (each GET adds an auth_failed\n'
  printf 'line to the service journal when the service is active). The manifest does not cover node_modules or tools/runtime (the bun binary).\n'
}
usage() {
  printf 'usage: hum-01-collect.sh --help | --print | --repo <dir> --out <new dir> [--execute-installation-checkout-code --manifest-sha256 <64 hex>]\n' >&2
  exit 64
}
while [ "$#" -gt 0 ]; do
  case $1 in
    --help) printf 'HUM-01 read-only collector. See the header of this file and docs/arch/hum-01.md.\n'; explain_tools; exit 0 ;;
    --print) PRINT=yes; shift ;;
    --repo) [ "$#" -ge 2 ] || usage; REPO=$2; shift 2 ;;
    --out) [ "$#" -ge 2 ] || usage; OUT=$2; shift 2 ;;
    --execute-installation-checkout-code) EXEC_CHECKOUT=yes; shift ;;
    --manifest-sha256) [ "$#" -ge 2 ] || usage; MANIFEST_SHA=$2; shift 2 ;;
    *) usage ;;
  esac
done
if [ -n "$MANIFEST_SHA" ]; then
  printf '%s\n' "$MANIFEST_SHA" | grep -q -E '^[0-9a-f]{64}$' || { printf 'manifest hash must be 64 lowercase hex characters\n' >&2; exit 64; }
fi
if [ "$TEST_MODE" = yes ]; then
  OS_RELEASE=${HUM01_OS_RELEASE:-/etc/os-release}
  PROC=${HUM01_PROC:-/proc}
else
  if [ -n "${HUM01_OS_RELEASE:-}${HUM01_PROC:-}" ]; then printf 'test hooks need HUM01_TEST=1\n' >&2; exit 64; fi
  OS_RELEASE=/etc/os-release
  PROC=/proc
fi
HOME_DIR=${HOME:-/nonexistent}
if [ "$PRINT" = no ] && [ "$TEST_MODE" = no ] && [ "$(id -u)" = 0 ]; then
  printf 'refusing to work as uid 0: use the operator account\n' >&2
  exit 64
fi

# ---------------------------------------------------------------------------------------------------------- output directory
if [ "$PRINT" = no ]; then
  [ -n "$OUT" ] || usage
  case $OUT in /*) ;; *) printf 'output directory must be absolute\n' >&2; exit 64 ;; esac
  case $OUT in *[!A-Za-z0-9_./+@:,-]*) printf 'output path has unsupported characters\n' >&2; exit 64 ;; esac
  [ ! -e "$OUT" ] && [ ! -L "$OUT" ] || { printf 'output directory already exists; give a new one\n' >&2; exit 64; }
  PARENT=$(dirname -- "$OUT")
  [ -d "$PARENT" ] || { printf 'parent of the output directory does not exist\n' >&2; exit 64; }
  PARENT_REAL=$(CDPATH= cd -- "$PARENT" && pwd -P) || exit 64
  OUT_REAL="$PARENT_REAL/${OUT##*/}"
  if [ -n "$REPO" ]; then
    case $REPO in /*) ;; *) printf 'repo must be absolute\n' >&2; exit 64 ;; esac
    [ -d "$REPO" ] || { printf 'repo is not a directory\n' >&2; exit 64; }
    REPO_REAL=$(CDPATH= cd -- "$REPO" && pwd -P) || exit 64
    case "$OUT_REAL/" in "$REPO_REAL"/*) printf 'output directory must be outside the repo\n' >&2; exit 64 ;; esac
    case "$REPO_REAL/" in "$OUT_REAL"/*) printf 'repo must be outside the output directory\n' >&2; exit 64 ;; esac
  fi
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
  if [ "$TEST_MODE" = yes ]; then printf 'MODO DE TESTE (HUM01_TEST=1): this output is NOT a reading of a real host\n'; fi
fi

# --------------------------------------------------------------------------------------------------------- positive filters
# A filter reads the raw output of a command on stdin and writes ONLY what its patterns extract. A line that matches no
# pattern becomes the tag UNCLASSIFIED, which x() turns into a count. Delimiter # is never part of a pattern.
f_unit() { sed -n -E -e '/^[[:space:]]*$/d' \
  -e 's#^WorkingDirectory=(/[A-Za-z0-9_./+@~-]{0,200})$#WorkingDirectory=\1#p;t' \
  -e 's#^WorkingDirectory=$#WorkingDirectory=(empty)#p;t' \
  -e 's#^(ActiveState|LoadState)=([a-z-]{1,24})$#\1=\2#p;t' \
  -e 's#^ExecStart=\{ path=(/[A-Za-z0-9_./+@~-]{1,200}) ;.*$#ExecStart_executable=\1#p;t' \
  -e 's#^ExecStart=$#ExecStart=(empty)#p;t' \
  -e 's#^EnvironmentFiles=(/[A-Za-z0-9_./+@~-]{1,200})( \(ignore_errors=(yes|no)\))?$#EnvironmentFiles=\1#p;t' \
  -e 's#^EnvironmentFiles=$#EnvironmentFiles=(empty)#p;t' \
  -e 's#.*#UNCLASSIFIED#p'; }
f_version() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^([A-Za-z0-9 ._+()-]{1,60})$#version=\1#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_help() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^ {1,8}([a-z][a-z0-9-]{0,24})( {2,}.*)?$#help_command=\1#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_pairs() { grep -o -E '"(name|status|state)"[[:space:]]*:[[:space:]]*"[A-Za-z0-9_.:-]{1,80}"' | sed -E 's#^"([a-z]+)"[[:space:]]*:[[:space:]]*"([^"]*)"$#\1=\2#'; }
f_fields() { grep -o -E '"[A-Za-z0-9_-]{1,40}"[[:space:]]*:' | grep -c . | sed -E 's#^([0-9]{1,7})$#json_fields_seen=\1#'; }
f_stat() { sed -n -E -e '/^[[:space:]]*$/d' \
  -e 's#^([a-z ]{1,30}) ([0-7]{3,4}) ([A-Za-z0-9_.-]{1,32}):([A-Za-z0-9_.-]{1,32}) ([0-9]{1,15}) bytes ([0-9]{4}-[0-9]{2}-[0-9]{2} [0-9:.]{8,20} [+-][0-9]{4}) (/[A-Za-z0-9_./+@~-]{1,200})$#type=\1 mode=\2 owner=\3:\4 size=\5 mtime=\6 path=\7#p;t' \
  -e 's#.*#UNCLASSIFIED#p'; }
f_statom() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^([A-Za-z0-9_.-]{1,32}) ([0-7]{3,4}) (/[A-Za-z0-9_./+@~-]{1,200})$#owner=\1 mode=\2 path=\3#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_path() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^(/[A-Za-z0-9_./+@~-]{1,200})$#path=\1#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_pathonly() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^(/[A-Za-z0-9_./+@~-]{1,200})$#\1#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_nproc() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^([0-9]{1,5})$#cpus=\1#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_meminfo() { sed -n -E -e 's#^(MemTotal|MemAvailable):[[:space:]]+([0-9]{1,12}) kB$#\1_kB=\2#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_psi() { sed -n -E -e 's#^(some|full) (avg10=[0-9.]+) (avg60=[0-9.]+) (avg300=[0-9.]+) total=[0-9]+$#\1 \2 \3 \4#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_cgls() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^[^A-Za-z0-9]*([A-Za-z0-9_.@:\\-]{1,100}\.(service|scope|slice))$#unit=\1#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_vmm() { sed -n -E -e 's#^[[:space:]]*([0-9]+)[[:space:]]+([0-9]+)[[:space:]]+([0-9]+)[[:space:]]+(msb|microsandbox|libkrun|krun|qemu-system-[a-z0-9_]+|firecracker|cloud-hypervisor|crosvm)[[:space:]]*$#pid=\1 rss_kb=\2 etimes_s=\3 comm=\4#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_git() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^(true|false)$#home_inside_work_tree=\1#p;t' -e 's#^fatal: not a git repository.*$#home_inside_work_tree=false#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_count() { sed -n -E -e 's#^([0-9]{1,7})$#unclassified_lines=\1#p'; }
f_total() { sed -n -E -e 's#^([0-9]{1,7})$#lines_total=\1#p'; }
f_hash() { sed -n -E -e 's#^([0-9a-f]{64}) .*$#\1#p'; }
f_none() { sed -n -e 'd'; }
f_doctor() { sed -n -E -e '/^[[:space:]]*$/d' -e 's#^(PASS|WARN|FAIL|INFO|NOT_VERIFIED)[[:space:]]+([a-z0-9_]{1,40})([[:space:]].*)?$#\1 \2#p;t' -e 's#.*#UNCLASSIFIED#p'; }
f_f1() { sed -n -E -e '/^[[:space:]]*$/d' \
  -e 's#^(PASS|WARN|FAIL|INFO|NOT_VERIFIED)[[:space:]]+([a-z0-9_]{1,40})([[:space:]]+([a-z][a-z0-9_]{0,60}))?.*$#\1 \2 \4#p;t' \
  -e 's#^overall: (PASS|FAIL|NOT_VERIFIED).*$#overall=\1#p;t' \
  -e 's#.*#UNCLASSIFIED#p'; }
f_datadir() { sed -n -E -e '/^[[:space:]]*(export[[:space:]]+)?COCKPIT_DATA_DIR=/!d' \
  -e 's#^[[:space:]]*(export[[:space:]]+)?COCKPIT_DATA_DIR=["'"'"']?(/[A-Za-z0-9_./+@~-]{1,200})["'"'"']?[[:space:]]*$#COCKPIT_DATA_DIR=\2#;t done' \
  -e 's#.*#COCKPIT_DATA_DIR=<unrecognised_value_format>#' -e ':done' -e 'p'; }
f_envkeys() { sed -n -E -e '/^[[:space:]]*(#.*)?$/d' \
  -e 's#^[[:space:]]*(export[[:space:]]+)?([A-Z][A-Z0-9]{0,20}(_[A-Z0-9]{1,20}){1,6})=.*$#env_key=\2#p;t' \
  -e 's#.*#UNCLASSIFIED#p'; }
# Launcher text (read with `grep -E .`): each filter prints only names, flags and source paths.
f_l_env() { grep -o -E '^[[:space:]]*(export[[:space:]]+)?[A-Z][A-Z0-9]{0,20}(_[A-Z0-9]{1,20}){1,6}=|(--env|-e)[= ][[:space:]]*["'"'"']?[A-Z][A-Z0-9_]{0,40}' | sed -E -e 's#^[[:space:]]*(export[[:space:]]+)?##' -e 's#^(--env|-e)[= ][[:space:]]*["'"'"']?##' -e 's#=$##' -e 's#^#env_name=#'; }
f_l_flags() { grep -o -E '(^|[[:space:]])--?[A-Za-z][A-Za-z-]{0,30}' | sed -E -e 's#^[[:space:]]+##' -e 's#^#flag=#'; }
f_l_msb() { grep -o -E '(^|[[:space:];|&])msb[[:space:]]+[a-z][a-z-]{0,20}' | sed -E -e 's#^.*msb[[:space:]]+#msb_subcommand=#'; }
f_l_vocab() { grep -o -w -E 'auth\.json|\.credentials\.json|oauth-token|CODEX_HOME|CLAUDE_CONFIG_DIR|XDG_[A-Z_]{1,30}|HOME|OPENAI_API_KEY|CODEX_API_KEY|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|apiKeyHelper|codex-auth|claude-auth' | sed -E 's#^#mentions=#'; }
f_l_vol() { grep -o -E '(--volume|-v)[= ]+["'"'"']?[A-Za-z0-9_./+@~${}-]{1,120}' | sed -E 's#^(--volume|-v)[= ]+["'"'"']?#volume_source=#'; }
f_l_mount() { grep -o -E '(src|source)=[A-Za-z0-9_./+@~${}-]{1,120}' | sed -E 's#^(src|source)=#mount_source=#'; }
LAUNCH_CLASSIFIED='^[[:space:]]*(export[[:space:]]+)?[A-Z][A-Z0-9]*(_[A-Z0-9]+)+=|(^|[[:space:]])--?[A-Za-z]|(^|[[:space:];|&])msb[[:space:]]+[a-z]|auth\.json|credentials|oauth-token|CODEX_HOME|CLAUDE_CONFIG_DIR|XDG_|HOME|API_KEY|apiKeyHelper|codex-auth|claude-auth|(src|source)='

# -------------------------------------------------------------------------------------------------------------- command runner
# x <output file> <command> [args...]: prints the command (--print) or executes it. The command's stdout (and stderr when
# XMERGE=yes) passes through $FILTER; only the filter's extraction reaches $OUT/<output file>. stderr is otherwise discarded.
FILTER=f_none
XCWD=
XMERGE=no
x() {
  _f=$1; shift
  if [ "$PRINT" = yes ]; then printf '  %s%s\n' "${XCWD:+(in the repo) }" "$*"; return 0; fi
  _stage="$OUT/.work/stage"
  : > "$_stage"
  {
    (
      if [ -n "$XCWD" ]; then
        cd "$XCWD" || exit 99
        export BUN_TMPDIR="$OUT/.work/bun-tmp" BUN_INSTALL_CACHE_DIR="$OUT/.work/bun-cache" BUN_RUNTIME_TRANSPILER_CACHE_PATH=0
        _t=120
      else
        _t=30
      fi
      if command -v timeout >/dev/null 2>&1; then
        if [ "$XMERGE" = yes ]; then timeout "$_t" "$@" 2>&1 < /dev/null; else timeout "$_t" "$@" 2>/dev/null < /dev/null; fi
      else
        if [ "$XMERGE" = yes ]; then "$@" 2>&1 < /dev/null; else "$@" 2>/dev/null < /dev/null; fi
      fi
      printf '%s\n' "$?" > "$OUT/.work/rc"
    )
  } | $FILTER > "$_stage"
  RC_SEEN=99
  read -r RC_SEEN < "$OUT/.work/rc" || RC_SEEN=99
  grep -v -x 'UNCLASSIFIED' "$_stage" | sed -n '1,200p' >> "$OUT/$_f"
  _n=$(grep -c -x 'UNCLASSIFIED' "$_stage")
  if [ "${_n:-0}" -gt 0 ]; then printf 'unclassified_lines=%s\n' "$_n" >> "$OUT/$_f"; fi
  return "$RC_SEEN"
}
note() { # note <file> <text>: a literal line written by this script itself (no external data)
  if [ "$PRINT" = yes ]; then return 0; fi
  printf '%s\n' "$2" >> "$OUT/$1"
}
have() { [ "$PRINT" = yes ] && return 0; command -v "$1" >/dev/null 2>&1; }
outside_repo() { # the resolved path of a command must not be inside --repo or the output directory
  [ "$PRINT" = yes ] && return 0
  _pp=$(command -v "$1" 2>/dev/null) || return 1
  _rp=$(realpath -- "$_pp" 2>/dev/null) || return 1
  if [ -n "$REPO_REAL" ]; then case "$_rp/" in "$REPO_REAL"/*) return 1 ;; esac; fi
  case "$_rp/" in "$OUT_REAL"/*) return 1 ;; esac
  return 0
}
ANY_FAIL=0
ANY_NV=0
status() { # status <step> <OBSERVED|FAIL|NOT_VERIFIED> <reason: literal text of this script>
  [ "$PRINT" = yes ] && return 0
  printf '%s\t%s\t%s\n' "$1" "$2" "$3" >> "$OUT/status.tsv"
  printf '%-4s %-13s %s\n' "$1" "$2" "$3"
  case $2 in FAIL) ANY_FAIL=1 ;; NOT_VERIFIED) ANY_NV=1 ;; esac
}
heading() { [ "$PRINT" = yes ] && printf '\n%s\n' "$1"; return 0; }
safe_label() { # a file name is shown only if made of safe characters
  case $1 in *[!A-Za-z0-9_./+@~-]*) printf '<unusual name>' ;; *) printf '%s' "$1" ;; esac
}

is_arch() { [ "$PRINT" = yes ] && return 0; grep -q -E '^ID=("|'"'"')?arch("|'"'"')?[[:space:]]*$' "$OS_RELEASE" 2>/dev/null; }

need() { # need <step> <command>...
  _step=$1; shift
  if ! is_arch; then status "$_step" NOT_VERIFIED not_arch_host; return 1; fi
  for _c in "$@"; do
    if ! have "$_c"; then status "$_step" NOT_VERIFIED "missing_command_$_c"; return 1; fi
    if ! outside_repo "$_c"; then status "$_step" NOT_VERIFIED "command_resolves_inside_repo_or_output_$_c"; return 1; fi
  done
  return 0
}

if [ "$PRINT" = yes ]; then
  printf 'HUM-01 collector: commands that would be executed (nothing is executed now).\n'
  [ "$TEST_MODE" = yes ] && printf 'MODO DE TESTE (HUM01_TEST=1)\n'
  printf 'Every command runs under timeout(1) when present. Output passes only through positive-extraction filters before it is written under the output directory.\n'
  printf 'Host precondition: %s must say ID=arch (grep). Otherwise every step is NOT_VERIFIED.\n' "$OS_RELEASE"
  printf 'Steps 2 and 3 need --execute-installation-checkout-code and --manifest-sha256. '
  explain_tools
fi

# ------------------------------------------------------------------------------------------------------------------- step 1
heading 'step 1 - where the service runs (A1): working directory, executable path (no arguments), environment file path, states'
if need 1 systemctl; then
  FILTER=f_unit
  x step1-unit.txt systemctl --user show engineering-cockpit.service -p WorkingDirectory -p ExecStart -p EnvironmentFiles -p ActiveState -p LoadState
  _r=$?
  if [ "$PRINT" = no ] && [ "$_r" -eq 0 ] && grep -q '^WorkingDirectory=' "$OUT/step1-unit.txt"; then
    status 1 OBSERVED "unit properties read (a not-found or inactive unit is still a reading)"
  elif [ "$PRINT" = no ]; then status 1 NOT_VERIFIED systemctl_show_failed; fi
fi

# ------------------------------------------------------------------------------------------ steps 2 and 3 (opt-in with a hash)
MANIFEST_OK=unset
MANIFEST_WHY=
verify_manifest() { # sets MANIFEST_OK=yes|no; uses only system tools; executes nothing from the checkout
  [ "$MANIFEST_OK" = unset ] || return 0
  MANIFEST_OK=no
  if [ ! -f "$REPO/docs/artifact.sha256" ] || [ -L "$REPO/docs/artifact.sha256" ]; then MANIFEST_WHY=manifest_file_missing_or_link; return 0; fi
  FILTER=f_hash
  x manifest-hash.txt sha256sum -- "$REPO/docs/artifact.sha256"
  _got=
  read -r _got < "$OUT/manifest-hash.txt" || _got=
  if [ "$_got" != "$MANIFEST_SHA" ]; then MANIFEST_WHY=manifest_hash_differs_from_the_given_value; return 0; fi
  XCWD=$REPO; FILTER=f_none
  x manifest-check.txt sha256sum --check --strict --quiet docs/artifact.sha256
  _r=$?
  XCWD=
  if [ "$_r" -ne 0 ]; then MANIFEST_WHY=manifest_check_failed_the_tree_differs; return 0; fi
  MANIFEST_OK=yes
}
BUN=
find_bun() { # prefers a bun outside the repo; only then the checkout's own (not covered by the manifest)
  if [ "$PRINT" = yes ]; then BUN='<bun>'; return 0; fi
  if have bun && outside_repo bun; then BUN=$(command -v bun); BUN_SOURCE=path; return 0; fi
  if [ -x "$REPO/tools/runtime/node_modules/.bin/bun" ] && [ ! -L "$REPO/tools/runtime/node_modules/.bin/bun" ]; then BUN="$REPO/tools/runtime/node_modules/.bin/bun"; BUN_SOURCE=repo_local; return 0; fi
  return 1
}
exec_gate() { # exec_gate <step>
  if ! need "$1" systemctl sha256sum; then return 1; fi
  if [ "$PRINT" = no ]; then
    if [ "$EXEC_CHECKOUT" != yes ]; then status "$1" NOT_VERIFIED needs_execute_installation_checkout_code_option; return 1; fi
    if [ -z "$REPO" ]; then status "$1" NOT_VERIFIED repo_not_given; return 1; fi
    if [ -z "$MANIFEST_SHA" ]; then status "$1" NOT_VERIFIED needs_manifest_sha256; return 1; fi
    verify_manifest
    if [ "$MANIFEST_OK" != yes ]; then status "$1" NOT_VERIFIED "$MANIFEST_WHY"; return 1; fi
    if ! find_bun; then status "$1" NOT_VERIFIED bun_unavailable; return 1; fi
  else
    FILTER=f_hash; x manifest-hash.txt sha256sum -- '<repo>/docs/artifact.sha256'
    XCWD='<repo>'; x manifest-check.txt sha256sum --check --strict --quiet docs/artifact.sha256; XCWD=
    find_bun
  fi
  return 0
}
heading 'step 2 - service doctor (A1, health). Executes code of the checkout (see above). Bun is called directly, never through scripts/cockpit (it makes a directory inside the repo)'
if exec_gate 2; then
  XCWD=$REPO; FILTER=f_doctor; REPO_EXERCISED=yes
  x step2-doctor.txt "$BUN" --no-env-file scripts/service.ts doctor; _r=$?
  XCWD=
  case $_r in 0) status 2 OBSERVED "doctor exit 0 (only status and check id are kept)" ;; 1) status 2 FAIL "doctor reported FAIL (see step2-doctor.txt)" ;; *) status 2 NOT_VERIFIED "doctor_exit_$_r" ;; esac
fi
heading 'step 3 - f1-accept real-readonly, no provider session (A2) - same opt-in. Its own report.json is written by the tool under the output directory'
if exec_gate 3; then
  XCWD=$REPO; FILTER=f_f1; REPO_EXERCISED=yes
  x step3-f1-real-readonly.txt "$BUN" --no-env-file scripts/f1-acceptance.ts real-readonly "${OUT:-OUTPUT_DIR}/f1-real-readonly"; _r=$?
  XCWD=
  case $_r in 0) status 3 OBSERVED "overall PASS reported by the tool" ;; 1) status 3 FAIL "tool reported FAIL (see step3 file)" ;; 2) status 3 NOT_VERIFIED "tool_overall_not_verified (service inactive or unprobed)" ;; *) status 3 NOT_VERIFIED "tool_exit_$_r" ;; esac
fi

# ------------------------------------------------------------------------------------------------------------------- step 4
heading 'step 4 - msb version, help (command names), VM name/status/state pairs (A6)'
MSB_LIST_OK=no
if need 4 msb; then
  FILTER=f_version; x step4-msb.txt msb --version; _a=$?
  FILTER=f_help; x step4-msb.txt msb --help; _b=$?
  FILTER=f_pairs; x step4-vms.txt msb list --format json; _c=$?
  FILTER=f_fields; x step4-vms.txt msb list --format json
  if [ "$PRINT" = yes ]; then :
  elif [ "$_a" -ne 0 ] || [ "$_b" -ne 0 ]; then status 4 NOT_VERIFIED "msb_version_or_help_failed"
  elif [ "$_c" -ne 0 ]; then status 4 NOT_VERIFIED "msb_list_failed"
  elif ! grep -q -E '^(name|status|state)=' "$OUT/step4-vms.txt"; then status 4 NOT_VERIFIED "msb_list_has_no_recognised_name_status_or_state_pair"
  else MSB_LIST_OK=yes; status 4 OBSERVED "version, help command names and VM name/status/state pairs recorded; every other field is dropped and only counted"; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 5
LAUNCHERS="$HOME_DIR/sandboxes/agent/*sandbox*.sh $HOME_DIR/bin/*sandbox*.sh $HOME_DIR/.local/bin/*sandbox*.sh"
heading 'step 5 - launchers read as text: only variable names, flag names, msb subcommands, fixed vocabulary hits (A3). Launchers that are links are skipped. Never executed'
if need 5 grep stat; then
  _found=0
  if [ "$PRINT" = yes ]; then _list='LAUNCHER'; printf '  (LAUNCHER = each regular file matching ~/sandboxes/agent/*sandbox*.sh, ~/bin/*sandbox*.sh, ~/.local/bin/*sandbox*.sh; symbolic links are skipped)\n'; else _list=$LAUNCHERS; fi
  for _l in $_list; do
    if [ "$PRINT" = no ]; then
      [ -e "$_l" ] || [ -L "$_l" ] || continue
      _lbl=$(safe_label "$_l")
      if [ -L "$_l" ]; then note step5-launchers.txt "skipped_symlink=$_lbl"; continue; fi
      [ -f "$_l" ] || continue
      note step5-launchers.txt "== launcher=$_lbl"
    fi
    _found=1
    FILTER=f_stat; x step5-launchers.txt stat -c '%F %a %U:%G %s bytes %y %n' -- "$_l"
    FILTER=f_l_env; x step5-launchers.txt grep -E . "$_l"
    FILTER=f_l_flags; x step5-launchers.txt grep -E . "$_l"
    FILTER=f_l_msb; x step5-launchers.txt grep -E . "$_l"
    FILTER=f_l_vocab; x step5-launchers.txt grep -E . "$_l"
    FILTER=f_total; x step5-launchers.txt grep -c '' "$_l"
    FILTER=f_count; x step5-launchers.txt grep -c -v -E "$LAUNCH_CLASSIFIED" "$_l"
  done
  if [ "$PRINT" = yes ]; then :
  elif [ "$_found" -eq 0 ]; then status 5 NOT_VERIFIED "no_regular_launcher_found_under_sandboxes_agent_bin_or_local_bin"
  else status 5 OBSERVED "launcher variable names, flag names and msb subcommands recorded; no values, no lines"; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 6
heading 'step 6 - credential files: stat only, never opened (A4, host part)'
if need 6 stat find sort; then
  for _cred in "$HOME_DIR/.codex/auth.json" "$HOME_DIR/.claude/.credentials.json" "$HOME_DIR/.claude/oauth-token"; do
    if [ "$PRINT" = no ]; then [ -e "$_cred" ] || [ -L "$_cred" ] || { note step6-credentials-absent.txt "absent=$(safe_label "$_cred")"; continue; }; fi
    FILTER=f_stat; x step6-credentials-stat.txt stat -c '%F %a %U:%G %s bytes %y %n' -- "$_cred"
  done
  FILTER=f_pathonly
  x step6-credential-paths.txt find "$HOME_DIR/sandboxes/agent" -maxdepth 4 '(' -name auth.json -o -name .credentials.json -o -name oauth-token ')' -print
  _fr=$?
  if [ "$PRINT" = no ]; then
    sort -u "$OUT/step6-credential-paths.txt" 2>/dev/null | while IFS= read -r _cp; do
      case $_cp in /*) ;; *) continue ;; esac
      FILTER=f_stat; x step6-credentials-stat.txt stat -c '%F %a %U:%G %s bytes %y %n' -- "$_cp"
    done
    if [ "$_fr" -ne 0 ]; then status 6 NOT_VERIFIED "credential_search_failed_exit_$_fr"
    elif grep -q '^type=' "$OUT/step6-credentials-stat.txt" 2>/dev/null; then status 6 OBSERVED "credential files: type, mode, owner, size and date only"
    else status 6 NOT_VERIFIED "no_credential_file_path_found"; fi
  else printf '  stat -c ... -- <each credential file found above>\n'; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 7
heading 'step 7 - capacity of the host (A5)'
if need 7 nproc grep cat systemd-cgls; then
  FILTER=f_nproc; x step7-capacity.txt nproc; _a=$?
  FILTER=f_meminfo; x step7-capacity.txt grep -E 'MemTotal|MemAvailable' "$PROC/meminfo"; _b=$?
  FILTER=f_psi; x step7-capacity.txt cat "$PROC/pressure/cpu" "$PROC/pressure/memory" "$PROC/pressure/io"; _c=$?
  FILTER=f_cgls; x step7-cgls.txt systemd-cgls --user --no-pager; _d=$?
  if [ "$PRINT" = yes ]; then :
  elif [ "$_a" -eq 0 ] && [ "$_b" -eq 0 ] && [ "$_c" -eq 0 ] && [ "$_d" -eq 0 ]; then status 7 OBSERVED "cpu count, memory, pressure and cgroup unit names"
  else status 7 NOT_VERIFIED "capacity_probe_failed_cpu${_a}_mem${_b}_psi${_c}_cgls${_d}"; fi
fi

# ------------------------------------------------------------------------------------------------------------------- step 8
heading 'step 8 - VMM process name and memory for the VMs listed as running (A5)'
if need 8 ps; then
  if [ "$PRINT" = no ] && [ "$MSB_LIST_OK" != yes ]; then status 8 NOT_VERIFIED "step4_vm_list_unavailable"
  elif [ "$PRINT" = no ] && ! grep -q -E '^(status|state)=(running|started)$' "$OUT/step4-vms.txt"; then status 8 NOT_VERIFIED "no_vm_with_status_or_state_running"
  else
    FILTER=f_vmm; x step8-vmm.txt ps -eo pid=,rss=,etimes=,comm=; _a=$?
    if [ "$PRINT" = yes ]; then :
    elif [ "$_a" -ne 0 ]; then status 8 NOT_VERIFIED "ps_failed"
    elif ! grep -q '^pid=' "$OUT/step8-vmm.txt"; then status 8 NOT_VERIFIED "no_vmm_process_matched_the_known_names"
    else status 8 OBSERVED "VMM processes: pid, rss, elapsed, command name (no arguments)"; fi
  fi
fi

# ----------------------------------------------------------------------------------------- extra reads for the install design
heading 'step h1 - data directory in use: only the COCKPIT_DATA_DIR line of cockpit.env, and the NAMES of its other keys (ADR-0011 H1, partial)'
ENV_FILE=$HOME_DIR/.config/engineering-cockpit/cockpit.env
TOKEN_FILE=$HOME_DIR/.config/engineering-cockpit/token
if need h1 grep stat; then
  if [ "$PRINT" = no ] && { [ -L "$ENV_FILE" ] || [ ! -f "$ENV_FILE" ]; }; then status h1 NOT_VERIFIED env_file_absent_or_link
  else
    FILTER=f_datadir; x h1-data-dir.txt grep -E . "$ENV_FILE"
    FILTER=f_envkeys; x h1-env-key-names.txt grep -E . "$ENV_FILE"; _a=$?
    if [ "$PRINT" = yes ] || [ -e "$TOKEN_FILE" ] || [ -L "$TOKEN_FILE" ]; then FILTER=f_stat; x h1-token-stat.txt stat -c '%F %a %U:%G %s bytes %y %n' -- "$TOKEN_FILE"; else note h1-token-stat.txt "absent=token"; fi
    if [ "$PRINT" = yes ]; then :
    elif [ "$_a" -gt 1 ]; then status h1 NOT_VERIFIED "env_file_unreadable"
    elif grep -q '^COCKPIT_DATA_DIR=' "$OUT/h1-data-dir.txt"; then status h1 OBSERVED "COCKPIT_DATA_DIR line recorded; other keys: names only; token file: stat only"
    else status h1 OBSERVED "COCKPIT_DATA_DIR not set in cockpit.env (key names recorded)"; fi
  fi
fi

heading 'step h3 - where bun and msb come from: path, owner and mode of the file and of its resolved target; only --version is executed, and never from inside the repo (ADR-0011 H3)'
if need h3 stat realpath; then
  _any=0
  for _n in bun msb; do
    _p=$(command -v "$_n" 2>/dev/null || true)
    if [ "$PRINT" = yes ]; then _p="PATH_OF_$_n"; fi
    if [ -z "$_p" ]; then note h3-resolve.txt "$_n: not found on PATH"; continue; fi
    _any=1
    note h3-resolve.txt "== $_n"
    FILTER=f_statom; x h3-resolve.txt stat -c '%U %a %n' -- "$_p"
    FILTER=f_path; x h3-resolve.txt realpath -- "$_p"
    if [ "$PRINT" = no ]; then _t=$(realpath -- "$_p" 2>/dev/null || true); else _t="RESOLVED_TARGET_OF_$_n"; fi
    if [ -n "$_t" ]; then FILTER=f_statom; x h3-resolve.txt stat -c '%U %a %n' -- "$_t"; fi
    if outside_repo "$_n"; then FILTER=f_version; x h3-resolve.txt "$_p" --version; else note h3-resolve.txt "version_not_asked=resolves_inside_repo"; fi
  done
  if [ "$PRINT" = yes ]; then :
  elif [ "$_any" -eq 1 ]; then status h3 OBSERVED "bun/msb path, owner, mode and resolved target recorded (absent ones noted)"
  else status h3 NOT_VERIFIED "neither_bun_nor_msb_on_path"; fi
fi

heading 'step h4 - is HOME inside a Git work tree (yes or no only) (ADR-0011 H4)'
if need h4 git; then
  FILTER=f_git; XMERGE=yes
  x h4-home-git.txt git -C "$HOME_DIR" rev-parse --is-inside-work-tree
  XMERGE=no
  if [ "$PRINT" = yes ]; then :
  elif grep -q '^home_inside_work_tree=' "$OUT/h4-home-git.txt"; then status h4 OBSERVED "$(head -n 1 "$OUT/h4-home-git.txt")"
  else status h4 NOT_VERIFIED "git_gave_no_yes_or_no_answer"; fi
fi

heading 'step h5 - host source paths of the volumes the launchers mount (text only, nothing executed) (ADR-0011 H5)'
if need h5 grep; then
  _found=0
  if [ "$PRINT" = yes ]; then _list='LAUNCHER'; else _list=$LAUNCHERS; fi
  for _l in $_list; do
    if [ "$PRINT" = no ]; then
      if [ ! -f "$_l" ] || [ -L "$_l" ]; then continue; fi
      note h5-volume-sources.txt "== launcher=$(safe_label "$_l")"
    fi
    _found=1
    FILTER=f_l_vol; x h5-volume-sources.txt grep -E . "$_l"
    FILTER=f_l_mount; x h5-volume-sources.txt grep -E . "$_l"
  done
  if [ "$PRINT" = yes ]; then printf '  grep -c -E [.]local|[.]config <output>/h5-volume-sources.txt\n'
  elif [ "$_found" -eq 0 ]; then status h5 NOT_VERIFIED "no_regular_launcher_found"
  else
    _m=$(grep -c -E '[.]local|[.]config' "$OUT/h5-volume-sources.txt")
    if [ "${_m:-0}" -gt 0 ]; then _m=yes; else _m=no; fi
    status h5 OBSERVED "volume sources recorded; a source mentioning .local or .config: $_m"
  fi
fi

# --------------------------------------------------------------------------------------- nothing was written inside the repo
if [ "$PRINT" = yes ]; then
  heading 'check - nothing inside --repo changed while the collector worked (only when steps 2 or 3 executed)'
  FILTER=f_pathonly; x repo-touched.txt find '<repo>' -newer '<output>/.mark' -print
  heading 'manifest - sha256 of every output file, computed inside the output directory'
  printf '  sha256sum <each file of the output directory>\n'
  exit 0
fi
if [ "$REPO_EXERCISED" = yes ]; then
  FILTER=f_pathonly
  x repo-touched.txt find "$REPO" -newer "$OUT/.mark" -print
  _fr=$?
  if [ "$_fr" -ne 0 ]; then status repo NOT_VERIFIED "repo_check_failed_exit_$_fr"
  elif [ -s "$OUT/repo-touched.txt" ]; then status repo FAIL "files inside the repo are newer than the begin mark (see repo-touched.txt)"
  else status repo OBSERVED "no file inside the repo is newer than the begin mark"; fi
fi

# ----------------------------------------------------------------------------------------------------------- report, manifest
{
  printf '# HUM-01 report (names and states only)\n'
  [ "$TEST_MODE" = yes ] && printf 'MODO DE TESTE (HUM01_TEST=1): not a reading of a real host\n'
  printf 'date_utc: %s\nuser_uid: %s\nkernel: %s\nbun_source: %s\n\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(id -u)" "$(uname -sr)" "${BUN_SOURCE:-not used}"
  printf 'step\tstatus\treason\n'
  while IFS= read -r _line; do printf '%s\n' "$_line"; done < "$OUT/status.tsv"
} > "$OUT/REPORT.md"
(
  cd "$OUT" || exit 1
  find . -type f ! -name MANIFEST.sha256 -print | sort | while IFS= read -r _f; do sha256sum -- "$_f"; done > MANIFEST.sha256
)
[ "$TEST_MODE" = yes ] && printf 'MODO DE TESTE: summary above is not a reading of a real host\n'
printf 'output: %s (MANIFEST.sha256 written; .work holds only tool temporaries and filtered stages, inspect before delivering)\n' "$OUT"
[ "$ANY_FAIL" -eq 0 ] || exit 1
[ "$ANY_NV" -eq 0 ] || exit 2
exit 0
