#!/usr/bin/env bash
# Run from the checked-out release, inside a maintenance window with ingress paused.
set -euo pipefail
umask 077
app=personal-memory-palace
root=/opt/$app
cd "$(dirname "$0")/.."
[[ ${1:-} == --maintenance ]] || { echo 'Pause ingress and other writers first. See docs/DEPLOYMENT.md.' >&2; exit 2; }
exec 9>"$root/update.lock"
flock -n 9 || { echo "Another update is running." >&2; exit 1; }
data=$root/data
config=$root/config/app.env
[[ -s $config && -s $data/palace.sqlite && -d $root/backups && ! -L $data ]] || { echo 'Check app.env, database and backup directory.' >&2; exit 1; }
old=$(docker inspect -f '{{.Id}}' "$app")
inspect() { docker inspect -f "$1" "$old"; }
[[ $(inspect '{{.State.Running}} {{.HostConfig.NetworkMode}} {{.HostConfig.RestartPolicy.Name}}') == 'true bridge unless-stopped' ]] || { echo 'Check network, state and restart policy.' >&2; exit 1; }
mounts=$(inspect '{{range .Mounts}}{{println .Type .Source .Destination .RW}}{{end}}' | awk NF | sort)
expected=$(printf 'bind %s/backups /app/backups true\nbind %s/data /app/data true' "$root" "$root" | sort)
[[ $mounts == "$expected" ]] || { echo 'Unexpected mounts. Check data and backups.' >&2; exit 1; }
binding=$(inspect '{{range $port, $list := .HostConfig.PortBindings}}{{range $list}}{{println $port .HostIp .HostPort}}{{end}}{{end}}')
[[ $binding =~ ^3000/tcp[[:space:]](127\.0\.0\.1|0\.0\.0\.0)?[[:space:]]([0-9]+)$ ]] || { echo 'Expected one IPv4 binding for 3000/tcp.' >&2; exit 1; }
ip=${BASH_REMATCH[1]}
port=${BASH_REMATCH[2]}
oldImage=$(inspect '{{.Image}}')
mkdir -p "$root/staging"
work=$(mktemp -d "$root/staging/update-XXXXXXXX")
id=${work##*/}
backup=$root/backups/$id
mkdir "$backup"
echo "Work: $work   Backup: $backup   Old container: $old"
[[ $(stat -c %d "$work") == "$(stat -c %d "$data")" ]] || { echo 'Staging and data must share a filesystem.' >&2; exit 1; }
docker build --iidfile "$work/image" -t "$app:$id" .
image=$(cat "$work/image")
envArgs=(--env-file "$config" -e NODE_ENV=production -e PORT=3000 -e HOSTNAME=0.0.0.0 -e MEMORY_PALACE_DATASET=owner -e MEMORY_PALACE_DATA_DIR=/app/data)
docker run --rm "${envArgs[@]}" --entrypoint node "$image" --input-type=module -e '
  import {getSessionSecret,shouldUseSecureCookies} from "./src/config.ts";
  import "./maintenance/prepare-update.ts";
  getSessionSecret(); shouldUseSecureCookies();
  if (!process.env.RESEND_API_KEY?.trim() || !process.env.MEMORY_PALACE_EMAIL_FROM?.trim()) throw Error("Missing mail configuration");
'
ready() {
  local container=$1
  for attempt in {1..30}; do
    if docker exec "$container" node -e '
      fetch("http://127.0.0.1:3000/account/login",{redirect:"manual",signal:AbortSignal.timeout(3000)})
        .then(async r=>{if(r.status!==200 || !(await r.text()).includes("邮箱账号登录")) process.exitCode=1})
        .catch(()=>process.exitCode=1)
    ' >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}
rollback() {
  local code=$?
  trap - EXIT HUP INT TERM
  set +e
  echo "Update failed. Keeping $work and $backup." >&2
  docker rm -f "$id-probe" >/dev/null 2>&1
  if [[ -d $work/old-data ]]; then
    if [[ -d $data ]]; then
      local current
      current=$(docker ps -aq --filter "name=^/${app}$") || { echo 'Docker unavailable. Keep traffic paused and check container state.' >&2; exit 1; }
      if [[ -n $current ]]; then
        [[ $(docker inspect -f '{{index .Config.Labels "palace.update"}}' "$app") == "$id" ]] || exit 1
        docker stop "$current" && docker rename "$current" "$id-failed" || exit 1
      fi
      mv -T "$data" "$work/failed-data" || exit 1
    fi
    mv -T "$work/old-data" "$data" || exit 1
  fi
  if [[ $(inspect '{{.Name}}') == "/$id-old" ]]; then docker rename "$old" "$app" || exit 1; fi
  if docker start "$old" && ready "$old"; then echo 'Old version restored.'; else echo 'Check old container manually.' >&2; fi
  exit "$code"
}
trap rollback EXIT
trap 'exit 1' HUP INT TERM
docker stop "$old"
[[ $(inspect '{{.State.Running}}') == false ]] || { echo "Old container still running." >&2; exit 1; }
docker run --rm --entrypoint node -e MEMORY_PALACE_APP_VERSION="$oldImage" \
  -v "$data:/source:ro" -v "$config:/config/app.env:ro" -v "$backup:/backup" -v "$work:/work" \
  "$image" /app/maintenance/prepare-update.ts --quiesced
[[ -s $work/candidate/palace.sqlite ]]
docker run -d --name "$id-probe" --network none "${envArgs[@]}" -v "$work/candidate:/app/data" "$image"
ready "$id-probe"
docker stop "$id-probe"
docker rm "$id-probe"
docker rename "$old" "$id-old"
mv -T "$data" "$work/old-data"
mv -T "$work/candidate" "$data"
docker run -d --name "$app" --label "palace.update=$id" --restart unless-stopped "${envArgs[@]}" \
  -v "$data:/app/data" -v "$root/backups:/app/backups" -p "${ip:+$ip:}$port:3000" "$image"
ready "$app"
curl --max-time 8 -fsS "http://127.0.0.1:$port/account/login" -o "$work/login.html"
grep -q '邮箱账号登录' "$work/login.html"
trap - EXIT HUP INT TERM
echo "Updated $image. Verify login and photos before reopening traffic. Old: $id-old, $work/old-data"
