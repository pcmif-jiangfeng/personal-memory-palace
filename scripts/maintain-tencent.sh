#!/usr/bin/env bash
# Ubuntu single-container installation. Other writers must use the same update.lock.
set -euo pipefail
umask 077
app=personal-memory-palace
root=/opt/$app
data=$root/data
daily=$root/backups/daily
config=$root/config/app.env
exec 9>"$root/update.lock"
flock -n 9 || { echo 'Maintenance lock busy.' >&2; exit 1; }
container=$(docker inspect -f '{{.Id}}' "$app")
[[ $(docker inspect -f '{{.State.Running}}' "$container") == true ]] || { echo 'Site is not running.' >&2; exit 1; }
health() {
  docker exec "$container" node -e '
    fetch("http://127.0.0.1:3000/account/login",{redirect:"manual",signal:AbortSignal.timeout(5000)})
      .then(async r=>{if(r.status!==200 || !(await r.text()).includes("邮箱账号登录")) process.exitCode=1})
      .catch(()=>process.exitCode=1)'
}
health || { echo 'Login endpoint unavailable.' >&2; exit 1; }
for dir in "$data" "$root/backups"; do
  used=$(df -P "$dir" | awk 'NR==2 {print $5+0}')
  [[ $used =~ ^[0-9]+$ && $used -lt 85 ]] || { echo "Disk warning $dir: $used%" >&2; exit 1; }
done
if [[ ${1:-} == check ]]; then
  if [[ -d $daily && ! -L $daily ]] && docker run --rm --network none --entrypoint node \
    -v "$daily:/daily:ro" "$(docker inspect -f '{{.Image}}' "$container")" /app/maintenance/maintenance.ts check; then
    echo 'Site, disk and last backup OK.'
    exit 0
  fi
  echo 'No verified daily backup within 36 hours.' >&2
  exit 1
fi
[[ ${1:-} == backup && ${2:-} == --maintenance ]] || exit 2
[[ -s $data/palace.sqlite && -s $config && ! -L $data && ! -L $daily ]]
[[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Source}}{{end}}{{end}}' "$container") == "$data" ]]
docker exec "$container" node -e 'if(process.env.MEMORY_PALACE_DATASET!=="owner" || (process.env.MEMORY_PALACE_DATA_DIR||"/app/data")!=="/app/data")process.exit(1)'
image=$(docker inspect -f '{{.Image}}' "$container")
job() { docker run --rm --network none --entrypoint node "$@"; }
tool=/app/maintenance/maintenance.ts
job "$image" --input-type=module -e 'import "./maintenance/maintenance.ts"'
mkdir -p "$daily"
need=$(du -sk "$data" | awk '{print $1}')
free=$(df -Pk "$daily" | awk 'NR==2 {print $4}')
(( free > 2 * need + 524288 )) || { echo 'Insufficient space for snapshot and restore.' >&2; exit 1; }
batch=$(mktemp -d "$daily/daily-XXXXXXXX")
echo "Backup directory $batch"
restart() {
  docker start "$container" >/dev/null || return 1
  for attempt in {1..30}; do
    if health; then return 0; fi
    sleep 1
  done
  echo 'Check site after restart.' >&2
  return 1
}
trap 'restart' EXIT
trap 'exit 1' HUP INT TERM
docker stop "$container"
[[ $(docker inspect -f '{{.State.Running}}' "$container") == false ]]
job -e MEMORY_PALACE_APP_VERSION="$image" -v "$data:/source:ro" -v "$config:/config/app.env:ro" \
  -v "$batch:/batch" "$image" "$tool" snapshot --quiesced
restart
trap - EXIT HUP INT TERM
job -v "$batch:/batch" "$image" "$tool" verify
if [[ -d $data/images/cache && ! -L $data/images/cache && ! -L $data/images ]]; then
  job -v "$data/images/cache:/cache" "$image" "$tool" cache
fi
flags=()
if [[ ${PALACE_PRUNE_BACKUPS:-no} == yes ]]; then flags+=(--apply); fi
job -v "$daily:/daily" "$image" "$tool" retention "${PALACE_KEEP_DAYS:-30}" "${flags[@]}"
