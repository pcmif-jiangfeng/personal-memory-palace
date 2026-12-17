#!/usr/bin/env bash
# Bash-only integration test. All Docker and HTTP operations are shell doubles.
set -euo pipefail
script=$(cd "$(dirname "$0")/.." && pwd)/scripts/update-tencent.sh
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
for failure in mounts readonly wrong_path missing build backup probe switch health unavailable success docker_newline; do
  export failure fixture="$sandbox/$failure"
  mkdir -p "$fixture"/{data,backups,config}
  echo old > "$fixture/data/palace.sqlite"
  echo config > "$fixture/config/app.env"
  echo personal-memory-palace > "$fixture/name"
  echo running > "$fixture/status"
  sed 's|^root=/opt/.*|root=$fixture|' "$script" > "$fixture/run.sh"
  flock() { return 0; }
  sleep() { :; }
  curl() {
    [[ $failure != health && $failure != unavailable ]] || return 22
    echo 邮箱账号登录 > "${!#}"
  }
  docker() {
    case $1 in
      ps)
        [[ $failure != unavailable ]] || return 1
        if [[ -e $fixture/tag ]]; then echo candidate; fi ;;
      inspect)
        case "${3:-}" in
          '{{.Id}}') echo original ;;
          '{{.State.Running}}') echo false ;;
          '{{.Name}}') echo "/$(cat "$fixture/name")" ;;
          '{{.Image}}') echo old-image ;;
          *NetworkMode*) echo 'true bridge unless-stopped' ;;
          *Mounts*)
            case $failure in
              readonly) echo "bind $fixture/data /app/data false" ;;
              wrong_path) echo "bind $fixture/other /app/data true" ;;
              *) echo "bind $fixture/data /app/data true" ;;
            esac
            if [[ $failure != missing ]]; then echo "bind $fixture/backups /app/backups true"; fi
            if [[ $failure == mounts ]]; then echo "bind $fixture/extra /extra true"; fi
            # Docker CLI adds its own newline after the template's final println.
            if [[ $failure != success ]]; then echo; fi ;;
          *PortBindings*) echo '3000/tcp  80' ;;
          *Config.Labels*) cat "$fixture/tag" ;;
          '') test -e "$fixture/tag" ;;
          *) return 2 ;;
        esac ;;
      build) [[ $failure != build ]] || return 1; echo new-image > "$3" ;;
      run)
        if [[ ${!#} == --quiesced ]]; then
          [[ $failure != backup ]] || return 1
          local dir
          for dir in "$fixture"/staging/update-*; do
            mkdir "$dir/candidate"
            echo new > "$dir/candidate/palace.sqlite"
          done
        elif [[ $* == *palace.update=* ]]; then
          [[ $failure != switch ]] || return 1
          echo "${6#palace.update=}" > "$fixture/tag"
        fi ;;
      exec) [[ $failure != probe || $2 != *-probe ]] ;;
      stop) if [[ $2 == original ]]; then echo stopped > "$fixture/status"; fi ;;
      start) [[ $2 == original ]] || return 1; echo running > "$fixture/status" ;;
      rename)
        if [[ $2 == original ]]; then echo "$3" > "$fixture/name"
        else mv "$fixture/tag" "$fixture/failed"; fi ;;
      rm) [[ ${!#} == *-probe ]] ;;
      *) return 2 ;;
    esac
  }
  export -f docker curl sleep flock
  result=0
  bash "$fixture/run.sh" --maintenance || result=$?
  if [[ $failure == mounts || $failure == readonly || $failure == wrong_path || $failure == missing ]]; then
    [[ $result != 0 && ! -e $fixture/staging && $(cat "$fixture/status") == running ]]
  elif [[ $failure == success || $failure == docker_newline ]]; then
    [[ $result == 0 && $(cat "$fixture/data/palace.sqlite") == new ]]
    [[ $(cat "$fixture"/staging/*/old-data/palace.sqlite) == old ]]
  elif [[ $failure == unavailable ]]; then
    [[ $result != 0 && $(cat "$fixture/data/palace.sqlite") == new ]]
    [[ $(cat "$fixture"/staging/*/old-data/palace.sqlite) == old ]]
  else
    [[ -d $fixture/staging ]]
    [[ $result != 0 && $(cat "$fixture/data/palace.sqlite") == old ]]
    [[ $(cat "$fixture/status") == running && $(cat "$fixture/name") == personal-memory-palace ]]
    if [[ $failure == health ]]; then
      [[ $(cat "$fixture"/staging/*/failed-data/palace.sqlite) == new ]]
    fi
  fi
  echo "PASS $failure"
done
