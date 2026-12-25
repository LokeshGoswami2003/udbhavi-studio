#!/usr/bin/env bash
# Installed once by the operator as /usr/local/sbin/studio-activate.
set -euo pipefail
bucket=$1
revision=$2
expected=$3
[[ "$bucket" =~ ^[a-z0-9.-]{3,63}$ && "$revision" =~ ^[a-f0-9]{40}$ && "$expected" =~ ^[a-f0-9]{64}$ ]] || exit 2
root=/opt/studio
exec 9>/run/studio-release.lock
flock -n 9
install -d -m 0755 "$root/releases"
install -d -m 0700 -o studio -g studio /var/lib/studio
release=$(mktemp -d "$root/releases/$revision.XXXXXX")
aws s3 cp "s3://$bucket/studio/$revision.tar.gz" "$release/app.tar.gz" --only-show-errors
echo "$expected  $release/app.tar.gz" | sha256sum -c -
chown studio:studio "$release"
cd "$release"
runuser -u studio -- tar --no-same-owner -xzf app.tar.gz
runuser -u studio -- npm ci --omit=dev --ignore-scripts --no-audit --no-fund --cache /var/lib/studio/npm-cache
previous=$(readlink -f "$root/current" || true)
switch_release() {
  ln -sfn "$1" "$root/pending" || return 1
  mv -Tf "$root/pending" "$root/current" || return 1
  systemctl restart studio
}
check_studio() {
  curl --fail --silent --show-error --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:3030/health || return 1
  curl --fail --silent http://127.0.0.1:3030/ > /dev/null
}
if switch_release "$release" && check_studio; then
  echo "Activated $revision"
else
  echo "Release did not pass health checks"
  if [[ -d "$previous" && "$previous" != "$root/current" ]]; then
    switch_release "$previous"
    check_studio
  fi
  exit 1
fi
