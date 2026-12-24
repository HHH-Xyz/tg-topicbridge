# Contributing ／ 參與開發

You need Node.js 22.19.0 or later. ／ 需要 Node.js 22.19.0 以上。

```bash
npm install
npm test
npm run format
```

- Add a test for each behaviour you change. Tests run locally and never contact Telegram. ／ 改動行為時請補上測試。測試在本機執行，不會連到 Telegram。
- **Translations**: each language has one file in `src/i18n/`. Copy one, translate every entry, and add it to `src/i18n/index.js`. The tests report anything missing. Its README and guide go in `docs/<language>/`. ／ **翻譯**：每種語言在 `src/i18n/` 有一個檔案。複製一份並翻譯每一項，再加到 `src/i18n/index.js`，測試會指出漏掉的部分。README 和教學放在 `docs/<語言>/`。
- Never commit bot tokens, passwords or customer data. ／ 不要提交 Bot Token、密碼或客人資料。
- Report security problems privately. See [SECURITY.md](SECURITY.md). ／ 安全問題請私下回報。
