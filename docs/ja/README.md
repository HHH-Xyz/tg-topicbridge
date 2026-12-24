<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/topicbridge-dark.svg">
  <img src="../../docs/assets/topicbridge-light.svg" alt="TopicBridge" width="100%">
</picture>

**お客様ごとに Telegram のトピックを作り、チームで返信できます。**

<a href="../../README.md">繁體中文</a> · <a href="../zh-CN/README.md">简体中文</a> · <a href="../en/README.md">English</a> · <b>日本語</b>

[![License: MIT](https://img.shields.io/badge/License-MIT-0b6aa6.svg)](../../LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f6821f?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

[機能](#features) · [デプロイ](#deploy) · [コマンド](#commands) · [設定](#settings) · [よくある質問](#faq) · [セキュリティと復旧](operations.md)

**[体験デモと図解ガイド](https://hhh-xyz.github.io/tg-topicbridge/ja/)**

</div>

お客様が Bot にメッセージを送ると、サポート用グループに専用のトピックができます。トピックで返信すると、お客様の個人チャットに届きます。誰が返信したかや、グループの存在はお客様には見えません。

![左がお客様の個人チャット、右がサポート用グループのトピック](demo.png)

<a id="features"></a>

## 機能

| 機能 | できること |
| --- | --- |
| **双方向のやり取り** | テキスト、画像、動画、ファイルに対応。返信、編集、ピン留めを同期し、アルバムはまとめて転送 |
| **チームで対応** | 社内メモ、ユーザー情報、対応終了、信頼済みユーザー、統計 |
| **迷惑メッセージ対策** | 絵をタップする確認、または Cloudflare Turnstile。ブロックと送信数の制限も搭載 |
| **自動再送とエラー通知** | 送信制限や中断があっても自動で再送し、重複した通知は一度だけ処理します。削除されたトピックは作り直します。最終的に送れない場合は理由を表示します。確認前のメッセージは、確認後に最初の 5 件まで転送します |
| **誤送信を防ぐ** | `/` で始まる内容はお客様に届きません。間違えたら編集するか、`/del` で両側から取り消せます |
| **営業時間** | 営業時間外は自動で返信 |
| **4 つの言語** | 繁体字中国語、簡体字中国語、英語、日本語。お客様の Telegram の言語に合わせて自動で切り替え |
| **Web で設定** | グループ、店名、あいさつ文、営業時間を Web ページで変更でき、コードの編集は不要 |
| **2 段階ログイン（任意）** | パスワードの後、指定した Telegram アカウントで使い捨てコードを取得します。複数人を登録でき、返信できる担当者も制限できます |

<a id="deploy"></a>

## デプロイ

> [!IMPORTANT]
> 標準ではグループの全員がお客様に返信できます。非公開グループを作成し、担当者だけを招待してください。[担当者リスト](operations.md)で返信できる人を制限することもできます。

### 準備するもの

1. Telegram、[GitHub](https://github.com/signup)、[Cloudflare](https://dash.cloudflare.com/sign-up) のアカウント（すべて無料）
2. [@BotFather](https://t.me/BotFather) に `/newbot` と送って Bot を作り、**Bot Token** を控える
3. Telegram グループを作り、グループの設定で**トピック**を有効にする
4. Bot をグループに追加して管理者にし、**トピックの管理、メッセージの削除、メッセージのピン留め**を許可する

### デプロイ方法を選ぶ

| 方法 | こんな方に | パソコン |
| --- | --- | --- |
| ワンクリック（おすすめ） | 初めての方、すぐに使いたい方 | 不要 |
| Fork して Cloudflare と接続 | GitHub のボタンで更新したい方 | 不要 |
| コマンドライン | 開発者、コードを変更したい方 | 必要 |

<details open>
<summary><b>ワンクリック（おすすめ）</b></summary>

1. 下のボタンを押し、Cloudflare にログインして GitHub と接続します。
2. 2 つの値を入力します。`BOT_TOKEN` は先ほどの Bot Token、`ADMIN_KEY` は自分で決める **12 文字以上**の管理パスワードです。ほかの項目はそのままで構いません。
3. デプロイを押して数分待ちます。
4. Bot のアドレス（`https://….workers.dev`）を開き、[最後の手順](#last)に進みます。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HHH-Xyz/tg-topicbridge)

</details>

<details>
<summary><b>Fork して Cloudflare と接続</b></summary>

1. このリポジトリを Fork します。
2. Cloudflare の **Storage & Databases → KV** で KV を作り、ID をコピーします。
3. Fork したリポジトリの `wrangler.jsonc` を編集し、`id` に並んだ 0 をその ID に置き換えます。
4. **Workers & Pages** でアプリケーションを作り、Git と接続して自分のリポジトリを選び、デプロイします。Worker の名前は `wrangler.jsonc` の `name` と同じにしてください。
5. Worker の **Settings → Variables and Secrets** で、`BOT_TOKEN` と `ADMIN_KEY`（12 文字以上）の 2 つを Secret として追加し、デプロイします。
6. Worker のアドレスを開き、[最後の手順](#last)に進みます。

</details>

<details>
<summary><b>コマンドライン</b></summary>

Node.js 22.19.0 以降が必要です。プロジェクトをダウンロードして実行します：

```bash
npm install
npx wrangler login
npx wrangler kv namespace create SUPPORT_KV
```

表示された ID を `wrangler.jsonc` に入力し、次を **1 行ずつ**実行します。後の 2 行では、Bot Token と自分で決めた管理パスワード（12 文字以上）を貼り付けます：

```bash
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put ADMIN_KEY
```

表示されたアドレスを開き、[最後の手順](#last)に進みます。

</details>

<a id="last"></a>

### 最後の手順：Web で有効にする

1. Bot のアドレスを開き、`ADMIN_KEY` でログインします。
2. **保存して有効にする**を 1 回押し、Bot を Telegram に接続します。
3. サポート用グループで `/id` と送ると、Bot がグループの ID を返します。ページに貼り付けて、もう一度**保存して有効にする**を押します。
4. 「現在の状態」がすべて ✅ になっていることを確認します。
5. **グループの管理者ではない**アカウントから Bot にメッセージを送って試します。

<img src="setup.png" alt="設定ページ" width="360">

<a id="commands"></a>

## コマンド

### お客様のトピック内（グループの管理者のみ）

| コマンド | 内容 |
| --- | --- |
| `/help` | メニューを表示 |
| `/who` | ユーザー情報を表示 |
| `/note <内容>` `/notes` | 社内メモの追加と表示 |
| `/del` | 担当者の返信に返信する形で送り、両側から削除 |
| `/close` `/open` | 対応を終了してお客様に通知。次のメッセージで自動的に再開 |
| `/ban` `/unban` | ブロックと解除 |
| `/trust` | 信頼済みにする：確認と送信数の制限を免除。利用者カードで認証履歴を残して信頼を解除できます。 |
| `/clearverify` | もう一度確認を求め、信頼を取り消す |
| `/clear` | 確認後にトピックを削除して作り直し、お客様側の最近の返信もできる範囲で削除します。メモは残ります。60 秒以内に確認するかキャンセルしてください。 |

### 管理者から Bot への個人チャット

| コマンド | 内容 |
| --- | --- |
| `/who <UID>` `/ban <UID>` `/unban <UID>` `/trust <UID>` | ユーザーの検索、ブロック、解除、信頼 |
| `/send <UID> <内容>` | ユーザーにメッセージを送る |
| `/stats` | 統計 |
| `/cleanup` | 削除済みのトピックを整理 |

### お客様

| コマンド | 内容 |
| --- | --- |
| `/start` | 会話を始める |
| `/lang` | 言語を切り替える |
| `/myid` | 自分の Telegram の数字 ID を表示 |

### 編集と削除

| 操作 | 結果 |
| --- | --- |
| 返信を編集する | お客様側も更新 |
| `/del` を使う | 両側から削除（48 時間以内） |
| 自分でメッセージを削除する | グループからのみ消え、**お客様には表示されたまま** |
| お客様が編集する | トピックも更新 |
| お客様が削除する | トピックには残る |

30 日以内のテキスト、写真、写真のキャプションは、元のメッセージのまま更新されます。動画やファイルなどの差し替えやキャプションの削除では、新しいメッセージが届いたり元の添付ファイルが残ったりする場合があります。

<a id="settings"></a>

## 設定

`https://あなたのアドレス/setup` で変更できます。約 1 分以内に反映されます。

パスワードを 5 回間違えると 15 分間ロックされ、サポート用グループが変更されると元のグループに通知が届きます。設定ページのアドレスは公開されているため、**パスワード管理ツールで 20 文字以上のランダムなパスワードを作成**し、よくあるものや使い回しは避けてください。

パスワードを忘れた場合、2 段階ログイン、担当者リスト、初期化、一時停止、完全な削除は[管理と復旧の手引き](operations.md)をご覧ください。

<img src="password-step.svg" alt="ステップ 1：管理パスワードを入力" width="360">
<img src="second-step.svg" alt="ステップ 2：許可された Telegram アカウントでコードを取得" width="360">

| 項目 | 説明 |
| --- | --- |
| サポート用グループの ID | グループで `/id` と送ると分かります |
| 担当者側の言語 | 担当者に表示される言語。お客様の言語は自動で判別します |
| 店名 | Turnstile の確認ページに表示 |
| あいさつ文、営業時間外の返信 | 言語別の文、共通文、標準の翻訳の順に使用します。 |
| 営業時間、営業日、タイムゾーン | 例：`09:00-18:00`。日付をまたぐ設定も可能。空欄なら自動返信なし。タイムゾーンを検索するか端末の設定を使えます。 |
| 確認方法、有効日数 | 絵を選ぶ、Turnstile、確認なし。標準では無期限 |
| 1 分間のメッセージ数の上限 | お客様 1 人あたり標準 30 件 |
| Turnstile のキー | 任意。空欄なら絵を選ぶ方式を使用。取得方法は[手順の説明](https://hhh-xyz.github.io/tg-topicbridge/ja/#turnstile) |

<a id="faq"></a>

## よくある質問

<details>
<summary><b>グループに新しいトピックができない</b></summary>

設定ページの「現在の状態」で ❌ の項目が原因です。多くはトピックが無効か、Bot に「トピックの管理」権限がない場合です。

</details>

<details>
<summary><b><code>/id</code> に返事がない</b></summary>

先に設定ページで「保存して有効にする」を押してください。

</details>

<details>
<summary><b>Bot に送ると管理者メニューが表示される</b></summary>

グループの管理者がコマンドを送ると表示されます。別のアカウントで試してください。

</details>

<details>
<summary><b>返信がお客様に届かない</b></summary>

グループの「匿名の管理者」をオフにしてください。それ以外の場合は、Bot がトピックに理由を表示します。

</details>

<details>
<summary><b>管理パスワードを忘れた</b></summary>

Cloudflare の Worker の設定にある **Variables and Secrets** で `ADMIN_KEY` を設定し直してください。変更してもロックはすぐには解除されないため、カウントダウンが終わるまでお待ちください。詳しくは[手引き](operations.md)へ。

</details>

<details>
<summary><b>更新するには</b></summary>


Fork した場合は GitHub の **Sync fork** を押します。ワンクリックでは独立したコピーが作られ、このボタンはないため、自分で更新を取り込む必要があります。

</details>

<details>
<summary><b>Bot Token が漏れた</b></summary>

@BotFather に `/revoke` と送って新しいものに替え、Cloudflare の `BOT_TOKEN` を更新してから、「保存して有効にする」をもう一度押してください。

</details>

## 無料枠と制限

- Telegram では、Bot が 1 つのグループに送れるのは 1 分あたり約 20 件です。通常はこの上限に最初に達します。短時間の超過なら、待ってから自動で再送します。
- 1 日あたり約 6,000 件のメッセージ：[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) の無料枠は 1 日 100,000 行の書き込みで、1 件あたり約 15 行として計算。
- 1 日あたり約 330 人の新しいお客様：[KV](https://developers.cloudflare.com/kv/platform/pricing/) の無料枠は 1 日 1,000 回の書き込みで、1 人あたり約 3 回として計算。
- 2 つの数値は個別の試算です。認証、アルバム、再送の回数によって実際の使用量は変わります。
- 2026 年 12 月時点の試算で、負荷試験はしていません。無料枠は同じ Cloudflare アカウントの全プロジェクトで共有されます。
- 担当者リストを設定していない場合、グループの**全メンバー**がお客様に返信できます。担当者だけを招待してください。
- 自動で再送したメッセージは、後のメッセージより遅れて届くことがあります。送信直後に中断した場合、まれに 2 回届くことがあります。
- メッセージ番号の対応記録は 30 日間保存し、その後自動で削除します。それより古いメッセージでは、編集、返信、`/del` を同期できません。
- サポート用グループを変更すると、お客様が次にメッセージを送ったときに新しいグループでトピックを作ります。以前の会話は移りません。

## プライバシー

このプロジェクトはご自身で設置するもので、作者がサポートのデータを収集することはありません。

- **Telegram**：メッセージは Telegram を通じて送られ、内容はお客様のチャットとサポート用グループに残ります。
- **ご自身の Cloudflare アカウント**：Bot の設定、お客様の Telegram ID、言語、初回利用日時、確認とブロックの状態、メッセージ番号、書いたメモを保存します。確認が済むまでは、最大 5 件のメッセージ番号と送信者名も一時的に保存します。転送中のメッセージも番号と送信者名を一時的に保存し、届いた後に削除します。設定ページにログインした IP アドレスは、パスワードの推測を防ぐため最長約 15 分間保存します。

Bot がチャットの内容を別途保存することはありません。お住まいの地域の法令に従い、お客様にお知らせください。

## 開発

```bash
npm install
npm test
```

テストは手元で実行され、Telegram には接続しません。言語を追加するには `src/i18n/` を編集します。Issue と Pull Request を歓迎します。

参加方法は [CONTRIBUTING.md](../../.github/CONTRIBUTING.md)、セキュリティの問題の非公開報告は [SECURITY.md](../../.github/SECURITY.md)、更新履歴は [Releases](https://github.com/HHH-Xyz/tg-topicbridge/releases) をご覧ください。

## 免責事項

TopicBridge は現状のまま提供され、明示・黙示を問わず、いかなる保証もありません。作者および著作権者は、サービスの継続、メッセージの即時配信や送信取り消しの成功を保証しません。

運用者は、認証情報と担当者の権限を管理し、顧客データを保護するとともに、外部サービスの利用規約、利用上限、料金を確認してください。

適用法令で認められる範囲で、作者および著作権者は、本ソフトウェアの使用または使用不能に起因する損害について責任を負いません。これには、メッセージの消失や誤送信、情報漏えい、サービス停止、営業上の損失、外部サービスの料金が含まれます。

## ライセンス

[MIT](../../LICENSE) ライセンスです。第三者のデータは [src/ages.js](../../src/ages.js) をご覧ください。Telegram および Cloudflare とは関係ありません。
