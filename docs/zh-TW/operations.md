# 管理與復原手冊

先確認你正在操作哪個 **Cloudflare 帳號、Worker 和 Telegram Bot**。測試與正式環境各用獨立的 Bot、KV 和 Worker。同一個 Bot 的 Webhook 同時只指向一個網址。

| 我要做什麼 | 選哪個操作 | 影響範圍 |
|---|---|---|
| 忘了後台密碼 | 在 Cloudflare 更換 ADMIN_KEY | 不會清掉客戶紀錄 |
| 暫時停止接單 | 中斷 Webhook | 暫停新訊息，保留資料 |
| 重新設定歡迎詞或驗證 | 載入預設值，再儲存 | 全站設定，保留表單上的群組 ID |
| 整理一位客人的話題 | /clear | 刪除並重建該話題，備註仍在 |
| 永久停止使用 | 依文末清單逐項退場 | 可能永久刪除客服資料 |

## 誰能看見客人傳來的內容？

客人私訊會轉進客服群組，能看到話題的成員就可能讀到訊息、附件、用戶資料和內部備註。只邀請需要的人，使用私人群組，定期檢查邀請連結和離職帳號。不要請客人傳密碼、驗證碼或完整付款資料。

可放在歡迎詞的範例

> 你好！你的訊息及附件會轉給本店客服團隊。請只提供處理問題需要的資料，勿傳密碼、驗證碼或完整卡號。如需查詢或刪除資料，請在此告訴我們。

程式不另建對話正文資料庫，Telegram 兩端仍有聊天紀錄。內部備註會保存全文。訊息對應保留 30 天，去重編號保留 24 小時。驗證前暫存前 5 則的編號、寄件人與轉發所需資訊，自首則起 30 分鐘到期。超出的訊息要在驗證後重送。若只補送部分，依提示核對序號再補傳。到期後舊圖案題失效，可再傳 /start。

## 後台加上 Telegram 第二步驗證

1. 先完成一般部署。到 /setup 儲存並啟用，確認「已連接 Telegram」。先測試私訊 /myid 能收到自己的數字 ID。不要填群組 ID、客人 UID、Bot ID 或 @名稱。
2. 在 Cloudflare → Workers & Pages 選中自己的 Worker，進入「設定 → 變數與密鑰」。先保留一個已登入 Cloudflare 的管理員視窗。
3. 新增 SETUP_ADMIN_IDS，建議用 Secret。填一個數字 ID，多人用英文逗號分隔，不加引號。每人用自己的帳號查 /myid。部署後用另一個瀏覽器視窗測試。
4. 先輸入管理密碼。出現第二步後，用名單上的帳號私訊自己的 Bot 傳 /admin。將整段一次性碼貼回原頁面。只在自己確認的網址輸入，勿轉貼到群組。驗證碼與第一步各有效 5 分鐘，新碼取代同帳號的舊碼。逾時請重新整理再登入。
5. 登入有效 15 分鐘，換網路可能需重登。儲存後關閉管理頁。成員離職時移除名單 ID、撤銷群組與 Cloudflare 權限，若曾共用密碼就換新。

**後台與客服權限分開。** 可另設 SUPPORT_STAFF_IDS 限制哪些帳號能從話題回覆、編輯及同步釘選。管理指令及操作按鈕另需群組管理員身分。空白時沿用群組的原有模式，普通成員也能回覆。兩個名單都不會隱藏群組內容。請勿使用匿名管理員發送客服訊息。名單拼錯會拒絕操作，請回 Cloudflare 修正。

## 忘記密碼、無法登入或收不到驗證碼

- **忘記密碼**　在同一個 Worker 的「設定 → 變數與密鑰」編輯 ADMIN_KEY，選 Secret，使用密碼管理器產生至少 20 字元的隨機值並部署。程式最低要求 12 字元。同步更新自己保管的本機設定，僅改 .dev.vars 不會更新線上。不要改 BOT_TOKEN 來重設密碼。
- **錯誤次數太多**　同一來源達 5 次未完成的驗證會被暫時鎖定。等頁面倒數歸零，最長約 15 分鐘。先確認自動填入的密碼正確。更新密碼不會提前解除 IP 鎖定。
- **無法取得第二步驗證碼**　私訊正確的 Bot，確認 Webhook 已啟用、數字 ID 正確。若已中斷 Webhook、手機遺失或名單設錯，由 Cloudflare 擁有者先更換管理密碼，修正名單。確有必要時才暫時移除 SETUP_ADMIN_IDS 並部署，重新連線後立即恢復名單，再從新視窗確認。沒有 Cloudflare 存取權請找帳號擁有者，不要在聊天中貼任何密鑰。

## 重設與暫停

**只重設設定**　在 /setup 底部展開「維護與停用」，按「載入預設值」。先核對群組 ID、時區及驗證模式。尚未儲存時可重新整理放棄。儲存後清除共用及四語文案、營業時間和 Turnstile 金鑰，預設回到圖案驗證。先前的備註、信任、封鎖、群組話題、後台密碼及名單都保留。若原本在 Worker 環境變數另設預設值，也要核對。

**暫停**　先確認有 Cloudflare 管理權限，再按「中斷 Webhook」並確認。此時無法用 /admin 取得新碼。保留後台頁面，若要恢復，在登入有效期間按「儲存並啟用」。可能有排隊中的更新送達。切回 Bot 私訊確認收發。

## 永久刪除專案

**無法復原的操作請逐項核對。不要用 /clear 代替整個專案的刪除。**

1. 停止自動部署。記下 Worker 名稱、綁定 SUPPORT_KV 對應的命名空間、USER_STATE 對應的 UserState、網址及專用資源。確認沒有其他 Bot 共用。只保留有必要且獲准保留的資料。
2. 在設定頁中斷 Webhook。若已移交其他 Worker，請勿再從舊版按儲存。移除 Bot 的群組管理權與成員資格。
3. 打開 Cloudflare → Workers & Pages → 該 Worker → 設定，找到刪除 Worker 的操作。核對名稱與警告再確認。若有其他服務依賴，先解除依賴，不要強制刪除。檢查專案的 Durable Objects 命名空間是否仍存在。仍存在時依官方類別移除流程處理，移除 UserState 會永久刪除其所有客戶狀態和備註。
4. 到 Cloudflare 的 Workers KV，以先前記錄的命名空間 ID 核對，僅刪除此專案專用的空間。解除綁定不等於刪除資料。按實際使用情況移除專用的 Turnstile Widget、網域路由、DNS、部署權杖及授權。
5. 若要保留 Telegram Bot 再利用，到官方 @BotFather 撤銷舊 Token。若決定永久刪除 Bot，使用 /deletebot，核對帳號並確認。Telegram 群組、客人的聊天紀錄與備份仍需另行管理。
6. 若有自己的 GitHub 副本，先停用 Pages 和 Actions，移除部署密鑰。確定不留原始碼才到該副本 Settings → General → Danger Zone 刪除。依資料保留規則清理本機 .dev.vars、匯出檔、截圖和備份。
7. 最後確認舊網址已無設定頁、無 Webhook 指回舊服務、專用資源已移除，其他專案仍正常。

## 官方文件

- [Cloudflare Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Cloudflare Workers KV 命名空間](https://developers.cloudflare.com/kv/reference/kv-commands/)
- [Cloudflare Durable Objects 遷移與類別刪除](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Telegram Bot API：Webhook](https://core.telegram.org/bots/api#deletewebhook) 與 [BotFather](https://core.telegram.org/bots/features#botfather)
