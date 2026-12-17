#!/usr/bin/env bash
set -euo pipefail
script=$(cd "$(dirname "$0")/.." && pwd)/scripts/maintain-tencent.sh
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
for failure in disk snapshot verify success; do
  export failure fixture="$sandbox/$failure"
  mkdir -p "$fixture"/{data,backups,config}
  echo data > "$fixture/data/palace.sqlite"
  echo config > "$fixture/config/app.env"
  echo true > "$fixture/running"
  sed 's|^root=/opt/.*|root=$fixture|' "$script" > "$fixture/run.sh"
  flock() { return 0; }
  df() {
    echo header
    if [[ $failure == disk ]]; then echo "device 900000 810000 90000 90% /"
    else echo "device 2000000 100000 1900000 5% /"; fi
  }
  docker() {
    echo "$*" >> "$fixture/log"
    case $1 in
      inspect)
        case $3 in
          '{{.Id}}') echo app ;;
          '{{.State.Running}}') cat "$fixture/running" ;;
          *Mounts*) echo "$fixture/data" ;;
          '{{.Image}}') echo image ;;
          *) return 2 ;;
        esac ;;
      exec) [[ $(cat "$fixture/running") == true ]] ;;
      stop) echo false > "$fixture/running" ;;
      start) echo true > "$fixture/running" ;;
      run)
        case "$*" in
          *"/maintenance.ts check") [[ -n $(find "$fixture/backups/daily" -name verified.json -mmin -2160 -print -quit) ]] ;;
          *" snapshot --quiesced") [[ $failure != snapshot && $(cat "$fixture/running") == false ]] ;;
          *" verify") [[ $failure != verify && $(cat "$fixture/running") == true ]] ;;
          *) return 0 ;;
        esac ;;
      *) return 2 ;;
    esac
  }
  export -f docker df flock
  status=0
  bash "$fixture/run.sh" backup --maintenance || status=$?
  [[ $(cat "$fixture/running") == true ]]
  case $failure in
    disk) [[ $status != 0 ]] && ! grep -q '^stop ' "$fixture/log" || exit 1 ;;
    snapshot) [[ $status != 0 ]]; grep -q '^start ' "$fixture/log" ;;
    verify) [[ $status != 0 ]] && ! grep -q ' retention ' "$fixture/log" || exit 1 ;;
    success)
      [[ $status == 0 ]]
      grep -q ' retention 30$' "$fixture/log"
      if bash "$fixture/run.sh" check; then exit 1; fi
      marker=$(find "$fixture/backups/daily" -mindepth 1 -maxdepth 1 -type d)/verified.json
      echo '{}' > "$marker"
      bash "$fixture/run.sh" check
      touch -t 202001010000 "$marker"
      if bash "$fixture/run.sh" check; then exit 1; fi
      [[ $(grep -c '^stop ' "$fixture/log") == 1 ]]
      ;;
  esac
  echo "PASS $failure"
done
