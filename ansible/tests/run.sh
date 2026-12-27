#!/usr/bin/env bash
# Lints the setup scripts, runs them twice in a container standing in for the Pi (the second run must
# change nothing), checks the result, then plays out new releases arriving. Needs Docker. Works in Git
# Bash, WSL and CI.
set -euo pipefail
export MSYS_NO_PATHCONV=1  # stop Git Bash rewriting the container paths below

cd "$(dirname "$0")/.."
image=familyhub-ansible-test
name="familyhub-ansible-test-$$"

echo "Building the test image"
if ! build_log=$(docker build --tag "$image" --file tests/Dockerfile . 2>&1); then
  echo "$build_log" >&2
  echo "The test image couldn't be built. The output above says why." >&2
  exit 1
fi
docker run --detach --name "$name" --privileged --cgroupns=host \
  --volume /sys/fs/cgroup:/sys/fs/cgroup:rw "$image" >/dev/null
trap 'docker rm --force "$name" >/dev/null' EXIT
in_pi() { docker exec "$name" "$@"; }

echo "Waiting for systemd"
in_pi sh -c 'until systemctl is-system-running 2>/dev/null | grep -qE "running|degraded"; do sleep 1; done'

echo "Publishing a pretend release"
in_pi python3 tests/fake_releases.py 2026.01.01.1
docker exec --detach "$name" python3 -m http.server 8080 --bind 127.0.0.1 --directory /srv/releases

echo "Standing in for the Key Vault"
in_pi ln -sf /ansible/tests/fake_az.py /usr/local/bin/az
in_pi chmod +x /ansible/tests/fake_az.py

echo "Linting"
in_pi ansible-lint

echo "First run"
in_pi ansible-playbook -i tests/inventory.yml site.yml

echo "Second run, which must change nothing"
second=$(in_pi ansible-playbook -i tests/inventory.yml site.yml)
echo "$second"
if ! grep -Eq 'changed=0 +unreachable=0 +failed=0' <<<"$second"; then
  echo "The second run changed something, so the scripts aren't safe to run again." >&2
  exit 1
fi

echo "Checking the result"
in_pi ansible-playbook -i tests/inventory.yml tests/verify.yml

echo "Unit testing the updater and the network check"
in_pi node --test roles/hub/files/update.test.mjs roles/netcheck/files/netcheck.test.mjs

echo "Unit testing the screen service"
in_pi node --test roles/kiosk/files/screen.test.mjs

echo "Checking the kiosk"
in_pi bash tests/kiosk.sh

echo "Playing out new releases"
in_pi bash tests/releases.sh
