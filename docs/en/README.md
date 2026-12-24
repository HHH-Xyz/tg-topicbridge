<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../docs/assets/topicbridge-dark.svg">
  <img src="../../docs/assets/topicbridge-light.svg" alt="TopicBridge" width="100%">
</picture>

**One Telegram topic per customer. Anyone on your support team can pick up the conversation.**

<a href="../../README.md">繁體中文</a> · <a href="../zh-CN/README.md">简体中文</a> · <b>English</b> · <a href="../ja/README.md">日本語</a>

[![License: MIT](https://img.shields.io/badge/License-MIT-0b6aa6.svg)](../../LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-f6821f?logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)

[Features](#features) · [Deploy](#deploy) · [Commands](#commands) · [Settings](#settings) · [FAQ](#faq) · [Security & recovery](operations.md)

**[Interactive demo and setup guide](https://hhh-xyz.github.io/tg-topicbridge/en/)**

</div>

When a customer messages your bot, a topic for them appears in your support group. You reply in the topic and they get the answer in their private chat. They never see who replied, or the group itself.

![The customer’s private chat on the left, the support group’s topic on the right](demo.png)

<a id="features"></a>

## Features

| Feature | How it works |
| --- | --- |
| **Two-way chat** | Text, pictures, video and files. Replies, edits and pins stay in sync, and albums arrive as one group |
| **Teamwork** | Internal notes, user cards, ending chats, trusted users and statistics |
| **Spam protection** | Customers pass a tap-the-picture check, or Cloudflare Turnstile if you prefer. Blocking and rate limits are built in |
| **Recovery and alerts** | messages held up by rate limits or interruptions are sent again automatically, and duplicate updates are handled once. Deleted topics are recreated. You are told why if delivery finally fails. Up to 5 messages sent before verification are passed on afterwards |
| **Fewer slips** | Anything starting with `/` stays internal. Fix a mistake by editing, or take it back on both sides with `/del` |
| **Business hours** | Automatic replies when you are closed |
| **Four languages** | Traditional Chinese, Simplified Chinese, English and Japanese, chosen from each customer’s Telegram language |
| **Web settings** | Change the group, shop name, welcome message and hours on a web page, without touching code |
| **Optional two-step sign-in** | after the password, approved Telegram accounts get a single-use code. You can also limit which staff may reply |

<a id="deploy"></a>

## Deploy

> [!IMPORTANT]
> By default every group member can reply to customers. Create a private group and invite only support staff. You can also set a [staff list](operations.md) to limit who can reply.

### Before you start

1. Free [GitHub](https://github.com/signup), [Cloudflare](https://dash.cloudflare.com/sign-up) and Telegram accounts
2. Send `/newbot` to [@BotFather](https://t.me/BotFather) and keep the **bot token**
3. Create a Telegram group and turn on **Topics** in the group settings
4. Add the bot to the group as an admin who can **manage topics, delete messages and pin messages**

### Choose how to deploy

| Method | Good for | Computer needed |
| --- | --- | --- |
| One click (recommended) | First-time users who want the quickest route | No |
| Fork and connect Cloudflare | Updating later with one click on GitHub | No |
| Command line | Developers, or changing the code | Yes |

<details open>
<summary><b>One click (recommended)</b></summary>

1. Press the button below, sign in to Cloudflare and connect GitHub.
2. Fill in two values. `BOT_TOKEN` is your bot token. `ADMIN_KEY` is a password you make up, **at least 12 characters** long. Leave the rest as it is.
3. Press deploy and wait a few minutes.
4. Open your bot’s address (`https://….workers.dev`) and do the [last step](#last).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HHH-Xyz/tg-topicbridge)

</details>

<details>
<summary><b>Fork and connect Cloudflare</b></summary>

1. Fork this repository.
2. In the Cloudflare dashboard, open **Storage & Databases → KV**, create a namespace and copy its ID.
3. In your fork, edit `wrangler.jsonc` and replace the row of zeros in `id` with that ID.
4. In **Workers & Pages**, create an application, connect Git, pick your fork and deploy. The Worker name must match `name` in `wrangler.jsonc`.
5. In the Worker’s **Settings → Variables and Secrets**, add two secrets: `BOT_TOKEN` and `ADMIN_KEY` (at least 12 characters). Then deploy.
6. Open the Worker’s address and do the [last step](#last).

</details>

<details>
<summary><b>Command line</b></summary>

You need Node.js 22.19.0 or later. Download the project, then run:

```bash
npm install
npx wrangler login
npx wrangler kv namespace create SUPPORT_KV
```

Put the ID it prints into `wrangler.jsonc`. Then run these **one line at a time**. The last two ask you to paste the bot token and a password you make up (at least 12 characters):

```bash
npx wrangler deploy
npx wrangler secret put BOT_TOKEN
npx wrangler secret put ADMIN_KEY
```

Open the address it prints and do the [last step](#last).

</details>

<a id="last"></a>

### Last step: activate it on the web

1. Open your bot’s address and sign in with your `ADMIN_KEY`.
2. Press **Save and activate** once to connect the bot to Telegram.
3. Send `/id` in your support group. The bot replies with the group ID. Paste it into the page and press **Save and activate** again.
4. Check that every line under “Status” shows ✅.
5. Message the bot from an account that is **not a group admin** to test it.

<img src="setup.png" alt="Settings page" width="360">

<a id="commands"></a>

## Commands

### In a customer’s topic (group admins only)

| Command | What it does |
| --- | --- |
| `/help` | Show the menu |
| `/who` | Show user information |
| `/note <text>` `/notes` | Add or show internal notes |
| `/del` | Send as a reply to a staff message to delete it on both sides |
| `/close` `/open` | End the chat and tell the customer. It reopens when they write again |
| `/ban` `/unban` | Block or unblock |
| `/trust` | Trust the user: no check and no rate limit. Remove trust from the user card without resetting verification. |
| `/clearverify` | Require verification again and remove trust |
| `/clear` | After you confirm, delete and recreate the topic, and remove recent replies from the customer’s chat where possible. Notes are kept. Confirm within 60 seconds or cancel. |

### Admins, in a private chat with the bot

| Command | What it does |
| --- | --- |
| `/who <UID>` `/ban <UID>` `/unban <UID>` `/trust <UID>` | Look up, block, unblock or trust a user |
| `/send <UID> <text>` | Send a message to a user |
| `/stats` | Statistics |
| `/cleanup` | Clean up deleted topics |

### Customers

| Command | What it does |
| --- | --- |
| `/start` | Start a chat |
| `/lang` | Change language |
| `/myid` | Show your numeric Telegram ID |

### Editing and deleting

| Action | Result |
| --- | --- |
| You edit a reply | It updates for the customer |
| You use `/del` | It is deleted on both sides (within 48 hours) |
| You delete a message yourself | It only disappears from the group. **The customer still sees it** |
| The customer edits a message | It updates in the topic |
| The customer deletes a message | It stays in the topic |

Text, photos and photo captions update in place for 30 days. For videos, files and other media, replacing the attachment or clearing the caption may send a new message or leave the original in place.

<a id="settings"></a>

## Settings

Open `https://your-address/setup`. Changes apply within about a minute.

Five wrong passwords lock the visitor out for 15 minutes, and your old group is told if the support group changes. The address is public, so **use a random password of 20 or more characters from a password manager**, not a common or reused one.

For lost passwords, two-step sign-in, staff lists, resetting, pausing and full removal, see the [administration guide](operations.md).

<img src="password-step.svg" alt="Step 1: Enter the admin password" width="360">
<img src="second-step.svg" alt="Step 2: Get a one-time code from an approved Telegram account" width="360">

| Setting | Details |
| --- | --- |
| Support group ID | Send `/id` in the group to get it |
| Language for your team | What your team sees. Customers’ languages are detected |
| Shop name | Shown on the Turnstile page |
| Welcome message, reply outside business hours | Language-specific text takes priority over shared text, then the built-in translation. |
| Opening hours, open days, time zone | For example `09:00-18:00`. Hours may cross midnight. Leave empty for no automatic reply. Search for a zone or use the device time zone. |
| Verification method and duration | Picture check, Turnstile or none. Lasts forever by default |
| Messages per minute | 30 per customer by default |
| Turnstile keys | Optional. Leave empty to use the picture check. See the [step-by-step guide](https://hhh-xyz.github.io/tg-topicbridge/en/#turnstile) |

<a id="faq"></a>

## FAQ

<details>
<summary><b>No new topic appears in the group</b></summary>

Look at “Status” on the settings page. Anything marked ❌ is the cause. Usually Topics is off, or the bot may not manage topics.

</details>

<details>
<summary><b><code>/id</code> gets no answer</b></summary>

Press “Save and activate” on the settings page first.

</details>

<details>
<summary><b>I see an admin menu when I message the bot</b></summary>

Group admins get the admin menu when they send commands. Test with another account.

</details>

<details>
<summary><b>The customer did not get my reply</b></summary>

Turn off “Remain anonymous” for group admins. In other cases the bot explains the reason in the topic.

</details>

<details>
<summary><b>I forgot the admin password</b></summary>

Set `ADMIN_KEY` again under **Variables and Secrets** in the Worker’s settings on Cloudflare. A new password does not lift a lockout, so wait for the countdown. See the [guide](operations.md).

</details>

<details>
<summary><b>How do I update?</b></summary>


If you forked, press **Sync fork** on GitHub. One-click deployment makes a separate copy without that button, so you need to merge updates yourself.

</details>

<details>
<summary><b>My bot token leaked</b></summary>

Send `/revoke` to @BotFather for a new one, update `BOT_TOKEN` on Cloudflare, then press “Save and activate” again.

</details>

## Free plan and limits

- Telegram lets a bot send about 20 messages a minute to one group. You will usually reach this limit first. Short bursts wait and are sent again.
- About 6,000 messages a day: [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) include 100,000 free rows written a day, at about 15 per message.
- About 330 new customers a day: [KV](https://developers.cloudflare.com/kv/platform/pricing/) includes 1,000 free writes a day, at about 3 per customer.
- The two estimates are independent. Verification, albums and retries affect actual usage.
- These are December 2026 estimates, not load tests. All projects in one Cloudflare account share the free allowance.
- Without a staff list, **every member** of the group can reply to customers, so only invite your team.
- Messages sent again automatically may arrive after newer ones. In rare cases, a message interrupted right after sending may appear twice.
- The records that link message numbers are kept for 30 days and then deleted automatically. Older messages no longer sync edits, replies or `/del`.
- If you change the support group, each customer gets a new topic there when they next write. Old conversations are not moved.

## Privacy

You host this project yourself. Its authors do not collect your support data.

- **Telegram** carries the messages. Their contents stay in the customer’s chat and in your support group.
- **Your Cloudflare account** stores the bot settings, customers’ Telegram IDs, language, first contact, verification and block status, message numbers, and the notes you write. Before a customer is verified, it also holds the numbers of up to 5 messages and the sender’s name. The same details are held for messages in transit and deleted once they are delivered. IP addresses that sign in to the settings page are kept for up to about 15 minutes to stop password guessing.

The bot does not store chat contents separately. Tell your customers as your local law requires.

## Development

```bash
npm install
npm test
```

Tests run locally and never contact Telegram. To add a language, edit `src/i18n/`. Issues and pull requests are welcome.

See [CONTRIBUTING.md](../../.github/CONTRIBUTING.md) to take part, [SECURITY.md](../../.github/SECURITY.md) to report a security problem privately, and [Releases](https://github.com/HHH-Xyz/tg-topicbridge/releases) for version history.

## Disclaimer

TopicBridge is provided as is, without express or implied warranties. The authors and copyright holders do not guarantee uninterrupted service, timely delivery or successful message deletion.

Operators are responsible for securing credentials, managing staff access, protecting customer data and reviewing third-party terms, quotas and charges.

To the extent permitted by applicable law, the authors and copyright holders are not liable for losses arising from the use of or inability to use this software, including lost or misdirected messages, data breaches, outages, business losses and third-party charges.

## License

[MIT](../../LICENSE). See [src/ages.js](../../src/ages.js) for third-party data. This project is not affiliated with Telegram or Cloudflare.
