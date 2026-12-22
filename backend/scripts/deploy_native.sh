#!/usr/bin/env bash
# Code-only incremental deployment. Data is never copied or overwritten here.
set -euo pipefail
project_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$project_root"
host=${REFORM_DEPLOY_HOST:-ubuntu@139.199.68.121}
base=/opt/reform-aifix
ssh_options=(-o ConnectTimeout=15)
if [[ -n "${REFORM_SSH_CONTROL_PATH:-}" ]]; then
  ssh_options+=(-S "$REFORM_SSH_CONTROL_PATH")
else
  control_directory="/tmp/reform-aifix-ssh-$UID"
  if [[ -e "$control_directory" ]]; then
    [[ -d "$control_directory" && ! -L "$control_directory" && -O "$control_directory" ]]
  else
    mkdir -m 0700 "$control_directory"
  fi
  chmod 0700 "$control_directory"
  ssh_options+=(-o ControlMaster=auto -o ControlPersist=600 -o "ControlPath=$control_directory/%C")
fi
ssh_command="ssh"
for option in "${ssh_options[@]}"; do
  printf -v escaped '%q' "$option"
  ssh_command+=" $escaped"
done
release_id=$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)-$(openssl rand -hex 3)
release="$base/releases/$release_id"
printf 'Preparing %s\n' "$release"
build="$project_root/.run/native-build"
mkdir -p "$build"

if [[ "${REFORM_SKIP_CHECKS:-0}" != 1 ]]; then
  pnpm check
fi

fingerprint() {
  local folder=$1
  {
    rg --files --hidden "$folder" -g '!**/node_modules/**' -g '!**/dist/**' -g '!**/target/**' \
      -g '!**/.venv/**' -g '!**/__pycache__/**' -g '!**/*.log' -g '!**/*.env.local'
    printf '%s\n' pnpm-lock.yaml package.json pnpm-workspace.yaml
  } | LC_ALL=C sort -u | while IFS= read -r file; do
    shasum -a 256 "$file"
  done | shasum -a 256 | cut -d ' ' -f 1
}
web_hash=$(fingerprint product/web)
api_hash=$(fingerprint backend/api)
if [[ ! -f "$build/web.hash" || "$web_hash" != "$(cat "$build/web.hash")" || ! -f product/web/dist/index.html ]]; then
  pnpm build
  printf '%s\n' "$web_hash" > "$build/web.hash"
fi
if [[ ! -f "$build/api.hash" || "$api_hash" != "$(cat "$build/api.hash")" || ! -f backend/api/target/aifix-api-0.1.0-SNAPSHOT.jar ]]; then
  (cd backend/api && ./mvnw -q -DskipTests package)
  printf '%s\n' "$api_hash" > "$build/api.hash"
fi
previous=$(ssh "${ssh_options[@]}" "$host" "readlink -f '$base/current' || true")
ssh "${ssh_options[@]}" "$host" "mkdir '$release' && mkdir '$release/source' '$release/web'"
source_options=(-a --delete --stats --exclude-from=backend/deploy/native/rsync.exclude)
if [[ "$previous" == "$base"/releases/* ]]; then
  source_options+=(--link-dest="$previous/source")
fi
rsync "${source_options[@]}" -e "$ssh_command" ./ "$host:$release/source/"
# Preserve the approved workspace documentation links without copying prototypes,
# historical packages or anything outside this project's workspace.
ssh "${ssh_options[@]}" "$host" "ln -s source '$release/3D-AIFix'"
if [[ -d "$project_root/../docs" ]]; then
  ssh "${ssh_options[@]}" "$host" "mkdir '$release/docs'"
  rsync -a --exclude-from=backend/deploy/native/rsync.exclude -e "$ssh_command" \
    "$project_root/../docs/" "$host:$release/docs/"
fi
for document in DESIGN.md AGENTS.md; do
  if [[ -f "$project_root/../$document" ]]; then
    rsync -a -e "$ssh_command" "$project_root/../$document" "$host:$release/$document"
  fi
done
web_options=(-a --delete)
if [[ "$previous" == "$base"/releases/* ]]; then
  web_options+=(--link-dest="$previous/web")
fi
rsync "${web_options[@]}" -e "$ssh_command" product/web/dist/ "$host:$release/web/"
if [[ "$previous" == "$base"/releases/* ]]; then
  ssh "${ssh_options[@]}" "$host" "test ! -f '$previous/api.jar' || ln '$previous/api.jar' '$release/api.jar'"
fi
rsync -a --stats -e "$ssh_command" backend/api/target/aifix-api-0.1.0-SNAPSHOT.jar "$host:$release/api.jar"
if [[ "${REFORM_STAGE_ONLY:-0}" == 1 ]]; then
  printf '%s\n' "$release" > "$build/staged-release"
  printf 'Staged source and artifacts: %s\n' "$release"
  exit 0
fi
ssh "${ssh_options[@]}" "$host" \
  "sudo bash '$release/source/backend/deploy/native/activate.sh' '$release'"
printf 'Deployment finished: http://139.199.68.121/ (%s)\n' "$release_id"
