# 腾讯云：整馆免登录参观更新

入口：`scripts/deploy-museum-sharing.sh <完整 GitHub 提交 SHA>`，在宿主机 Bash 执行。脚本不由网页请求调用，本次仅提供部署代码，没有在腾讯云执行。

适用当前结构：名为 `personal-memory-palace` 的运行容器、Node 24、`owner` 数据集、宿主机目录挂载到 `/app/data`、标准 Docker bridge 网络，现有数据库为 schema 36、37 或 38。其他结构会停止，不猜测旧库归属或自动执行历史迁移。另有上传、邮件、恢复、删除等定时写入者时，先按既有运维说明暂停。

脚本在独立 releases 目录取指定提交并构建，期间原站继续运行；随后停写，备份整个数据库、全部 uploads 和当前 Docker 环境配置，实际恢复到新目录并验证 Migration 38、SQLite 和外键。验证通过后保留旧容器，沿用现有环境、数据挂载、3000/tcp 对外映射、bridge 网络及重启策略启动新容器，验证登录入口和本机 HTTPS。新旧容器挂载按 [Docker 的 volumes-from 规则](https://docs.docker.com/reference/cli/docker/container/run/#mount-volumes-from-container---volumes-from) 继承。脚本不变更 Nginx、证书、云防火墙或现有环境配置文件。

构建失败不会停止旧站；停站后失败会尝试恢复旧容器。自动恢复仅适用于这次 36/37→38 的可空字段/索引增量，不适用于跨越历史大版本迁移。失败时核对旧站访问及错误信息，不继续运行其他迁移或覆盖数据目录。SIGKILL、掉电和 Docker daemon 故障不能依赖 Bash trap 自动恢复。

备份、恢复副本、原容器信息及 runtime.env 保存在 `/opt/personal-memory-palace/deployments/share-<时间>-<进程号>/`，目录权限 700，文件受 umask 077 保护。这里包含真实账号凭证与上传数据，应按生产私密备份管理，不发截图或上传 GitHub。旧容器保留但关闭自动重启，防止服务器重启后争用端口。

脚本只删除本轮启动失败的新容器，不删除宿主机数据，不清理历史镜像或备份。健康检查使用无登录 `/account/login`，期望 200；私人首页返回登录跳转是正常行为，不能把这个跳转当成部署失败。真正的功能验收是登录后点“分享网站”，将生成的 `/visit/…` 链接放入无痕窗口，验证内容、照片、隐藏和撤销规则。

容器内监听显式设为 `HOSTNAME=0.0.0.0`，避免 Next standalone 按 Docker 自动生成的主机名绑定，导致容器内回环健康检查误判。其他现有业务环境保持继承，新版本另外记录部署的提交号。

原有镜像的默认执行用户、命令、资源限制等特殊定制未纳入此专用脚本；如自行给当前容器增加了这些设置，先根据 `container.json` 核对后再部署。脚本默认工作根目录为 `/opt/personal-memory-palace`，模拟测试通过 `MEMORY_PALACE_DEPLOY_BASE` 指向全新的临时目录。

`tests/tencent-sharing-deploy.test.ts` 的 8 项验证通过：Bash 语法、端口/数据挂载/私密环境继承与备份验证顺序、旧 schema 拒绝、构建失败不停站、备份/恢复失败重启旧站、新容器启动/HTTPS 失败清理本轮容器并恢复旧容器。测试以隔离命令替身模拟 Docker/Git/curl/timeout，不等于真实 Docker 镜像或腾讯云验收。新增测试的 typecheck、eslint 和格式检查通过。
