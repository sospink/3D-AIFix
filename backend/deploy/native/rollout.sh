#!/usr/bin/env bash
# Invoked in a subshell so its failure handler covers every step of the service switch.
activate_application() (
  set -euo pipefail
  base=$1 release=$2 etc=$3 runtime="$1/runtime/python/bin/python"
  previous='' rollback_needed=0
  units=(reform-api.service reform-worker.service reform-console.service reform-harness.service)
  files=(nginx/sites-available/reform-aifix nginx/sites-enabled/reform-aifix)
  was_active=" " was_enabled=" "
  [[ ! -L "$base/current" ]] || previous=$(readlink -f "$base/current")
  for unit in "${units[@]}"; do
    files+=("systemd/system/$unit")
    if systemctl is-active --quiet "$unit"; then was_active+="$unit "; fi
    if systemctl is-enabled --quiet "$unit"; then was_enabled+="$unit "; fi
  done
  snapshot=$(mktemp -d "$base/runtime/rollback.XXXXXXXX")
  for file in "${files[@]}"; do
    if [[ -e "$etc/$file" || -L "$etc/$file" ]]; then
      mkdir -p "$snapshot/$(dirname "$file")"
      cp -a "$etc/$file" "$snapshot/$file"
    fi
  done

  wait_for_api() {
    local i
    for ((i=0; i<60; i++)); do
      if curl -fsS --max-time 2 http://127.0.0.1:18090/actuator/health >/dev/null 2>&1; then return 0; fi
      sleep 1
    done
    return 1
  }
  point_to() {
    ln -s "$1" "$snapshot/next" && mv -Tf "$snapshot/next" "$base/current"
  }
  restore() {
    local failed=0
    [[ -n "$previous" && -d "$previous" ]] || return 1
    for unit in "${units[@]}"; do
      if systemctl is-active --quiet "$unit"; then systemctl stop "$unit" || failed=1; fi
    done
    for file in "${files[@]}"; do
      rm -f "$etc/$file" || failed=1
      if [[ -e "$snapshot/$file" || -L "$snapshot/$file" ]]; then cp -a "$snapshot/$file" "$etc/$file" || failed=1; fi
    done
    rm -f "$snapshot/next"
    point_to "$previous" || return 1
    systemctl daemon-reload || return 1
    for unit in "${units[@]}"; do
      if [[ $was_enabled == *" $unit "* ]]; then systemctl enable "$unit" || failed=1
      elif systemctl is-enabled --quiet "$unit"; then systemctl disable "$unit" || failed=1; fi
    done
    for unit in "${units[@]}"; do
      [[ $was_active == *" $unit "* ]] || continue
      systemctl start "$unit" || failed=1
      if [[ $unit == reform-api.service ]]; then wait_for_api || failed=1; fi
    done
    for unit in "${units[@]}"; do
      if [[ $was_active == *" $unit "* ]]; then systemctl is-active --quiet "$unit" || failed=1; fi
    done
    nginx -t && systemctl reload nginx || failed=1
    return "$failed"
  }
  finish() {
    local status=$?
    if ((status && rollback_needed)); then
      if restore; then
        echo "Restored $(basename "$previous") and its previously active services." >&2
      else
        echo "Service recovery incomplete. Maintenance remains enabled. Configuration snapshot: $snapshot" >&2
        return
      fi
    fi
    rm -f "$base/runtime/maintenance"
    rm -rf "$snapshot"
  }
  [[ ! -e "$base/runtime/maintenance" ]] || { rm -rf "$snapshot"; echo 'Maintenance is already active.' >&2; exit 1; }
  touch "$base/runtime/maintenance"
  trap finish EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  "$runtime" "$release/source/backend/deploy/native/guard.py"
  rollback_needed=1
  install -m 0644 "$release/source/backend/deploy/native/systemd/"reform-*.service "$etc/systemd/system/"
  install -m 0644 "$release/source/backend/deploy/native/nginx.conf" "$etc/nginx/sites-available/reform-aifix"
  if [[ ! -e "$etc/nginx/sites-enabled/reform-aifix" ]]; then
    ln -s "$etc/nginx/sites-available/reform-aifix" "$etc/nginx/sites-enabled/reform-aifix"
  fi
  nginx -t
  systemctl daemon-reload
  systemctl stop "${units[@]}"
  point_to "$release"
  systemctl enable reform-api.service reform-worker.service reform-console.service >/dev/null
  systemctl start reform-api.service
  wait_for_api
  systemctl start reform-worker.service reform-console.service
  local harness_state
  harness_state=$(cd "$release/source/backend/harness/src" && AIFIX_SETTINGS_DIR="$base/shared/settings" "$runtime" -c 'import os,sys; from dotenv import load_dotenv; from aifix_harness.managed_settings import load_model_settings; load_dotenv(sys.argv[1]); load_model_settings(); print(os.getenv("HARNESS_ENABLED", "false").lower())' "$base/shared/.env.local")
  case "$harness_state" in
    true) systemctl enable --now reform-harness.service >/dev/null; systemctl is-active --quiet reform-harness.service ;;
    false) systemctl disable reform-harness.service >/dev/null ;;
    *) echo 'Invalid Harness enablement state.' >&2; exit 1 ;;
  esac
  for unit in reform-api.service reform-worker.service reform-console.service; do systemctl is-active --quiet "$unit"; done
  systemctl reload nginx
  printf '%s\n' "$release" > "$snapshot/active-release"
  mv -f "$snapshot/active-release" "$base/runtime/active-release"
  printf 'Activated %s\n' "$(basename "$release")"
)
