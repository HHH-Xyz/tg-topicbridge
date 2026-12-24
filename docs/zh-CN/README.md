<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/topicbridge-dark.svg">
  <img src="../../docs/assets/topicbridge-light.svg" alt="TopicBridge" width="100%">
</picture>

**每位客户一个 Telegram 话题，整个团队都能接手回复。**

<a href="../../README.md">繁體中文</a> · <b>简体中文</b> · <a href="../en/README.md">English</a> · <a href="../ja/README.md">日本語</a>

[![License: MIT](https://img.shields.io/badge/License-MIT-0b6aa6.svg)](../../LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f6821f?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

[功能](#features) · [部署](#deploy) · [指令](#commands) · [设置](#settings) · [常见问题](#faq) · [安全与恢复](operations.md)

**[互动演示与图解教程](https://hhh-xyz.github.io/tg-topicbridge/zh-CN/)**

</div>

客户私聊你的 Bot，客服群组就会自动出现他的专属话题。你在话题里回复，客户就会在私聊中收到，看不到是谁回复的，也看不到群组。

![左边是客户的私聊画面，右边是客服群组的话题画面](demo.png)

<a id="features"></a>

## 功能

| 使用场景 | TopicBridge 如何处理 |
| --- | --- |
| **双向对话** | 文字、图片、视频、文件都能发；回复、编辑和置顶会同步，相册整组转发 |
| **团队协作** | 内部备注、用户信息卡、结束对话、信任名单、统计 |
| **拦截垃圾消息** | 客户先点图案验证，也可以改用 Cloudflare Turnstile；另有封禁和防刷屏 |
| **补发与异常提醒** | 遇到限速或中断会自动补发，重复的通知只处理一次；话题被误删会自动重建；最后仍发不出去会说明原因；验证前发的消息，通过后自动补发前 5 条 |
| **防手滑** | `/` 开头的内容都不会发给客户；发错可以编辑，或用 `/del` 从两边撤回 |
| **营业时间** | 非营业时间自动回复客户 |
| **四种语言** | 繁体中文、简体中文、英文、日文，按客户的 Telegram 语言自动切换 |
| **网页设置** | 群组、店名、欢迎语、营业时间都在网页上改，不用碰代码 |
| **后台两步登录（选用）** | 密码之后再用指定的 Telegram 账号获取一次性码，可设多人；也能限制哪些客服可以回复 |

<a id="deploy"></a>

## 部署

> [!IMPORTANT]
> 默认群组所有成员都能回复客户。请建立私密群组，只邀请客服人员，也可以再设[客服名单](operations.md)限制谁能回复。

### 开始之前

1. Telegram、[GitHub](https://github.com/signup) 和 [Cloudflare](https://dash.cloudflare.com/sign-up) 账号，都是免费的
2. 向 [@BotFather](https://t.me/BotFather) 发送 `/newbot` 创建 Bot，记下 **Bot Token**
3. 创建一个 Telegram 群组，在群组设置中**启用话题**
4. 把 Bot 加入群组并设为管理员，开启**管理话题、删除消息、置顶消息**权限

### 选一种方式部署

| 方式 | 适合 | 需要电脑 |
| --- | --- | --- |
| 一键部署（推荐） | 第一次使用，想最快完成 | 不用 |
| Fork 后连接 Cloudflare | 想在 GitHub 上一键更新版本 | 不用 |
| 命令行 | 开发者，或想修改代码 | 要 |

<details open>
<summary><b>一键部署（推荐）</b></summary>

1. 点击下面的按钮，登录 Cloudflare 并连接 GitHub。
2. 填两个值：`BOT_TOKEN` 是刚才的 Bot Token；`ADMIN_KEY` 是自己想一组**至少 12 个字符**的管理密码。其他栏位不用改。
3. 点击部署，等几分钟。
4. 完成后打开 Bot 的网址（`https://….workers.dev`），接着做[最后一步](#last)。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HHH-Xyz/tg-topicbridge)

</details>

<details>
<summary><b>Fork 后连接 Cloudflare</b></summary>

1. Fork 这个项目。
2. 在 Cloudflare 控制台的 **Storage & Databases → KV** 创建一个 KV，复制它的 ID。
3. 在你 Fork 的项目里编辑 `wrangler.jsonc`，把 `id` 的一串 0 换成刚才的 ID。
4. 在 Cloudflare 的 **Workers & Pages** 创建应用，选择连接 Git，选你的项目并部署。Worker 名称要和 `wrangler.jsonc` 的 `name` 相同。
5. 到 Worker 的 **Settings → Variables and Secrets**，新增两个 Secret：`BOT_TOKEN` 和 `ADMIN_KEY`（至少 12 个字符），然后部署。
6. 打开 Worker 的网址，接着做[最后一步](#last)。

</details>

<details>
<summary><b>命令行</b></summary>

需要 Node.js 22.19.0 以上。先下载项目，再执行：

```bash
npm install
npx wrangler login
npx wrangler kv namespace create SUPPORT_KV
```

把显示的 ID 填进 `wrangler.jsonc`，然后**一次执行一行**。后两行会请你粘贴 Bot Token 和自定义的管理密码（至少 12 个字符）：

```bash
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put ADMIN_KEY
```

打开显示的网址，接着做[最后一步](#last)。

</details>

<a id="last"></a>

### 最后一步：在网页上启用

1. 打开 Bot 的网址，用 `ADMIN_KEY` 登录。
2. 先点一次**保存并启用**，让 Bot 连上 Telegram。
3. 到客服群组发送 `/id`，Bot 会回复群组 ID。把它粘贴到网页，再点一次**保存并启用**。
4. 确认“当前状态”全部是 ✅。
5. 用**不是群组管理员**的账号私聊 Bot 测试。

<img src="setup.png" alt="设置网页" width="360">

<a id="commands"></a>

## 指令

### 在客户的话题里（仅限群组管理员）

| 指令 | 功能 |
| --- | --- |
| `/help` | 显示菜单 |
| `/who` | 查看用户信息 |
| `/note <内容>` `/notes` | 新增、查看内部备注 |
| `/del` | 回复一条客服消息并输入，从两边一起删除 |
| `/close` `/open` | 结束对话并通知客户；客户再发消息会自动重新开启 |
| `/ban` `/unban` | 封禁、解除封禁 |
| `/trust` | 设为信任：免验证，也不限发送速度。可从信息卡取消信任，保留原验证记录。 |
| `/clearverify` | 要求重新验证，并取消信任 |
| `/clear` | 按下确认后，删除并重建话题，也会尽量撤回客户端近期的客服回复。备注会保留。60 秒内确认，可取消。 |

### 管理员私聊 Bot

| 指令 | 功能 |
| --- | --- |
| `/who <UID>` `/ban <UID>` `/unban <UID>` `/trust <UID>` | 查询、封禁、解除封禁、信任指定用户 |
| `/send <UID> <内容>` | 主动发消息给用户 |
| `/stats` | 统计 |
| `/cleanup` | 清理已删除的话题 |

### 客户

| 指令 | 功能 |
| --- | --- |
| `/start` | 开始对话 |
| `/lang` | 切换语言 |
| `/myid` | 查看自己的 Telegram 数字 ID |

### 编辑与删除

| 动作 | 结果 |
| --- | --- |
| 你编辑回复 | 客户那边同步更新 |
| 你用 `/del` | 两边都删除（限 48 小时内） |
| 你直接删除消息 | 只有群组里消失，**客户仍看得到** |
| 客户编辑消息 | 话题同步更新 |
| 客户删除消息 | 话题里仍会保留 |

30 天内可同步文字、图片和图片说明，在原消息上更新。视频、文件等更换附件或清空说明时，可能另发新消息，原附件也可能保留。

<a id="settings"></a>

## 设置

打开 `https://你的网址/setup` 就能修改，约 1 分钟内生效。

连续输错 5 次密码会锁定 15 分钟；更改客服群组时，原来的群组会收到通知。设置网页的网址是公开的，**请用密码管理工具生成 20 个字符以上的随机密码**，不要用常见或用过的密码。

忘记密码、两步登录、客服名单、重置、暂停和完整删除，都写在[管理与恢复手册](operations.md)。

<img src="password-step.svg" alt="第一步：先输入管理密码" width="360">
<img src="second-step.svg" alt="第二步：从获准的 Telegram 账号获取一次性验证码" width="360">

| 项目 | 说明 |
| --- | --- |
| 客服群组 ID | 在群组发送 `/id` 获取 |
| 客服界面语言 | 客服看到的语言；客户的语言会自动判断 |
| 店名 | 显示在 Turnstile 验证页 |
| 欢迎语、非营业时间回复 | 依次使用单独语言文本、通用文本、内置翻译。 |
| 营业时间、营业日、时区 | 例如 `09:00-18:00`，可以跨午夜；不填就不自动回复。可搜索时区或使用设备时区。 |
| 验证方式、有效天数 | 点图案、Turnstile 或不验证；默认永久有效 |
| 每分钟消息上限 | 每位客户默认 30 条 |
| Turnstile 密钥 | 选填，不填就用点图案验证。获取方式见[逐步教程](https://hhh-xyz.github.io/tg-topicbridge/zh-CN/#turnstile) |

<a id="faq"></a>

## 常见问题

<details>
<summary><b>群组里没有出现新话题？</b></summary>

到设置网页看“当前状态”，有 ❌ 的项目就是原因。最常见的是没有启用话题，或 Bot 没有“管理话题”权限。

</details>

<details>
<summary><b>发送 <code>/id</code> 没有反应？</b></summary>

要先在设置网页点一次“保存并启用”。

</details>

<details>
<summary><b>私聊 Bot 却看到管理员菜单？</b></summary>

群组管理员发送指令时会看到管理菜单，请换一个账号测试。

</details>

<details>
<summary><b>我的回复客户没收到？</b></summary>

请关闭群组的“匿名管理员”。其他情况 Bot 会在话题里说明原因。

</details>

<details>
<summary><b>忘记管理密码？</b></summary>

到 Cloudflare 的 Worker 设置，在 **Variables and Secrets** 重新设置 `ADMIN_KEY`。被锁定时，改密码不会提前解锁，请等倒计时结束。详见[手册](operations.md)。

</details>

<details>
<summary><b>怎么更新版本？</b></summary>


用 Fork 部署的，在 GitHub 点 **Sync fork**。一键部署创建的是独立副本，没有这个按钮，需要自行合并更新。

</details>

<details>
<summary><b>Bot Token 泄露怎么办？</b></summary>

向 @BotFather 发送 `/revoke` 换新的，更新 Cloudflare 里的 `BOT_TOKEN`，再到设置网页点一次“保存并启用”。

</details>

## 免费额度与限制

- Telegram 规定 Bot 在同一群组每分钟最多约 20 条，这通常最先碰到。短暂超过时会自动等待重发。
- 每天约 6,000 条消息：[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) 每天可免费写入 100,000 行，按每条约 15 行计算。
- 每天约 330 位新客户：[KV](https://developers.cloudflare.com/kv/platform/pricing/) 每天 1,000 次免费写入，按每位约 3 次计算。
- 两项额度分开估算，实际用量会随验证、相册和重发次数而变化。
- 以上是 2026 年 12 月的估算，未经压力测试。免费额度由同一个 Cloudflare 账号的所有项目共用。
- 没有设置客服名单时，群组的**所有成员**都能回复客户，请只邀请客服人员。
- 自动补发的消息可能比后来的消息晚到。极少数情况下，刚发出就中断的消息可能重复一次。
- 消息编号的对应记录保留 30 天，到期自动删除。更早的消息无法再同步编辑、回复和 `/del`。
- 更换客服群组后，客户下次发消息时会在新群组创建新话题，旧对话不会搬过去。

## 隐私

本项目由你自行部署，作者不会收集你的客服数据。

- **Telegram**：消息经由 Telegram 发送，内容会留在客户的对话和你的客服群组。
- **你的 Cloudflare 账号**：保存 Bot 设置、客户的 Telegram ID、语言、首次使用时间、验证与封禁状态、消息编号，以及你写的备注。客户通过验证前，会暂存最多 5 条消息的编号和发件人名称。转发中的消息也会暂存编号和发件人名称，送达后就删除。登录设置网页的 IP 地址最多保留约 15 分钟，用来防止猜密码。

Bot 不会另外保存聊天内容。请按当地法规告知客户。

## 开发

```bash
npm install
npm test
```

测试在本机执行，不会连到 Telegram。要新增语言，只要编辑 `src/i18n/`。欢迎提出 Issue 和 Pull Request。

参与方式见 [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)，安全问题请按 [SECURITY.md](../../.github/SECURITY.md) 私下报告，版本记录见 [Releases](https://github.com/HHH-Xyz/tg-topicbridge/releases)。

## 免责声明

TopicBridge 按现状提供，不附带任何明示或默示的保证。作者与著作权人不保证服务持续可用，也不保证每条消息都能及时送达或成功撤回。

部署者须自行保管密钥、管理客服权限、保护客户数据，并确认第三方服务的使用条款、额度与费用。

在适用法律允许的范围内，作者与著作权人对因使用或无法使用本软件而产生的损失不承担赔偿责任，包括消息丢失或误发、数据泄露、服务中断、营业损失及第三方费用。

## 许可证

以 [MIT](../../LICENSE) 许可发布。第三方数据见 [src/ages.js](../../src/ages.js)。本项目与 Telegram、Cloudflare 没有隶属关系。
