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
exec 9>"$base/runtime/deploy.lock"
flock -n 9 || { echo "Another deployment is running" >&2; exit 1; }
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

install -d -m 0700 -o reform-aifix -g reform-aifix "$base/shared/settings"
source "$requirements/rollout.sh"
activate_application "$base" "$release" /etc
