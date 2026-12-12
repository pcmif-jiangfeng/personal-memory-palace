# Personal Memory Palace · 人生博物馆

把一组照片和当时的故事放在一起，留给未来的自己，也留给一起经历过的人。

你可以为自己建一座私人宫殿，也可以和家人、朋友共同布置一座博物馆。沿着人生章节慢慢浏览，搜索一段还记得的文字，或者转动「时间齿轮」，随机重遇一段往事。

[本地运行](#本地运行) · [协作与分享](#协作与分享) · [部署与备份](#部署与备份) · [产品定义](任务文件/PRODUCT_CORE.md)

## 从照片到一段记忆

假设你刚整理完一次毕业旅行的照片。

1. **挑选照片**。在「照片整理台」上传 JPEG、PNG 或 WebP，单张最多 20 MiB。可以先归档到照片库，按使用情况、记忆标题和章节筛选，或直接选中照片创建记忆。
2. **布置展览**。一段记忆（Memory）最多容纳 20 张照片。选一张做封面，调整展品顺序，写下标题和故事。以后也可以增减照片、修改展品说明。
3. **放入人生章节**。把旅行放进「大学」这一章（Stage），再关联到「毕业典礼」。没有合适的章节时，可以先保留为未归类。
4. **多年后再回来**。打开原来的故事，用带时间和作者的注记（Later Note）补上今天的感受。共同宫殿里的其他成员也能留下自己的注记。

馆内首页每页展示 24 条记忆。照片库和记忆分别管理，永久删除记忆或章节会保留照片库里的照片。要删除照片，请在整理台和回收站中单独处理。

## 协作与分享

每个账号可拥有一座私人宫殿，并可创建或加入多座共同宫殿。每座宫殿只有一位馆长。加入共同宫殿不会合并你的私人内容。

| 想做什么 | 使用方式 | 对方可以做什么 |
| --- | --- | --- |
| 一起整理回忆 | 馆长向指定邮箱发送邀请，7 天内由对应账号接受 | 成员能查看加入前的馆内内容，上传照片，编辑记忆和章节，移入回收站或恢复 |
| 邀请别人逛展 | 馆长点击「分享网站」，复制 `/visit/<token>` | 免登录、只读浏览当前馆已展出的内容，可以搜索和使用时间齿轮 |
| 只分享一段故事 | 在记忆详情中复制 `/share/<token>` | 只读查看这一段记忆，获得链接不会成为成员 |

**分享前请检查展出范围。** 隐藏章节会同时隐藏它在整馆参观中的记忆。关闭整馆分享会使原参观链接失效，已单独分享的记忆仍需分别关闭。分享页会反映后续编辑，发送给访客时请复制分享链接，网站根地址是登录入口。

- **编辑与署名**。只有注记作者能修改自己的文字。多人同时编辑同一段正文时，过期版本会提示冲突并保留草稿。重新加载前先复制想保留的内容。
- **成员与归属**。馆长管理成员、展出、分享和永久删除。成员退出或被移除后失去访问权，已经贡献的内容留在馆内。可在馆内查看活动记录，馆长可查阅审计日志。
- **容量与转让**。上传占用馆长账号的统一存储额度。共同宫殿转让需要接任者确认且额度足够。私人宫殿不能转让。
- **整馆删除**。共同宫殿申请删除后进入 30 天冻结期，截止前馆长可以撤销。到期清理由运维任务执行。私人宫殿整馆删除和账号注销当前未开放。

更多权限细节见[多人协作规范](任务文件/COLLABORATION_SPEC.md)。

## 本地运行

使用 **Node.js 24** 和 **pnpm 10.15.1**。应用采用 Next.js App Router、React、TypeScript、Node 内置 SQLite 和 Sharp。

```bash
git clone https://github.com/pcmif-jiangfeng/personal-memory-palace.git
cd personal-memory-palace
corepack enable
pnpm install --frozen-lockfile
```

将 [`.env.example`](.env.example) 复制为 `.env.local`。已有本地配置时保留原文件。首次使用建议按下表配置独立的本地数据库。

| 变量 | 用途 |
| --- | --- |
| `MEMORY_PALACE_DATASET` | 设为 `owner` 使用 `palace.sqlite`。默认 `demo` 使用独立的 `demo.sqlite`，仍需账号登录 |
| `MEMORY_PALACE_DATA_DIR` | 本地用 `./data`，Docker 用 `/app/data` |
| `MEMORY_PALACE_SESSION_SECRET` | 替换为独立随机密钥，生产环境至少 32 个字符。已有环境保留原值 |
| `MEMORY_PALACE_SECURE_COOKIES` | 本地 HTTP 用 `false`，正式 HTTPS 用 `true` |
| `RESEND_API_KEY`、`MEMORY_PALACE_EMAIL_FROM` | 填入 Resend 发信密钥和已验证域名下的发件地址。接收真实验证码需要这两项 |
| `MEMORY_PALACE_PLATFORM_ADMIN_USER_ID` | 可选。指定一个已验证账号的 UUID 开启平台管理，留空禁用 |

```bash
pnpm dev
```

打开 [本地注册页](http://localhost:3000/register)，通过邮箱六位验证码完成注册，密码至少 8 位。已有账号可从[登录页](http://localhost:3000/account/login)进入。按引导建立私人宫殿后，前往[照片整理台](http://localhost:3000/workspace)创建第一段记忆。

数据库首次访问时自动初始化。不要将真实密钥、照片、数据库或备份提交到仓库。独立运行维护脚本时，请显式设置数据目录和数据集，避免误操作其他数据库。

## 开发与验证

| 命令 | 检查内容 |
| --- | --- |
| `pnpm typecheck`、`pnpm lint` | TypeScript 和 ESLint |
| `pnpm test` | 业务规则、数据隔离、迁移、备份恢复和接口测试 |
| `pnpm build` | 生产构建。下面两个验收脚本使用构建产物 |
| `node --experimental-strip-types scripts/verify-museum-visit.mjs` | 整馆参观、可见范围和链接撤销 |
| `node --experimental-strip-types scripts/verify-memory-scope.mjs` | 多账号、内容归属、照片和分享的访问范围 |
| `bash tests/update-tencent.sh` | 在临时目录模拟部署成功和失败回滚，无需连接生产服务器 |
| `bash tests/maintain-tencent.sh` | 模拟磁盘不足、快照失败、重启、恢复校验失败和备份过期 |

代码入口见 [页面和接口](src/app)、[交互组件](src/components)、[数据与迁移](src/data)、[维护脚本](scripts) 和 [测试](tests)。

## 部署与备份

项目采用单实例 Docker 部署。持久化目录中，`palace.sqlite` 保存账号、记忆、协作关系和分享配置，`images/uploads/` 保存照片。备份要同时覆盖数据库、上传文件和服务器配置，恢复时先在空目录验证。

- [腾讯云部署与回滚](docs/DEPLOYMENT.md) 包含首次建站和已有站点更新。当前数据库版本为 **38**，版本 37 添加整馆参观凭证，版本 38 添加照片分页索引。
- [多人协作迁移与维护](docs/COLLABORATION_OPERATIONS.md) 说明旧库归属、配额映射、邮件和到期清理。早于版本 36 的数据库先核对迁移历史。
- [备份与隔离恢复](docs/MIGRATION_BACKUP_SOP.md) 说明如何停写、备份、核验及保留旧版本。
- [定时备份与巡检](docs/MAINTENANCE.md) 提供可选的单机定时任务。启用后每天制作快照时网站会短暂停机。

发布到 GitHub 不会自动更新腾讯云。部署前先确认服务器当前版本、挂载和配置，部署后再用实际账号检查登录、旧照片、分享与邮件送达。
