# Personal Memory Palace 腾讯云单机部署

## 本地打包后上传

服务器访问 GitHub 不稳定时，在本地项目根目录运行 `pnpm package:tencent`。它只打包 HEAD 中构建和运维所需的文件，部署路径中存在未提交修改时会停止。输出包含提交号、压缩包路径和 SHA-256。默认放在项目上一级目录，也可执行 `pnpm package:tencent D:/` 指定已有目录。同名文件不会被覆盖。

通过终端文件管理上传到服务器后，先运行 `sha256sum 文件路径` 并与本地输出逐字核对。仅在一致时解压到新的空发布目录，确认根目录包含 Dockerfile、scripts 和 src。压缩包没有 Git 元数据，以下更新步骤中的 Git 检查由本地提交号及文件校验代替。镜像构建仍需能获取基础镜像和依赖。

## 已有网站更新

版本 40 在记忆表增加可空的发生日期和往年今日索引。旧记录的日期保留为空。更新后可用一段测试记忆填写往年今天的日期，检查首页重温入口和成员详情，再清空日期验证入口消失。

版本 39 新增私人草稿表和索引，已保存的草稿正文随 SQLite 一起备份。请按私人数据保护备份和恢复副本。升级后用两个隔离的浏览器会话验收，确认作者可以从首页继续写、其他成员无法查看草稿，正式保存记忆后对应草稿从列表消失。

适用 Ubuntu、Docker、SQLite 单实例。只处理已完成多人协作迁移、迁移记录完整且当前数据库版本在 36 到 40 之间 的站点。更早版本先按[协作迁移说明](COLLABORATION_OPERATIONS.md)在副本上核实归属、权限和额度。旧单馆长数据另见[归属迁移](PRODUCTION_OWNER_MIGRATION_RUNBOOK.md)。

1. 使用托管终端或 tmux。进入已审查的发布代码目录，确认 `git status --short` 和 `git rev-parse HEAD`。脚本构建当前目录，不拉取代码。检查 `df -h`，预留镜像、完整备份和恢复副本的空间。
2. 核对旧容器名 `personal-memory-palace`、默认启动命令、bridge 网络、unless-stopped、单个 IPv4 端口映射至 3000。仅支持下表两个可写 bind 挂载。自定义启动参数、资源限制、额外环境变量等不会自动继承，必须先核对现有部署。配置以服务器 app.env 为准。
3. 在入口暂停外部流量，暂停邮件、清理、文件恢复等其他写入任务，保留本机端口访问。参数 `--maintenance` 只确认维护窗口，脚本不会配置代理或停止外部任务。
4. 在发布代码根目录执行以下命令。请勿在运行中重启服务器或并行部署。

```bash
sudo bash scripts/update-tencent.sh --maintenance
```

| 主机路径 | 容器路径 |
| --- | --- |
| /opt/personal-memory-palace/data | /app/data |
| /opt/personal-memory-palace/backups | /app/backups |

脚本锁定本次更新，记录旧容器和镜像 ID，构建唯一标签的候选镜像并检查配置。随后停旧站，用只读挂载备份数据库、全部 uploads 和配置。它恢复本次生成的备份，比对照片指纹与配置，在副本上升级并检查 SQLite、外键和照片索引。隔离启动通过后才切换数据目录和容器，再检查容器内和宿主机的登录页。

成功后先验证 `/account/login`、登录、旧照片、私人和共同宫殿、成员权限、上传、分享及邮件送达，再恢复流量和任务。登录页探测不能证明实际发信或所有业务正常。脚本保留旧容器和旧数据，不更新 `:current` 标签。后续运维使用 `docker inspect -f '{{.Image}}' personal-memory-palace` 获取实际镜像。

## 失败和回滚

- 构建或配置检查失败时旧站继续运行。停站后若备份、迁移、试启动或上线检查失败，脚本会尝试将旧数据和旧容器一起恢复。只有看到 `Old version restored.` 才表示旧容器的登录页检查通过。仍需核实旧站后再开放流量。
- 本次目录在 `/opt/personal-memory-palace/staging/update-*`。按终端打印的完整编号查找，勿按时间猜测。对应的 `backups/update-*/backup-*` 含私密配置，限制为管理员访问。旧容器名为同一编号加 `-old`，旧数据在 `old-data`，失败副本可能在 `failed-data`。
- 若 Docker 失联、机器断电、进程被强制终止或回滚失败，保持维护状态，恢复 Docker 后核对容器 ID、挂载和数据目录。先停所有写入者，保留现场，再按[恢复流程](MIGRATION_BACKUP_SOP.md)隔离恢复。不可让旧镜像连接升级后的库。已重新开放写入后，回退前先另行备份并核对新增数据。
- 若出现未完成文件操作，先检查待处理记录，按现有维护流程在停写状态处理。不得清空任务表或直接删除照片。

## 首次部署空站

仅适用于全新空目录。已有站点及旧数据库不要用以下命令初始化。先配置 HTTPS 反向代理，将流量转发到本机 8080，代理应覆盖客户端传入的 X-Forwarded-For。

```bash
sudo install -d -m 700 /opt/personal-memory-palace/{data,backups,config,staging}
sudoedit /opt/personal-memory-palace/config/app.env
sudo chmod 600 /opt/personal-memory-palace/config/app.env
```

在 app.env 填写 `MEMORY_PALACE_SESSION_SECRET`（至少 32 个随机字符）、`MEMORY_PALACE_SECURE_COOKIES=true`、`RESEND_API_KEY`、`MEMORY_PALACE_EMAIL_FROM`。已有站点保留原密钥，勿提交配置或打印到日志。数据库为 data/palace.sqlite，上传文件在 data/images/uploads 下，包括 owner 和 museums 子目录。

在发布代码根目录运行：

```bash
sudo docker build -t personal-memory-palace:initial .
sudo docker run -d --name personal-memory-palace --restart unless-stopped \
  --env-file /opt/personal-memory-palace/config/app.env \
  -e NODE_ENV=production -e HOSTNAME=0.0.0.0 -e PORT=3000 \
  -e MEMORY_PALACE_DATASET=owner -e MEMORY_PALACE_DATA_DIR=/app/data \
  -v /opt/personal-memory-palace/data:/app/data \
  -v /opt/personal-memory-palace/backups:/app/backups \
  -p 127.0.0.1:8080:3000 personal-memory-palace:initial
curl -fsS http://127.0.0.1:8080/account/login -o /dev/null
```

首次注册和上传后重启容器，复查账号和照片仍在。不要清理唯一的已验证备份。

## 本地验证

`node --experimental-strip-types --test tests/prepare-update.test.ts` 使用临时 SQLite 库。另运行 `bash tests/update-tencent.sh` 模拟容器操作和失败回滚。两项检查均不连接真实 Docker 或生产服务器。
