#!/usr/bin/env bash
set -euo pipefail

base=/opt/reform-aifix
release=${1:?Usage: activate.sh /opt/reform-aifix/releases/RELEASE}
case "$release" in
  "$base"/releases/*) ;;
  *) echo "Release must be inside this project" >&2; exit 1 ;;
esac
[[ "$release" == "$(realpath "$release")" && -f "$release/api.jar" && -f "$release/web/index.html" ]]
[[ -f "$base/shared/.env.local" ]]
previous=$(readlink -f "$base/current" 2>/dev/null || true)
runtime="$base/runtime/python/bin/python"
requirements="$release/source/deploy/native"

# Dependencies are pinned and hash-checked. Repeated updates reuse installed
# packages and the private pip cache; no source package scripts are executed.
if [[ "${REFORM_SKIP_DEPENDENCIES:-0}" != 1 ]]; then
  "$runtime" -m pip install --disable-pip-version-check --require-hashes \
    --cache-dir "$base/runtime/pip-cache" \
    -r "$release/source/services/worker/requirements.lock.txt" \
    -r "$release/source/services/harness/requirements.lock.txt" \
    -r "$requirements/ops-requirements.lock.txt"
fi
site_packages=$("$runtime" -c 'import sysconfig; print(sysconfig.get_paths()["purelib"])')
# Geometry/AI children intentionally drop PYTHONPATH and all service credentials.
# A standard path-only .pth makes this release's own packages importable there.
printf '%s\n' "$base/current/source/services/worker/src" \
  "$base/current/source/services/harness/src" > "$site_packages/reform-current.pth"

install -m 0644 "$requirements"/systemd/reform-*.service /etc/systemd/system/
install -m 0644 "$requirements/nginx.conf" /etc/nginx/sites-available/reform-aifix
if [[ ! -e /etc/nginx/sites-enabled/reform-aifix ]]; then
  ln -s /etc/nginx/sites-available/reform-aifix /etc/nginx/sites-enabled/reform-aifix
fi
nginx -t
install -d -m 0700 -o reform-aifix -g reform-aifix "$base/shared/settings"

systemctl daemon-reload
# Stop new public work before checking leases. An active task aborts deployment;
# it is never cancelled or killed to make an incremental update succeed.
touch "$base/runtime/maintenance"
trap 'rm -f "$base/runtime/maintenance"' EXIT
systemctl reload nginx
"$runtime" "$requirements/guard.py"
systemctl stop reform-worker.service reform-console.service reform-harness.service reform-api.service
ln -s "$release" "$base/current.next"
mv -Tf "$base/current.next" "$base/current"
systemctl enable reform-api.service reform-worker.service reform-console.service >/dev/null
systemctl start reform-api.service
healthy=0
for attempt in $(seq 1 60); do
  if curl -fsS --max-time 2 http://127.0.0.1:18090/actuator/health >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done
if [[ "$healthy" != 1 ]]; then
  systemctl stop reform-api.service
  if [[ -n "$previous" && -d "$previous" ]]; then
    ln -s "$previous" "$base/current.rollback"
    mv -Tf "$base/current.rollback" "$base/current"
    systemctl start reform-api.service reform-worker.service reform-console.service
  fi
  echo "New API failed health check; prior code restored when available. Database rollback is never automatic." >&2
  exit 1
fi
systemctl start reform-worker.service reform-console.service
# Planning stays disabled until the operator supplies and validates a model.
if (cd "$release/source/services/harness/src" && AIFIX_SETTINGS_DIR="$base/shared/settings" "$runtime" -c 'import os,sys; from dotenv import load_dotenv; from aifix_harness.managed_settings import load_model_settings; load_dotenv("/opt/reform-aifix/shared/.env.local"); load_model_settings(); sys.exit(os.getenv("HARNESS_ENABLED", "false").lower() != "true")'); then
  systemctl enable --now reform-harness.service >/dev/null
else
  systemctl disable reform-harness.service >/dev/null 2>&1 || true
fi
systemctl reload nginx
printf '%s\n' "$release" > "$base/runtime/active-release"
printf 'Activated %s\n' "$(basename "$release")"
