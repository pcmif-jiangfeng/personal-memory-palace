#!/usr/bin/env bash
# Run on the Tencent Cloud host, not in an application container.
# Pause any separately configured maintenance writers before this command.
set -Eeuo pipefail
umask 077

REVISION="${1:-}"
[[ "$REVISION" =~ ^[0-9a-f]{40}$ ]] || { echo '请提供此次 GitHub 提交的完整版本号。' >&2; exit 1; }
for tool in docker git curl timeout; do command -v "$tool" >/dev/null; done
BASE="${MEMORY_PALACE_DEPLOY_BASE:-/opt/personal-memory-palace}"
CURRENT=personal-memory-palace
STAMP="$(date -u +%Y%m%d-%H%M%S)-$$"
RELEASE="$BASE/releases/share-$STAMP"
SNAPSHOT="$BASE/deployments/share-$STAMP"
ROLLBACK="${CURRENT}-before-share-$STAMP"
IMAGE="personal-memory-palace:share-${REVISION:0:12}"
STOPPED=0
SUCCESS=0

echo '核对当前网站、数据挂载及数据库版本…'
[[ "$(docker inspect -f '{{.State.Running}}' "$CURRENT")" == true ]]
[[ "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Type}}{{end}}{{end}}' "$CURRENT")" == bind ]] || {
  echo '部署停止：当前数据不是 /app/data 的宿主机目录挂载，请先核对。' >&2; exit 1;
}
docker exec "$CURRENT" node --input-type=module -e '
  import { DatabaseSync } from "node:sqlite";
  if (process.env.MEMORY_PALACE_DATASET !== "owner" || (process.env.MEMORY_PALACE_DATA_DIR || "/app/data") !== "/app/data") throw Error("Unexpected production data settings");
  if ((process.env.PORT || "3000") !== "3000" || Object.values(process.env).some(value => /[\r\n]/.test(value))) throw Error("Custom port or multiline environment requires a tailored deployment");
  const db = new DatabaseSync("/app/data/palace.sqlite", { readOnly: true });
  const version = db.prepare("SELECT MAX(version) AS n FROM schema_migrations").get().n;
  db.close();
  if (![36,37,38,39,40].includes(version)) throw Error("This update requires schema 36, 37, 38, 39 or 40; no legacy migrations were attempted");
  console.log("当前数据库版本：" + version);
'
OLD_IMAGE="$(docker inspect -f '{{.Image}}' "$CURRENT")"
NETWORK="$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$CURRENT")"
[[ "$NETWORK" == default || "$NETWORK" == bridge ]] || { echo '部署停止：此脚本只适用于现有标准 bridge 网络。' >&2; exit 1; }
RESTART="$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$CURRENT")"
if [[ "$RESTART" == on-failure ]]; then
  RETRIES="$(docker inspect -f '{{.HostConfig.RestartPolicy.MaximumRetryCount}}' "$CURRENT")"
  [[ "$RETRIES" == 0 ]] || RESTART="on-failure:$RETRIES"
fi
PORTS=()
while IFS='|' read -r host port; do
  [[ -n "$port" ]] || continue
  if [[ -z "$host" ]]; then
    PORTS+=(-p "$port:3000")
  else
    [[ "$host" != *:* ]] || host="[$host]"
    PORTS+=(-p "$host:$port:3000")
  fi
done < <(docker inspect -f '{{range (index .HostConfig.PortBindings "3000/tcp")}}{{printf "%s|%s\n" .HostIp .HostPort}}{{end}}' "$CURRENT")
(( ${#PORTS[@]} > 0 )) || { echo '部署停止：未找到现有网站端口映射。' >&2; exit 1; }

mkdir -p "$RELEASE" "$SNAPSHOT/backups"
chmod 700 "$SNAPSHOT"
docker inspect "$CURRENT" > "$SNAPSHOT/container.json"
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$CURRENT" > "$SNAPSHOT/runtime.env"

rollback() {
  code=$?
  trap - EXIT
  [[ "$SUCCESS" == 0 ]] || return 0
  set +e
  if [[ "$STOPPED" == 1 ]]; then
    if docker inspect "$ROLLBACK" >/dev/null 2>&1; then
      if docker inspect "$CURRENT" >/dev/null 2>&1; then
        docker logs "$CURRENT" > "$SNAPSHOT/failed-container.log" 2>&1
        docker rm -f "$CURRENT" >/dev/null
      fi
      docker rename "$ROLLBACK" "$CURRENT"
    fi
    docker update --restart="$RESTART" "$CURRENT" >/dev/null
    if docker start "$CURRENT" >/dev/null; then
      echo '更新未完成，旧容器已重新启动；请检查原网站并保留错误输出。' >&2
    else
      echo '旧容器未能重新启动，请在控制台检查 Docker；不要删除数据目录。' >&2
    fi
  fi
  echo "部署未完成。备份及诊断目录：$SNAPSHOT" >&2
  (( code != 0 )) || code=1
  exit "$code"
}
trap rollback EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo '下载指定 GitHub 版本；此时原网站继续运行…'
git -C "$RELEASE" init -q
git -C "$RELEASE" remote add origin https://github.com/pcmif-jiangfeng/personal-memory-palace.git
timeout 180 git -C "$RELEASE" -c http.lowSpeedLimit=1024 -c http.lowSpeedTime=60 fetch --depth=1 origin "$REVISION"
git -C "$RELEASE" checkout --detach FETCH_HEAD
[[ "$(git -C "$RELEASE" rev-parse HEAD)" == "$REVISION" ]]
echo '构建新镜像；此时原网站继续运行…'
docker build --progress=plain -t "$IMAGE" "$RELEASE"

echo '短暂停站，备份数据库、全部上传照片和当前环境配置…'
STOPPED=1
docker stop "$CURRENT" >/dev/null
BACKUP="$(docker run --rm --entrypoint node --volumes-from "$CURRENT:ro" \
  -v "$SNAPSHOT:/deploy" -e "MEMORY_PALACE_APP_VERSION=$OLD_IMAGE" "$IMAGE" \
  /app/maintenance/backup.mjs /app/data /deploy/backups --quiesced \
  --config-file /deploy/runtime.env | sed -n 's/^Backup created: //p')"
[[ "$BACKUP" == /deploy/backups/backup-* ]]

echo '在独立副本恢复备份，并验证数据库迁移…'
docker run --rm --entrypoint node -v "$SNAPSHOT:/deploy" "$IMAGE" \
  /app/maintenance/restore-backup.mjs "$BACKUP" /deploy/restore
docker run --rm --entrypoint node -v "$SNAPSHOT:/deploy" "$IMAGE" \
  --experimental-strip-types --input-type=module -e '
    import { initializeDatabase } from "/app/src/data/database.ts";
    const db = initializeDatabase("/deploy/restore/palace.sqlite", false);
    if (db.prepare("SELECT MAX(version) AS n FROM schema_migrations").get().n !== 40) throw Error("Unexpected migration version");
    if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length) throw Error("Restored data integrity check failed");
    db.close();
    console.log("备份恢复与 Migration 40 验证通过。");
  '

echo '保留旧容器，沿用现有数据挂载、环境变量与网站端口启动新版本…'
docker rename "$CURRENT" "$ROLLBACK"
docker run -d --name "$CURRENT" --restart="$RESTART" --network "$NETWORK" \
  --env-file "$SNAPSHOT/runtime.env" -e HOSTNAME=0.0.0.0 -e "MEMORY_PALACE_APP_VERSION=$REVISION" \
  --volumes-from "$ROLLBACK" "${PORTS[@]}" "$IMAGE" >/dev/null
READY=0
for attempt in {1..45}; do
  if docker exec "$CURRENT" node --input-type=module -e '
    const r = await fetch("http://127.0.0.1:3000/account/login", { redirect: "manual", signal: AbortSignal.timeout(2000) });
    if (r.status !== 200) process.exit(1);
  ' >/dev/null 2>&1; then READY=1; break; fi
  [[ "$((attempt % 10))" != 0 ]] || echo '仍在等待新网站启动…'
  sleep 2
done
[[ "$READY" == 1 ]]
HTTPS_STATUS="$(curl -sS --max-time 15 --resolve memorymuseum.top:443:127.0.0.1 \
  -o /dev/null -w '%{http_code}' https://memorymuseum.top/account/login)"
[[ "$HTTPS_STATUS" == 200 ]] || { echo "HTTPS 验证失败：$HTTPS_STATUS" >&2; exit 1; }
docker update --restart=no "$ROLLBACK" >/dev/null
SUCCESS=1
echo "更新成功。GitHub 版本：$REVISION"
echo "旧容器已保留：$ROLLBACK"
echo "备份及配置已保留：$SNAPSHOT"
echo '请登录目标博物馆，点击“分享网站”，用未登录窗口打开生成的 /visit/… 参观链接验收。'
