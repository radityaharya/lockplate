#!/usr/bin/env bash
# Lockplate production deploy: PostgreSQL-backed OpenBao + Lockplate on one Docker host.
#
#   ./deploy.sh            interactive setup (or re-apply), initialise and unseal OpenBao
#   ./deploy.sh unseal     unseal OpenBao (required after every restart/reboot)
#   ./deploy.sh status     show container and OpenBao status
#   ./deploy.sh backup     dump the PostgreSQL database to <data>/backups
#   ./deploy.sh down       stop the stack (data is kept)
#
# Options for setup:  --yes   accept defaults / environment overrides, no prompts
# Any setting can be preset via environment, e.g.:
#   PUBLIC_PORT=9000 BIND_ADDRESS=0.0.0.0 ./deploy.sh --yes
#   DATA_DIR=/srv/lockplate ./deploy.sh        (default: ./data, gitignored)
#
# All state lives under the data directory: PostgreSQL files, OpenBao config, backups and
# deploy.env (which holds the generated database password). Back it up; never commit it.
set -Eeuo pipefail
((BASH_VERSINFO[0] >= 4)) || { echo "deploy.sh needs bash 4 or newer." >&2; exit 1; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
COMPOSE_FILE="$ROOT/docker/compose.prod.yml"
DATA_DIR="${DATA_DIR:-$ROOT/data}"
case "$DATA_DIR" in /*) ;; *) DATA_DIR="$PWD/$DATA_DIR" ;; esac
ENV_FILE="$DATA_DIR/deploy.env"
YES=0

if [[ -t 1 ]]; then
  B=$'\e[1m' D=$'\e[2m' R=$'\e[31m' G=$'\e[32m' Y=$'\e[33m' N=$'\e[0m'
else
  B='' D='' R='' G='' Y='' N=''
fi
info() { printf '%s\n' "${D}›${N} $*"; }
ok() { printf '%s\n' "${G}✓${N} $*"; }
warn() { printf '%s\n' "${Y}!${N} $*" >&2; }
die() { printf '%s\n' "${R}✗${N} $*" >&2; exit 1; }
title() { printf '\n%s\n' "${B}$*${N}"; }

# ---------------------------------------------------------------- prompts

# ask VAR "Question" "default": skipped when VAR is already set (environment or deploy.env).
ask() {
  local var=$1 prompt=$2 def=${3-} answer
  if [[ -n "${!var:-}" ]]; then return; fi
  if ((YES)); then printf -v "$var" '%s' "$def"; return; fi
  read -r -p "  ${prompt} [${def}]: " answer || true
  printf -v "$var" '%s' "${answer:-$def}"
}

# confirm "Question" y|n: returns 0 for yes. Always the default under --yes.
confirm() {
  local question=$1 def=${2:-n} answer hint='y/N'
  [[ $def == y ]] && hint='Y/n'
  if ((YES)); then [[ $def == y ]]; return; fi
  read -r -p "  ${question} [${hint}]: " answer || true
  answer=${answer:-$def}
  [[ $answer =~ ^[Yy] ]]
}

# ask_secret VAR "Prompt" min_length: hidden input, asked twice.
ask_secret() {
  local var=$1 prompt=$2 min=$3 first second
  while true; do
    read -r -s -p "  ${prompt} (min ${min} chars): " first; echo
    read -r -s -p "  Repeat: " second; echo
    if [[ $first != "$second" ]]; then warn "Passwords do not match."; continue; fi
    if ((${#first} < min)); then warn "Too short."; continue; fi
    printf -v "$var" '%s' "$first"
    return
  done
}

random_hex() { od -An -tx1 -N"$1" /dev/urandom | tr -d ' \n'; }

# ---------------------------------------------------------------- docker helpers

dc() { docker compose --project-directory "$ROOT/docker" --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }

# bao_exec runs the bao CLI inside the OpenBao container with stdin closed, so a docker exec can
# never swallow keystrokes meant for a prompt. The *_stdin variants forward stdin (used to pass
# secrets without putting them on a command line).
bao_exec() { dc exec -T openbao bao "$@" </dev/null; }
bao_exec_stdin() { dc exec -T openbao bao "$@"; }
# The root token is passed through the environment, never on a command line.
bao_root() { BAO_TOKEN="$ROOT_TOKEN" dc exec -T -e BAO_TOKEN openbao bao "$@" </dev/null; }
bao_root_stdin() { BAO_TOKEN="$ROOT_TOKEN" dc exec -T -e BAO_TOKEN openbao bao "$@"; }

bao_field() { # bao_field Sealed|Initialized|Threshold|"Unseal Progress"
  bao_exec status 2>/dev/null | awk -v f="$1" 'index($0, f) == 1 { print $NF; exit }' || true
}

preflight() {
  command -v docker >/dev/null || die "Docker is required: https://docs.docker.com/engine/install/"
  docker info >/dev/null 2>&1 || die "Cannot talk to the Docker daemon (is it running, and are you in the docker group?)"
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required (the 'docker compose' plugin)."
  [[ -f $COMPOSE_FILE ]] || die "Missing $COMPOSE_FILE: run this script from a Lockplate checkout."
}

require_deployment() {
  [[ -f $ENV_FILE ]] || die "No deployment found at $DATA_DIR. Run ./deploy.sh first."
}

# ---------------------------------------------------------------- setup

load_existing() {
  if [[ -f $ENV_FILE ]]; then
    info "Found an existing deployment in $DATA_DIR."
    if confirm "Reuse its settings (recommended)?" y; then
      set -a
      # shellcheck disable=SC1090
      source "$ENV_FILE"
      set +a
      return
    fi
    # Re-prompting keeps the database password: PostgreSQL was initialised with it.
    local keep
    keep=$(sed -n 's/^POSTGRES_PASSWORD=//p' "$ENV_FILE")
    POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-$keep}
  fi
}

# A checkout that sits exactly on a release tag, with no local changes, can pull that release's
# image. Anything else contains work no published image has, so build it.
release_tag() {
  [[ -z $(git -C "$ROOT" status --porcelain 2>/dev/null) ]] || return 0
  git -C "$ROOT" describe --tags --exact-match 2>/dev/null || true
}

default_lockplate_source() {
  if [[ -n $(release_tag) ]]; then echo pull; else echo build; fi
}

default_lockplate_tag() {
  local tag
  tag=$(release_tag)
  echo "${tag#v}"
}

collect_settings() {
  title "Network"
  ask PUBLIC_PORT "Port to publish Lockplate on" 8080
  if ! [[ $PUBLIC_PORT =~ ^[0-9]+$ ]] || ((PUBLIC_PORT < 1 || PUBLIC_PORT > 65535)); then die "Invalid port: $PUBLIC_PORT"; fi
  ask BIND_ADDRESS "Address to bind (127.0.0.1 = this host / local reverse proxy only, 0.0.0.0 = all interfaces)" 127.0.0.1
  if [[ -z ${TRUSTED_PROXY_CIDR:-} ]]; then
    if confirm "Is Lockplate behind a reverse proxy or load balancer?" n; then
      ask TRUSTED_PROXY_CIDR "CIDR of that proxy (its X-Forwarded-For is trusted for client IPs)" 172.16.0.0/12
    else
      TRUSTED_PROXY_CIDR=127.0.0.1
    fi
  fi

  title "Lockplate image"
  ask LOCKPLATE_SOURCE "Get the image by 'pull' (published release) or 'build' (from this checkout)" "$(default_lockplate_source)"
  [[ $LOCKPLATE_SOURCE == pull || $LOCKPLATE_SOURCE == build ]] || die "Choose pull or build."
  if [[ $LOCKPLATE_SOURCE == build ]]; then
    LOCKPLATE_IMAGE=${LOCKPLATE_IMAGE:-lockplate:local}
  else
    local tag
    tag=$(default_lockplate_tag)
    ask LOCKPLATE_IMAGE "Image to pull (pin a version in production)" "ghcr.io/radityaharya/lockplate:${tag:-latest}"
  fi

  title "Features"
  if [[ -z ${LEGACY_UI:-} ]]; then
    if confirm "Enable OpenBao's built-in UI at /legacy-ui/? (same origin as Lockplate; leave off unless needed)" n; then
      LEGACY_UI=true
    else
      LEGACY_UI=false
    fi
  fi
  LOGIN_RATE_LIMIT=${LOGIN_RATE_LIMIT:-30r/m}

  OPENBAO_IMAGE=${OPENBAO_IMAGE:-ghcr.io/openbao/openbao:2.7.3}
  POSTGRES_IMAGE=${POSTGRES_IMAGE:-postgres:17-alpine}
  POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-$(random_hex 24)}
  KEY_SHARES=${KEY_SHARES:-5}
  KEY_THRESHOLD=${KEY_THRESHOLD:-3}
  AUDIT_LOG=${AUDIT_LOG:-true}
}

write_files() {
  umask 077
  mkdir -p "$DATA_DIR/postgres" "$DATA_DIR/backups" "$DATA_DIR/openbao/config"
  # The OpenBao container user (uid 100) must be able to traverse to its config; nothing
  # secret lives there.
  chmod 755 "$DATA_DIR" "$DATA_DIR/openbao" "$DATA_DIR/openbao/config"

  {
    echo "# Generated by deploy.sh. Contains the database password: keep it private (0600)."
    printf '%s=%s\n' \
      DATA_DIR "$DATA_DIR" \
      PUBLIC_PORT "$PUBLIC_PORT" \
      BIND_ADDRESS "$BIND_ADDRESS" \
      TRUSTED_PROXY_CIDR "$TRUSTED_PROXY_CIDR" \
      LOGIN_RATE_LIMIT "$LOGIN_RATE_LIMIT" \
      LEGACY_UI "$LEGACY_UI" \
      LOCKPLATE_SOURCE "$LOCKPLATE_SOURCE" \
      LOCKPLATE_IMAGE "$LOCKPLATE_IMAGE" \
      OPENBAO_IMAGE "$OPENBAO_IMAGE" \
      POSTGRES_IMAGE "$POSTGRES_IMAGE" \
      POSTGRES_PASSWORD "$POSTGRES_PASSWORD" \
      KEY_SHARES "$KEY_SHARES" \
      KEY_THRESHOLD "$KEY_THRESHOLD" \
      AUDIT_LOG "$AUDIT_LOG"
  } >"$ENV_FILE"
  chmod 600 "$ENV_FILE"

  local ui=false
  [[ $LEGACY_UI == true ]] && ui=true
  {
    echo "# Generated by deploy.sh: edit deploy.env and re-run ./deploy.sh instead of this file."
    echo "# The PostgreSQL connection URL comes from BAO_PG_CONNECTION_URL (see compose.prod.yml)."
    echo "ui           = $ui"
    echo 'api_addr     = "http://openbao:8200"'
    echo 'log_level    = "info"'
    echo
    echo 'storage "postgresql" {'
    echo '  ha_enabled = "false"'
    echo '}'
    echo
    echo '# Plain HTTP is confined to the internal Docker network; terminate TLS in front of Lockplate.'
    echo 'listener "tcp" {'
    echo '  address     = "0.0.0.0:8200"'
    echo '  tls_disable = true'
    echo '}'
    if [[ $AUDIT_LOG == true ]]; then
      echo
      echo 'audit "file" "stdout" {'
      echo '  description = "Audit log to container stdout (rotated by Docker)"'
      echo '  options {'
      echo '    file_path = "stdout"'
      echo '  }'
      echo '}'
    fi
  } >"$DATA_DIR/openbao/config/openbao.hcl"
  chmod 644 "$DATA_DIR/openbao/config/openbao.hcl"
  ok "Wrote $ENV_FILE and OpenBao config"
}

fetch_images() {
  title "Images"
  if [[ $LOCKPLATE_SOURCE == build ]]; then
    info "Building Lockplate from this checkout (first build takes a few minutes)…"
    dc build lockplate
  else
    info "Pulling $LOCKPLATE_IMAGE…"
    dc pull lockplate
  fi
  dc pull postgres openbao
}

wait_for_openbao() {
  local i
  for i in $(seq 1 60); do
    if [[ -n $(bao_field Initialized) ]]; then return; fi
    sleep 1
  done
  dc logs --tail 40 openbao >&2 || true
  die "OpenBao did not come up. Logs above."
}

unseal_with() { # reads one key from stdin, never from argv
  bao_exec_stdin write sys/unseal key=- >/dev/null
}

cmd_unseal() {
  preflight; require_deployment
  dc up -d postgres openbao >/dev/null
  wait_for_openbao
  [[ $(bao_field Initialized) == true ]] || die "OpenBao is not initialised yet: run ./deploy.sh."
  local threshold key
  while [[ $(bao_field Sealed) == true ]]; do
    threshold=$(bao_field Threshold)
    info "Sealed. Progress: $(bao_field 'Unseal Progress') (any ${threshold} distinct unseal keys)."
    read -r -s -p "  Unseal key: " key; echo
    [[ -n $key ]] || continue
    printf '%s\n' "$key" | unseal_with || warn "That key was rejected."
  done
  ok "OpenBao is unsealed."
}

initialise_openbao() {
  title "OpenBao"
  wait_for_openbao

  if [[ $(bao_field Initialized) == true ]]; then
    ok "OpenBao is already initialised."
    if [[ $(bao_field Sealed) == true ]]; then
      warn "It is sealed."
      if ((YES)); then warn "Run ./deploy.sh unseal."; else cmd_unseal; fi
    fi
    return
  fi

  info "Initialising with ${KEY_SHARES} unseal keys, any ${KEY_THRESHOLD} of which unseal it…"
  local out init_file="$DATA_DIR/openbao-init.txt" saved=0
  out=$(bao_exec operator init -key-shares="$KEY_SHARES" -key-threshold="$KEY_THRESHOLD")
  local -a keys
  mapfile -t keys < <(awk '/^Unseal Key [0-9]+:/ { print $NF }' <<<"$out")
  ROOT_TOKEN=$(awk '/^Initial Root Token:/ { print $NF }' <<<"$out")
  if ((${#keys[@]} != KEY_SHARES)) || [[ -z $ROOT_TOKEN ]]; then
    # Initialisation already happened and the keys cannot be shown again: never lose them.
    (umask 077; printf '%s\n' "$out" >"$init_file")
    die "Could not parse 'bao operator init' output. The raw output was saved to $init_file."
  fi

  # Hand the keys to the operator before anything else can fail.
  if ((YES)); then
    (umask 077; printf '%s\n' "$out" >"$init_file"); saved=1
  else
    title "Save these now. They are shown once and cannot be recovered."
    printf '%s\n' "$out" | sed -n '1,/^Initial Root Token/p'
    echo
    echo "  Store the keys with different people or places. Anyone holding ${KEY_THRESHOLD} of them can"
    echo "  unseal OpenBao, and losing more than $((KEY_SHARES - KEY_THRESHOLD)) loses the data forever."
    if confirm "Also write them to $init_file (0600) for now?" n; then
      (umask 077; printf '%s\n' "$out" >"$init_file"); saved=1
    fi
    read -r -p "  Press Enter once you have saved them… " _ || true
  fi
  if ((saved)); then
    warn "Keys and root token are in $init_file. Move them somewhere safe, then delete the file."
  fi

  local i
  for ((i = 0; i < KEY_THRESHOLD; i++)); do printf '%s\n' "${keys[i]}" | unseal_with; done
  [[ $(bao_field Sealed) == false ]] || die "OpenBao is still sealed after unsealing."
  ok "Initialised and unsealed."

  post_init
  unset ROOT_TOKEN
}

post_init() {
  title "Bootstrap"
  local admin_user='' admin_password='' made_admin=0

  if confirm "Enable a KV v2 secrets engine at secret/ (what Lockplate manages)?" y; then
    bao_root secrets enable -path=secret -version=2 kv >/dev/null && ok "KV v2 enabled at secret/"
  fi

  if ((YES)); then
    admin_user=${ADMIN_USER:-}; admin_password=${ADMIN_PASSWORD:-}
  elif confirm "Create an admin user so you never need the root token day to day (recommended)?" y; then
    read -r -p "  Admin username [admin]: " admin_user || true
    admin_user=${admin_user:-admin}
    ask_secret admin_password "Admin password" 12
  fi

  if [[ -n $admin_user && -n $admin_password ]]; then
    printf '%s\n' \
      '# Full administrative access without the root policy: revocable, TTL-bound and audited.' \
      'path "*" { capabilities = ["create", "read", "update", "delete", "list", "sudo", "patch"] }' |
      bao_root_stdin policy write lockplate-admin - >/dev/null
    bao_root auth enable userpass >/dev/null
    # No trailing newline: `password=-` takes stdin verbatim, so a newline would become part of it.
    printf '%s' "$admin_password" |
      bao_root_stdin write "auth/userpass/users/$admin_user" password=- token_policies=lockplate-admin token_ttl=8h token_max_ttl=24h >/dev/null
    made_admin=1
    ok "Created admin user '$admin_user' (policy lockplate-admin)."
  fi

  if ((made_admin)) && ! ((YES)) && confirm "Revoke the root token now? (recommended; regenerate with 'bao operator generate-root' if ever needed)" y; then
    bao_root token revoke -self >/dev/null
    ok "Root token revoked."
  elif ((YES)); then
    warn "Root token not revoked (non-interactive). Revoke it once an admin user exists."
  fi
}

print_summary() {
  local host=$BIND_ADDRESS
  [[ $host == 0.0.0.0 ]] && host=$(hostname -f 2>/dev/null || hostname)
  title "Lockplate is running"
  echo "  URL        http://${host}:${PUBLIC_PORT}"
  echo "  Data       $DATA_DIR  (PostgreSQL: $DATA_DIR/postgres)"
  echo
  warn "Terminate TLS in front of this port (Caddy, nginx, Traefik, a load balancer…). Tokens and"
  warn "secrets cross this connection; Lockplate warns in-app when it is served over plain HTTP."
  echo
  echo "  ./deploy.sh unseal   after every restart or reboot (OpenBao always starts sealed)"
  echo "  ./deploy.sh backup   dump the database; keep backups away from the unseal keys"
  echo "  ./deploy.sh status   health at a glance"
}

cmd_setup() {
  preflight
  title "Lockplate production deploy"
  load_existing
  collect_settings
  write_files
  fetch_images

  title "Starting database and OpenBao"
  dc up -d postgres openbao
  initialise_openbao

  title "Starting Lockplate"
  dc up -d lockplate
  local i
  for i in $(seq 1 30); do
    [[ $(dc ps --format '{{.Health}}' lockplate 2>/dev/null) == healthy ]] && break
    sleep 1
  done
  [[ $(dc ps --format '{{.Health}}' lockplate 2>/dev/null) == healthy ]] || warn "Lockplate has not reported healthy yet: check './deploy.sh status'."
  print_summary
}

cmd_status() {
  preflight; require_deployment
  dc ps
  echo
  info "OpenBao: initialized=$(bao_field Initialized) sealed=$(bao_field Sealed)"
}

cmd_backup() {
  preflight; require_deployment
  mkdir -p "$DATA_DIR/backups"
  local file
  file="$DATA_DIR/backups/openbao-$(date -u +%Y%m%dT%H%M%SZ).dump"
  (umask 077; dc exec -T postgres pg_dump -U openbao -d openbao -Fc >"$file")
  [[ -s $file ]] || { rm -f "$file"; die "Backup is empty: is the database running?"; }
  ok "Wrote $file ($(du -h "$file" | cut -f1))"
  info "Restore into an empty database with: docker compose … exec -T postgres pg_restore -U openbao -d openbao --clean --if-exists < $file"
}

cmd_down() {
  preflight; require_deployment
  dc down
  ok "Stopped. Data is untouched in $DATA_DIR."
}

usage() { sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

main() {
  local cmd=setup arg
  for arg in "$@"; do
    case $arg in
      -y | --yes) YES=1 ;;
      setup | unseal | status | backup | down) cmd=$arg ;;
      -h | --help | help) usage; exit 0 ;;
      *) usage >&2; die "Unknown argument: $arg" ;;
    esac
  done
  [[ -n ${DEPLOY_YES:-} ]] && YES=1
  "cmd_$cmd"
}

main "$@"
