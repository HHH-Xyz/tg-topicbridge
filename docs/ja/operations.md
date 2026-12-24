# 管理と復旧の手引き

作業前に Cloudflare アカウント、Worker、Bot を照合します。テストと本番では別の Bot を使います。Bot ごとに設定できる Webhook は一つです。

## お客様の情報を守る

非公開グループを使用し、参加者と招待リンクを定期的に確認します。参加者にはメッセージ、添付ファイル、内部メモが見える場合があります。「お問い合わせと添付ファイルは担当者に転送されます。パスワード、認証コード、カード番号は送らないでください」と案内します。

Telegram には履歴が残ります。Bot は本文を別途保存しませんが、メモは全文を保存します。メッセージの対応表は30日間、更新 ID は24時間保持します。認証前は最大5件の番号と送信者情報を最初の送信から30分間保留します。認証後に超過分や未達分を確認して再送してください。新しい認証には /start を使います。

## Telegram による二段階認証

1. Webhook 接続後、管理者が各自 Bot に /myid を直接送信します。グループや Bot の ID、ユーザー名ではなく本人の数字の ID を使用します。
2. Cloudflare の Workers & Pages で対象を選び、設定 → 変数とシークレットに SETUP_ADMIN_IDS をシークレットとして追加します。複数人なら半角カンマで区切り、デプロイします。Cloudflare は開いたまま別のウィンドウで試します。
3. 最初に管理パスワードを入力します。次に指定アカウントで Bot に /admin を直接送信し、コード全体を自分の設定ページに貼り付けます。最初の手続きと最新のコードは各5分間有効です。ログインは15分間有効で、ネットワークの変更時は再ログインが必要な場合があります。
4. 返信担当者は SUPPORT_STAFF_IDS で別に指定できます。設定すると転送・編集・固定は名簿内に限定され、管理操作にはグループ管理者権限も必要です。未設定では一般メンバーも返信できます。どちらの名簿でもグループの履歴は隠せません。匿名管理者はオフにし、退職者の権限はすべて解除します。

## ログインできない場合

- パスワードを忘れたら、対象 Worker の設定で ADMIN_KEY を20文字以上のランダムな値に変更し、デプロイします。ローカルの .dev.vars だけを変更しても反映されません。BOT_TOKEN は変更しません。
- 同じ接続元で5回失敗した場合は最大15分待ちます。パスワードを変えても残り時間は変わりません。
- 端末紛失や Webhook 停止時は Cloudflare 所有者がパスワードを変更し名簿を修正します。必要な場合だけ SETUP_ADMIN_IDS を一時的に外してデプロイし、再接続後すぐに名簿を戻して別画面で確認します。

## 設定の初期化と一時停止

/setup の「保守と停止」で初期値を読み込みます。グループ ID を確認して保存すると、独自の文、営業時間、Turnstile キーが消えます。保存前なら再読み込みで破棄できます。メモ、権限、信頼状態は残ります。環境変数の初期値も確認します。/clear は一つのトピックを作り直す操作です。

停止前に Cloudflare の管理権限を確認し「Webhook を解除」を選択します。停止中は /admin を使えません。ログイン中に保存して有効化すると再開します。保留中の通知が届くことがあります。

## プロジェクトを完全に削除する

1. 自動デプロイを停止し、Worker、SUPPORT_KV の名前空間 ID、UserState、ルートを照合します。共有リソースは削除しません。必要で許可された記録のみ保管します。
2. Webhook を解除し Bot をグループから外します。移行後は古い Worker を再有効化しないでください。
3. Workers & Pages で対象 Worker の設定を開き、削除対象と依存関係を確認して削除します。強制削除は避けます。Durable Objects 名前空間の残存を確認し、必要なら公式手順でクラスを削除します。状態とメモは復元できません。
4. Workers KV で専用の名前空間 ID を照合し削除します。バインディング解除だけではデータは残ります。専用の Turnstile、DNS、ルート、トークン、連携も整理します。
5. 再利用する場合は @BotFather でトークンを更新します。完全に削除する場合は /deletebot で対象を確認します。Telegram の履歴とバックアップは別途管理します。
6. 自分のリポジトリの Pages と Actions を止め、シークレットを削除します。ソースも不要なら Settings → General → Danger Zone で対象を確認します。ローカルの .dev.vars、画像、バックアップも確認します。
7. 設定ページと旧接続が消え、他のプロジェクトが正常に動くことを確認します。

## 公式ドキュメント

- [Cloudflare Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Cloudflare Workers KV 名前空間](https://developers.cloudflare.com/kv/reference/kv-commands/)
- [Cloudflare Durable Objects の移行とクラス削除](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Telegram Bot API：Webhook](https://core.telegram.org/bots/api#deletewebhook) と [BotFather](https://core.telegram.org/bots/features#botfather)
