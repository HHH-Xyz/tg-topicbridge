<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/topicbridge-dark.svg">
  <img src="docs/assets/topicbridge-light.svg" alt="TopicBridge" width="100%">
</picture>

**每位客人一個 Telegram 話題，整個團隊都能接手回覆。**

<b>繁體中文</b> · <a href="docs/zh-CN/README.md">简体中文</a> · <a href="docs/en/README.md">English</a> · <a href="docs/ja/README.md">日本語</a>

[![License: MIT](https://img.shields.io/badge/License-MIT-0b6aa6.svg)](LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f6821f?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

[功能](#features) · [部署](#deploy) · [指令](#commands) · [設定](#settings) · [常見問題](#faq) · [安全與復原](docs/zh-TW/operations.md)

**[互動示範與圖解教學](https://hhh-xyz.github.io/tg-topicbridge/zh-TW/)**

</div>

客人私訊你的 Bot，客服群組就會自動出現他的專屬話題。你在話題裡回覆，客人就會在私訊收到，看不到是誰回的，也看不到群組。

![左邊是客人的私訊畫面，右邊是客服群組的話題畫面](docs/zh-TW/demo.png)

<a id="features"></a>

## 功能

| 使用情境 | TopicBridge 如何處理 |
| --- | --- |
| **雙向對話** | 文字、圖片、影片、檔案都能傳；回覆、編輯和釘選會同步，相簿整組轉發 |
| **團隊協作** | 內部備註、用戶資訊卡、結束對話、信任名單、統計 |
| **擋垃圾訊息** | 客人先點圖案驗證，也可以改用 Cloudflare Turnstile；另外有封鎖和防洗版 |
| **補送與異常提醒** | 遇到限速或中斷會自動補送，重複的通知只處理一次；話題被誤刪會自動重建；最後仍送不出去會說明原因；驗證前傳的訊息，通過後自動補送前 5 則 |
| **防手滑** | `/` 開頭的內容都不會傳給客人；傳錯可以編輯，或用 `/del` 從兩邊收回 |
| **營業時間** | 非營業時間自動回覆客人 |
| **四種語言** | 繁體中文、簡體中文、英文、日文，依客人的 Telegram 語言自動切換 |
| **網頁設定** | 群組、店名、歡迎詞、營業時間都在網頁上改，不用碰程式 |
| **後台兩步驟登入（選用）** | 密碼之後再用指定的 Telegram 帳號取得一次性碼，可設多人；也能限制哪些客服可以回覆 |

<a id="deploy"></a>

## 部署

> [!IMPORTANT]
> 預設群組所有成員都能回覆客人。請建立私人群組，只邀請客服人員，也可以再設[客服名單](docs/zh-TW/operations.md)限制誰能回覆。

### 開始之前

1. Telegram、[GitHub](https://github.com/signup) 和 [Cloudflare](https://dash.cloudflare.com/sign-up) 帳號，都是免費的
2. 向 [@BotFather](https://t.me/BotFather) 傳送 `/newbot` 建立 Bot，記下 **Bot Token**
3. 建立一個 Telegram 群組，在群組設定的「話題」中打開**啟用話題**
4. 把 Bot 加入群組並設為管理員，開啟**管理話題、刪除訊息、釘選訊息**權限

### 選一種方式部署

| 方式 | 適合 | 需要電腦 |
| --- | --- | --- |
| 一鍵部署（推薦） | 第一次使用，想最快完成 | 不用 |
| Fork 後連接 Cloudflare | 想在 GitHub 上一鍵更新版本 | 不用 |
| 命令列 | 開發者，或想修改程式 | 要 |

<details open>
<summary><b>一鍵部署（推薦）</b></summary>

1. 按下面的按鈕，登入 Cloudflare 並連接 GitHub。
2. 填兩個值：`BOT_TOKEN` 是剛才的 Bot Token；`ADMIN_KEY` 是自己想一組**至少 12 個字**的管理密碼。其他欄位不用改。
3. 按下部署，等幾分鐘。
4. 完成後打開 Bot 的網址（`https://….workers.dev`），接著做[最後一步](#last)。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HHH-Xyz/tg-topicbridge)

</details>

<details>
<summary><b>Fork 後連接 Cloudflare</b></summary>

1. Fork 這個專案。
2. 在 Cloudflare 控制台的 **Storage & Databases → KV** 建立一個 KV，複製它的 ID。
3. 在你 Fork 的專案裡編輯 `wrangler.jsonc`，把 `id` 的一串 0 換成剛才的 ID。
4. 在 Cloudflare 的 **Workers & Pages** 建立應用程式，選擇連接 Git，選你的專案並部署。Worker 名稱要和 `wrangler.jsonc` 的 `name` 相同。
5. 到 Worker 的 **Settings → Variables and Secrets**，新增兩個 Secret：`BOT_TOKEN` 和 `ADMIN_KEY`（至少 12 個字），然後部署。
6. 打開 Worker 的網址，接著做[最後一步](#last)。

</details>

<details>
<summary><b>命令列</b></summary>

需要 Node.js 22.19.0 以上。先下載專案，再執行：

```bash
npm install
npx wrangler login
npx wrangler kv namespace create SUPPORT_KV
```

把顯示的 ID 填進 `wrangler.jsonc`，然後**一次執行一行**。後兩行會請你貼上 Bot Token 和自訂的管理密碼（至少 12 個字）：

```bash
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put ADMIN_KEY
```

打開顯示的網址，接著做[最後一步](#last)。

</details>

<a id="last"></a>

### 最後一步：在網頁上啟用

1. 打開 Bot 的網址，用 `ADMIN_KEY` 登入。
2. 先按一次**儲存並啟用**，讓 Bot 連上 Telegram。
3. 到客服群組傳送 `/id`，Bot 會回覆群組 ID。把它貼回網頁，再按一次**儲存並啟用**。
4. 確認「目前狀態」全部是 ✅。
5. 用**不是群組管理員**的帳號私訊 Bot 測試。

<img src="docs/zh-TW/setup.png" alt="設定網頁" width="360">

<a id="commands"></a>

## 指令

### 在客人的話題裡（限群組管理員）

| 指令 | 功能 |
| --- | --- |
| `/help` | 顯示選單 |
| `/who` | 查看用戶資訊 |
| `/note <內容>` `/notes` | 新增、查看內部備註，可翻頁和刪除 |
| `/del` | 回覆一則客服訊息並輸入，從兩邊一起刪除 |
| `/close` `/open` | 結束對話並通知客人；客人再傳訊息會自動重新開啟 |
| `/ban` `/unban` | 封鎖、解除封鎖 |
| `/trust` | 設為信任：免驗證，也不限傳送速度。可從資訊卡取消信任，保留既有驗證紀錄。 |
| `/clearverify` | 要求重新驗證，並取消信任 |
| `/clear` | 按下確認後，刪除並重建話題，也會盡量收回客人端近期的客服回覆。備註會保留。60 秒內確認，可取消。 |

### 管理員私訊 Bot

| 指令 | 功能 |
| --- | --- |
| `/who <UID>` `/ban <UID>` `/unban <UID>` `/trust <UID>` | 查詢、封鎖、解除封鎖、信任指定用戶 |
| `/send <UID> <內容>` | 主動傳訊息給用戶 |
| `/stats` | 統計 |
| `/cleanup` | 清理已刪除的話題 |

### 客人

| 指令 | 功能 |
| --- | --- |
| `/start` | 開始對話 |
| `/lang` | 切換語言 |
| `/myid` | 查看自己的 Telegram 數字 ID |

### 編輯與刪除

| 動作 | 結果 |
| --- | --- |
| 你編輯回覆 | 客人那邊同步更新 |
| 你用 `/del` | 兩邊都刪除（限 48 小時內） |
| 你直接刪除訊息 | 只有群組裡消失，**客人仍看得到** |
| 客人編輯訊息 | 話題同步更新 |
| 客人刪除訊息 | 話題裡仍會保留 |

30 天內可同步文字、圖片和圖片說明，在原訊息上更新。影片、檔案等更換附件或清空說明時，可能另發新訊息，原附件也可能保留。

<a id="settings"></a>

## 設定

打開 `https://你的網址/setup` 就能修改，約 1 分鐘內生效。

連續輸錯 5 次密碼會鎖定 15 分鐘；更改客服群組時，原本的群組會收到通知。設定網頁的網址是公開的，**請用密碼管理工具產生 20 個字以上的隨機密碼**，不要用常見或用過的密碼。

忘記密碼、兩步驟登入、客服名單、重設、暫停和完整刪除，都寫在[管理與復原手冊](docs/zh-TW/operations.md)。

<img src="docs/zh-TW/password-step.svg" alt="第一步：先輸入管理密碼" width="360">
<img src="docs/zh-TW/second-step.svg" alt="第二步：從核准的 Telegram 帳號取得一次性碼" width="360">

| 項目 | 說明 |
| --- | --- |
| 客服群組 ID | 在群組傳送 `/id` 取得 |
| 客服介面語言 | 客服看到的語言；客人的語言會自動判斷 |
| 店名 | 顯示在 Turnstile 驗證頁 |
| 歡迎詞、非營業時間回覆 | 依序使用個別語言文字、共用文字、內建翻譯。 |
| 營業時間、營業日、時區 | 例如 `09:00-18:00`，可以跨午夜；不填就不自動回覆。可搜尋時區或套用裝置時區。 |
| 驗證方式、有效天數 | 點圖案、Turnstile 或不驗證；預設永久有效 |
| 每分鐘訊息上限 | 每位客人預設 30 則 |
| Turnstile 金鑰 | 選填，不填就用點圖案驗證。取得方式見[逐步教學](https://hhh-xyz.github.io/tg-topicbridge/zh-TW/#turnstile) |

<a id="faq"></a>

## 常見問題

<details>
<summary><b>群組裡沒有出現新話題？</b></summary>

到設定網頁看「目前狀態」，有 ❌ 的項目就是原因。最常見的是沒有啟用話題，或 Bot 沒有「管理話題」權限。

</details>

<details>
<summary><b>傳送 <code>/id</code> 沒有反應？</b></summary>

要先在設定網頁按一次「儲存並啟用」。

</details>

<details>
<summary><b>私訊 Bot 卻看到管理員選單？</b></summary>

群組管理員傳送指令時會看到管理選單，請換一個帳號測試。

</details>

<details>
<summary><b>我的回覆客人沒收到？</b></summary>

請關閉群組的「匿名管理員」。其他情況 Bot 會在話題裡說明原因。

</details>

<details>
<summary><b>忘記管理密碼？</b></summary>

到 Cloudflare 的 Worker 設定，在 **Variables and Secrets** 重新設定 `ADMIN_KEY`。被鎖定時，改密碼不會提前解鎖，請等倒數結束。詳見[手冊](docs/zh-TW/operations.md)。

</details>

<details>
<summary><b>怎麼更新版本？</b></summary>


用 Fork 部署的，在 GitHub 按 **Sync fork**。一鍵部署建立的是獨立副本，沒有這個按鈕，需要自行合併更新。

</details>

<details>
<summary><b>Bot Token 外流怎麼辦？</b></summary>

向 @BotFather 傳送 `/revoke` 換新的，更新 Cloudflare 裡的 `BOT_TOKEN`，再到設定網頁按一次「儲存並啟用」。

</details>

## 免費額度與限制

- Telegram 規定 Bot 在同一群組每分鐘最多約 20 則，這通常最先碰到。短暫超過時會自動等待重送。
- 每天約 6,000 則訊息：[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) 每天可免費寫入 100,000 列，以每則約 15 列計算。
- 每天約 330 位新客人：[KV](https://developers.cloudflare.com/kv/platform/pricing/) 每天 1,000 次免費寫入，以每位約 3 次計算。
- 兩項額度分開估算，實際用量會隨驗證、相簿和重送次數而變動。
- 以上是 2026 年 12 月的估算，未經壓力測試。免費額度由同一個 Cloudflare 帳號的所有專案共用。
- 沒有設定客服名單時，群組的**所有成員**都能回覆客人，請只邀請客服人員。
- 自動補送的訊息可能比後來的訊息晚到。極少數情況下，剛送出就中斷的訊息可能重複一次。
- 訊息編號的對應紀錄保留 30 天，到期自動刪除。更早的訊息無法再同步編輯、回覆和 `/del`。
- 更換客服群組後，客人下次傳訊息時會在新群組建立新話題，舊對話不會搬過去。

## 隱私

本專案由你自行部署，作者不會收集你的客服資料。

- **Telegram**：訊息經由 Telegram 傳送，內容會留在客人的對話和你的客服群組。
- **你的 Cloudflare 帳號**：儲存 Bot 設定、客人的 Telegram ID、語言、首次使用時間、驗證與封鎖狀態、訊息編號，以及你寫的備註。客人通過驗證前，會暫存最多 5 則訊息的編號和寄件人名稱。轉送中的訊息也會暫存編號和寄件人名稱，送達後就刪除。登入設定網頁的 IP 位址最多保留約 15 分鐘，用來防止猜密碼。

Bot 不會另外儲存聊天內容。請依當地法規告知客人。

## 開發

```bash
npm install
npm test
```

測試在本機執行，不會連到 Telegram。要新增語言，只要編輯 `src/i18n/`。歡迎提出 Issue 和 Pull Request。

參與方式見 [CONTRIBUTING.md](.github/CONTRIBUTING.md)，安全問題請依 [SECURITY.md](.github/SECURITY.md) 私下回報，版本紀錄見 [Releases](https://github.com/HHH-Xyz/tg-topicbridge/releases)。

## 免責聲明

TopicBridge 按現狀提供，不附任何明示或默示的保證。作者與著作權人不保證服務持續可用，也不保證每則訊息都能即時送達或成功收回。

部署者須自行保管密鑰、管理客服權限、保護客戶資料，並確認第三方服務的使用條款、額度與費用。

在適用法律允許的範圍內，作者與著作權人對因使用或無法使用本軟體而產生的損失不負賠償責任，包括訊息遺失或誤送、資料外洩、服務中斷、營業損失及第三方費用。

## 授權

以 [MIT](LICENSE) 授權。第三方資料見 [src/ages.js](src/ages.js)。本專案與 Telegram、Cloudflare 沒有隸屬關係。
