# Security policy ／ 安全政策

**Please do not report security problems in a public issue.**
Open the **Security** tab of this repository and choose **Report a vulnerability**. Only the maintainers can see the report. Describe the steps to reproduce it and what could happen. Never include real bot tokens, passwords or customer data.

Only the latest version receives fixes.

---

**安全問題請不要公開發 Issue。**
請到本專案的 **Security** 分頁，按 **Report a vulnerability** 私下回報，只有維護者看得到。請說明重現步驟和可能的影響，不要附上真實的 Bot Token、密碼或客人資料。

只有最新版本會收到修正。

## If a secret leaks ／ 金鑰外流時

- `BOT_TOKEN`: send `/revoke` to @BotFather, update the secret on Cloudflare, then press “Save and activate” on the settings page. ／ 向 @BotFather 傳送 `/revoke`，更新 Cloudflare 的 Secret，再到設定網頁按「儲存並啟用」。
- `ADMIN_KEY`: replace the secret on Cloudflare, then check the support group ID on the settings page. ／ 在 Cloudflare 更換 Secret，再到設定網頁檢查客服群組 ID。
