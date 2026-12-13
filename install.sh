#!/usr/bin/env bash
# Lockplate installer: clones the latest release and runs the interactive production deploy.
#
#   curl -fsSL https://raw.githubusercontent.com/radityaharya/lockplate/main/install.sh | bash
#
# Arguments after `bash -s --` go to ./deploy.sh, e.g. a prompt-free run with defaults:
#   curl -fsSL .../install.sh | bash -s -- --yes
#
# Environment:
#   LOCKPLATE_DIR   where to clone (default: ./lockplate)
#   LOCKPLATE_REF   tag or branch to check out (default: the latest stable release tag)
#   LOCKPLATE_REPO  git URL to clone (default: https://github.com/radityaharya/lockplate.git)
#
# Pin the installer itself the same way as the code: replace `main` in the URL with a release tag.
set -Eeuo pipefail

main() {
  local repo=${LOCKPLATE_REPO:-https://github.com/radityaharya/lockplate.git}
  local dir=${LOCKPLATE_DIR:-lockplate}
  local ref=${LOCKPLATE_REF:-}

  if [[ -t 1 ]]; then
    local B=$'\e[1m' D=$'\e[2m' R=$'\e[31m' G=$'\e[32m' N=$'\e[0m'
  else
    local B='' D='' R='' G='' N=''
  fi
  info() { printf '%s\n' "${D}›${N} $*"; }
  ok() { printf '%s\n' "${G}✓${N} $*"; }
  die() { printf '%s\n' "${R}✗${N} $*" >&2; exit 1; }

  ((BASH_VERSINFO[0] >= 4)) || die "Lockplate's deploy script needs bash 4 or newer."
  command -v git >/dev/null || die "git is required."
  command -v docker >/dev/null || die "Docker is required: https://docs.docker.com/engine/install/"

  # When piped from curl, stdin is this script, so prompts must read the terminal instead.
  # A prompt-free run (--yes) needs no terminal.
  local interactive=1 arg
  for arg in "$@"; do
    case $arg in -y | --yes) interactive=0 ;; esac
  done
  if ((interactive)) && ! { : </dev/tty; } 2>/dev/null; then
    die "No terminal available for the setup questions. Run it from a terminal, or add '--yes' to accept the defaults: curl -fsSL <url> | bash -s -- --yes"
  fi

  if [[ -z $ref ]]; then
    info "Finding the latest release…"
    ref=$(git ls-remote --tags --refs "$repo" 'v*' |
      sed 's#.*refs/tags/##' |
      grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' |
      sort -V | tail -n 1 || true)
    [[ -n $ref ]] || die "Could not find a release tag in $repo. Set LOCKPLATE_REF=main to use the development branch."
  fi

  if [[ -e $dir ]]; then
    [[ -d $dir/.git ]] || die "$dir exists and is not a Lockplate checkout. Set LOCKPLATE_DIR to another path."
    [[ -z $(git -C "$dir" status --porcelain) ]] || die "$dir has local changes; commit or stash them, or set LOCKPLATE_DIR to another path."
    info "Updating $dir to $ref…"
    git -C "$dir" fetch --quiet --depth 1 origin "$ref" || die "Could not fetch $ref from $repo."
    git -C "$dir" checkout --quiet --detach FETCH_HEAD
  else
    info "Cloning $ref into $dir…"
    git clone --quiet --depth 1 --branch "$ref" "$repo" "$dir" || die "Could not clone $ref from $repo."
  fi
  ok "Lockplate $ref is in $dir"

  cd "$dir"
  [[ -f deploy.sh ]] || die "$ref has no deploy.sh (it predates the production deploy). Use a newer release, or set LOCKPLATE_REF=main."
  chmod +x deploy.sh

  printf '\n%s\n' "${B}Starting setup${N}"
  if ((interactive)); then
    exec ./deploy.sh "$@" </dev/tty
  fi
  exec ./deploy.sh "$@"
}

# Everything runs from a function so a truncated download executes nothing.
main "$@"
