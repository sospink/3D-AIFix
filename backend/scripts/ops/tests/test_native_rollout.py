"""Exercise release switching on an isolated filesystem with simulated services."""
import os
from pathlib import Path
import subprocess

import pytest


ROLLOUT = Path(__file__).resolve().parents[3] / 'deploy/native/rollout.sh'
UNITS = ['reform-api.service', 'reform-worker.service', 'reform-console.service', 'reform-harness.service']

# Shell functions inherit the sandbox paths. A failure only applies to the new release.
DRIVER = r'''
set -eu
source "$ROLLOUT"
nginx() { return 0; }
sleep() { :; }
curl() { [[ $(readlink "$BASE/current") != "$NEW" || $FAULT != health ]]; }
mv() {
  if [[ $1 == -Tf ]]; then
    "$PYTHON" -c 'import os,sys;os.replace(sys.argv[1],sys.argv[2])' "$2" "$3"
  else command mv "$@"; fi
}
systemctl() {
  local op=$1 u; shift
  case "$op" in
    is-active) [[ -e "$STATE/active/$2" ]];;
    is-enabled) [[ -e "$STATE/enabled/$2" ]];;
    enable|disable) for u in "$@"; do
      [[ $u != --now ]] || continue
      if [[ $op == enable ]]; then touch "$STATE/enabled/$u"; else rm -f "$STATE/enabled/$u"; fi
      if [[ $1 == --now ]]; then systemctl start "$u" || return 1; fi
    done;;
    start|stop) for u in "$@"; do
      if [[ $op == stop ]]; then rm -f "$STATE/active/$u"; continue; fi
      if [[ $FAULT == start && $u == reform-console.service && $(readlink "$BASE/current") == "$NEW" ]]; then return 1; fi
      touch "$STATE/active/$u"
    done;;
    reload|daemon-reload) :;;
    *) return 2;;
  esac
}
activate_application "$BASE" "$NEW" "$ETC"
'''


@pytest.mark.parametrize('fault,harness_on', [('health',True),('health',False),('start',True),('guard',True),('none',True)])
def test_release_preserves_original_service_state(tmp_path, fault, harness_on):
    base, etc, state = [tmp_path / k for k in ('app','etc','state')]
    old, new = base/'releases/old', base/'releases/new'
    old.mkdir(parents=True)
    new_units = new/'source/backend/deploy/native/systemd'
    new_units.mkdir(parents=True)
    (new/'source/backend/harness/src').mkdir(parents=True)
    for loc in ('systemd/system', 'nginx/sites-available', 'nginx/sites-enabled'):
        (etc/loc).mkdir(parents=True)
    for loc in ('enabled','active'):
        (state/loc).mkdir(parents=True)
    (base/'current').symlink_to(old)
    runtime = base/'runtime/python/bin/python'
    runtime.parent.mkdir(parents=True)
    runtime.write_text('#!/bin/sh\ncase "$1" in *guard.py) test "$FAULT" != guard;; *) echo true;; esac\n')
    runtime.chmod(0o755)
    (base/'runtime/active-release').write_text(str(old)+'\n')
    original = set(UNITS if harness_on else UNITS[:-1])
    for unit in UNITS:
        (new_units/unit).write_text('new')
        (etc/'systemd/system'/unit).write_text('old')
        if unit in original:
            (state/'active'/unit).touch()
            (state/'enabled'/unit).touch()
    (etc/'nginx/sites-available/reform-aifix').write_text('old')
    (new_units.parent/'nginx.conf').write_text('new')
    import sys
    p = subprocess.run(['bash','-c',DRIVER], text=True, capture_output=True,
                       env={**os.environ, 'ROLLOUT':str(ROLLOUT), 'BASE':str(base), 'NEW':str(new),
                            'ETC':str(etc), 'STATE':str(state), 'FAULT':fault, 'PYTHON':sys.executable})
    success = fault == 'none'
    assert (p.returncode == 0) == success, p.stderr
    assert (base/'current').resolve() == (new if success else old), p.stderr
    assert not (base/'runtime/maintenance').exists(), p.stderr
    assert (base/'runtime/active-release').read_text().strip() == str(new if success else old)
    for loc in ('enabled','active'):
        assert {f.name for f in (state/loc).iterdir()} == (set(UNITS) if success else original), p.stderr
    assert (etc/'nginx/sites-available/reform-aifix').read_text() == ('new' if success else 'old')
    for unit in UNITS:
        assert (etc/'systemd/system'/unit).read_text() == ('new' if success else 'old')
