# 腾讯云单机巡检和定时备份

仅适用于 Ubuntu、Docker、cron 和 systemd。先按[部署说明](DEPLOYMENT.md)更新到包含 `/app/maintenance/maintenance.ts` 的镜像。容器名为 `personal-memory-palace`，使用 owner 数据集，宿主机 `/opt/personal-memory-palace/data` 挂载到 `/app/data`，配置取自 `/opt/personal-memory-palace/config/app.env`。

**备份时网站会暂停服务。** 确认只有该容器写入数据，其他维护任务共用 `/opt/personal-memory-palace/update.lock`。旧部署脚本或其他写入任务没有使用该锁时，请错开执行。快照耗时随照片量增加。脚本要求备份盘可用空间超过数据目录大小的两倍再加 512 MiB。

## 首次启用

在服务器上从已核对的项目根目录执行。先选择维护窗口手动试运行，确认网站恢复、输出包含 `Restore verified` 且巡检通过。

```bash
sudo install -o root -g root -m 0750 scripts/maintain-tencent.sh /usr/local/sbin/palace-maintain
sudo /usr/local/sbin/palace-maintain backup --maintenance &&
sudo /usr/local/sbin/palace-maintain check
```

确认后再安装计划。按服务器时间每天 03:07 备份，每 15 分钟检查容器内登录页、磁盘及最近一次验证记录。日志只写本机，公网可达性和外部通知需要单独监控。

```bash
sudo install -o root -g root -m 0644 ops/palace-maintenance /etc/cron.d/palace-maintenance
sudo systemctl is-active cron
sudo journalctl -t palace-maintenance --since today
```

暂停后续任务可执行 `sudo mv /etc/cron.d/palace-maintenance /root/palace-maintenance.disabled`。已开始的任务仍会运行。

## 失败处理与保留策略

- 锁被占用时本次任务退出。磁盘占用达到 85% 时停止新备份。巡检要求最近 36 小时有可解析的验证标记，并确认对应的数据库和配置文件存在且非空。照片指纹在每日恢复验证时检查。
- 停站后以只读方式挂载原数据和配置制作快照，随后先重启网站，再隔离恢复并核对数据库、上传内容和配置。快照失败时脚本也会尝试重启。中断后先检查容器状态和登录页，再查日志。失败目录保留供排查。
- 备份位于 `/opt/personal-memory-palace/backups/daily/`，含私有照片和密钥。限制访问并另外保留加密异地副本。需要恢复时参照[恢复手册](MIGRATION_BACKUP_SOP.md)，使用批次内的 `backup-*` 目录。
- 验证通过后清理修改时间超过 30 天的缩略图和预览缓存。原图保留。默认只报告超过 30 天的已验证日备份。确认异地副本可用后，如需自动删除，可在 cron 文件任务行之前添加 `PALACE_PRUNE_BACKUPS=yes`，用 `PALACE_KEEP_DAYS=30` 调整天数。始终保留最近两份符合条件的日备份，跳过未验证批次和手动备份。
