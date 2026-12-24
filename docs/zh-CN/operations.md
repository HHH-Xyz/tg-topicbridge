# 管理与恢复手册

先确认你正在操作哪个 **Cloudflare 账号、Worker 和 Telegram Bot**。测试与正式环境各用独立的 Bot、KV 和 Worker。同一个 Bot 的 Webhook 同时只指向一个网址。

| 我要做什么 | 选哪个操作 | 影响范围 |
|---|---|---|
| 忘了后台密码 | 在 Cloudflare 更换 ADMIN_KEY | 不会清掉客户记录 |
| 暂时停止接待 | 断开 Webhook | 暂停新消息，保留数据 |
| 重新设置欢迎语或验证 | 载入默认值，再保存 | 全站设置，保留表单上的群组 ID |
| 整理一位客户的话题 | /clear | 删除并重建该话题，备注仍在 |
| 永久停止使用 | 按文末清单逐项退场 | 可能永久删除客服数据 |

## 谁能看见客户发来的内容？

客户私聊会转进客服群组，能看到话题的成员就可能读到消息、附件、用户资料和内部备注。只邀请需要的人，使用私密群组，定期检查邀请链接和离职账号。不要请客户发送密码、验证码或完整付款资料。

可放在欢迎语的范例

> 你好！你的消息及附件会转给本店客服团队。请只提供处理问题需要的资料，勿发送密码、验证码或完整卡号。如需查询或删除资料，请在此告诉我们。

程序不另建对话正文数据库，Telegram 两端仍有聊天记录。内部备注会保存全文。消息对应保留 30 天，去重编号保留 24 小时。验证前暂存前 5 条的编号、发件人与转发所需信息，从第一条起 30 分钟到期。超出的消息要在验证后重发。若只补发部分，按提示核对序号再补发。到期后旧图案题失效，可再发 /start。

## 后台加上 Telegram 第二步验证

1. 先完成一般部署。到 /setup 保存并启用，确认“已连接 Telegram”。先测试私聊 /myid 能收到自己的数字 ID。不要填群组 ID、客户 UID、Bot ID 或 @名称。
2. 在 Cloudflare → Workers & Pages 选中自己的 Worker，进入“设置 → 变量和机密”。先保留一个已登录 Cloudflare 的管理员窗口。
3. 新增 SETUP_ADMIN_IDS，建议用 Secret。填一个数字 ID，多人用英文逗号分隔，不加引号。每人用自己的账号查 /myid。部署后用另一个浏览器窗口测试。
4. 先输入管理密码。出现第二步后，用名单上的账号私聊自己的 Bot 发送 /admin。将整段一次性码粘贴回原页面。只在自己确认的网址输入，勿转发到群组。验证码与第一步各有效 5 分钟，新码取代同账号的旧码。超时请刷新页面再登录。
5. 登录有效 15 分钟，换网络可能需重新登录。保存后关闭管理页。成员离职时移除名单 ID、撤销群组与 Cloudflare 权限，若曾共用密码就换新。

**后台与客服权限分开。** 可另设 SUPPORT_STAFF_IDS 限制哪些账号能从话题回复、编辑及同步置顶。管理指令及操作按钮另需群组管理员身份。留空时沿用群组的原有模式，普通成员也能回复。两个名单都不会隐藏群组内容。请勿使用匿名管理员发送客服消息。名单填错会拒绝操作，请回 Cloudflare 修正。

## 忘记密码、无法登录或收不到验证码

- **忘记密码**　在同一个 Worker 的“设置 → 变量和机密”编辑 ADMIN_KEY，选 Secret，使用密码管理器生成至少 20 个字符的随机值并部署。程序最低要求 12 个字符。同步更新自己保管的本机设置，仅改 .dev.vars 不会更新线上。不要改 BOT_TOKEN 来重置密码。
- **错误次数太多**　同一来源达 5 次未完成的验证会被暂时锁定。等页面倒计时归零，最长约 15 分钟。先确认自动填入的密码正确。更新密码不会提前解除 IP 锁定。
- **无法获取第二步验证码**　私聊正确的 Bot，确认 Webhook 已启用、数字 ID 正确。若已断开 Webhook、手机遗失或名单设错，由 Cloudflare 拥有者先更换管理密码，修正名单。确有必要时才暂时移除 SETUP_ADMIN_IDS 并部署，重新连接后立即恢复名单，再从新窗口确认。没有 Cloudflare 访问权请找账号拥有者，不要在聊天中粘贴任何密钥。

## 重置与暂停

**只重置设置**　在 /setup 底部展开“维护与停用”，点“载入默认值”。先核对群组 ID、时区及验证模式。尚未保存时可刷新页面放弃。保存后清除通用及四语文案、营业时间和 Turnstile 密钥，默认回到图案验证。先前的备注、信任、封禁、群组话题、后台密码及名单都保留。若原本在 Worker 环境变量另设默认值，也要核对。

**暂停**　先确认有 Cloudflare 管理权限，再点“断开 Webhook”并确认。此时无法用 /admin 获取新码。保留后台页面，若要恢复，在登录有效期间点“保存并启用”。可能有排队中的更新送达。切回 Bot 私聊确认收发。

## 永久删除项目

**无法恢复的操作请逐项核对。不要用 /clear 代替整个项目的删除。**

1. 停止自动部署。记下 Worker 名称、绑定 SUPPORT_KV 对应的命名空间、USER_STATE 对应的 UserState、网址及专用资源。确认没有其他 Bot 共用。只保留有必要且获准保留的数据。
2. 在设置页断开 Webhook。若已移交其他 Worker，请勿再从旧版点保存。移除 Bot 的群组管理权与成员资格。
3. 打开 Cloudflare → Workers & Pages → 该 Worker → 设置，找到删除 Worker 的操作。核对名称与警告再确认。若有其他服务依赖，先解除依赖，不要强制删除。检查项目的 Durable Objects 命名空间是否仍存在。仍存在时按官方类别移除流程处理，移除 UserState 会永久删除其所有客户状态和备注。
4. 到 Cloudflare 的 Workers KV，以先前记录的命名空间 ID 核对，仅删除此项目专用的空间。解除绑定不等于删除数据。按实际使用情况移除专用的 Turnstile Widget、域名路由、DNS、部署令牌及授权。
5. 若要保留 Telegram Bot 再利用，到官方 @BotFather 撤销旧 Token。若决定永久删除 Bot，使用 /deletebot，核对账号并确认。Telegram 群组、客户的聊天记录与备份仍需另行管理。
6. 若有自己的 GitHub 副本，先停用 Pages 和 Actions，移除部署密钥。确定不留源代码才到该副本 Settings → General → Danger Zone 删除。按数据保留规则清理本机 .dev.vars、导出文件、截图和备份。
7. 最后确认旧网址已无设置页、无 Webhook 指回旧服务、专用资源已移除，其他项目仍正常。

## 官方文档

- [Cloudflare Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Cloudflare Workers KV 命名空间](https://developers.cloudflare.com/kv/reference/kv-commands/)
- [Cloudflare Durable Objects 迁移与类删除](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Telegram Bot API：Webhook](https://core.telegram.org/bots/api#deletewebhook) 与 [BotFather](https://core.telegram.org/bots/features#botfather)
