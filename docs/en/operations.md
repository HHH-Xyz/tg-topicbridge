# Administration and recovery

Check the Cloudflare account, Worker and bot before changing anything. Keep production and test bots separate. Each Telegram bot can point to only one webhook.

## Protect customer conversations

Use a private forum. Everyone with access to a topic can see messages, attachments and internal notes. Review members and invite links. Never request passwords, payment card details or login codes. A suitable welcome message is “Our team receives your messages and attachments. Please share only what we need to resolve your issue.”

The bridge keeps no separate message body archive. Telegram retains chat history. Notes include full text. Message mappings last 30 days and update IDs last 24 hours. Up to five pending messages are tracked by ID and sender for 30 minutes from the first. After verification, resend overflow or missing items only after checking delivery. Send /start for a fresh challenge.

## Add Telegram as a second step

1. Finish setup and connect the webhook first. Have each owner send /myid privately to the bot. Use numeric user IDs, not usernames, group IDs or the bot ID.
2. In Cloudflare, open Workers & Pages, select the correct Worker and open Settings → Variables and Secrets. Add SETUP_ADMIN_IDS as a secret. Enter one ID or multiple IDs separated by commas. Deploy and keep Cloudflare open while testing in a separate browser.
3. Enter the management password first. At step two, privately send /admin from an approved account and paste the entire code into your own setup page. Both the challenge and code expire after five minutes. Only the latest code per account works. Access lasts 15 minutes and changing networks may require signing in again.
4. Optionally set SUPPORT_STAFF_IDS separately. Only listed staff may relay replies, edits and pins. Commands and buttons also require group administrator status. Without this list ordinary members can reply. Neither list hides group messages. Disable anonymous administration. Remove departing staff from both lists and the group, revoke Cloudflare access and rotate shared passwords.

## Recover access

- Forgot the password? Replace ADMIN_KEY in the same Worker's Variables and Secrets and deploy. Generate a unique random value of 20 or more characters with a password manager. Update your local copy too. Editing .dev.vars alone does not change production. Keep BOT_TOKEN unchanged.
- Locked out? After five unsuccessful attempts from the same source, wait for the countdown, up to 15 minutes. Resetting the password does not lift the lock.
- Lost your phone or paused the webhook? Ask the Cloudflare owner to rotate the password and correct the list. Only if necessary, temporarily remove SETUP_ADMIN_IDS, deploy, reconnect the webhook, restore the list immediately and test from another window.

## Reset settings or pause service

In /setup open Maintenance. Load defaults to preview changes. Check the group ID before saving. Reload to discard. Saving clears custom text, business hours and Turnstile keys. The current group ID, notes, account lists and trust status remain. Check any deployment-level defaults. /clear affects one topic and can permanently remove replies. It does not reset settings.

To pause, check Cloudflare access first. Select Disconnect webhook and confirm. /admin codes will be unavailable. Save and activate to resume before your session ends. Queued messages may arrive. Verify delivery with a test message.

## Permanently remove a project

1. Stop automated deployments. Identify the Worker, SUPPORT_KV namespace ID, UserState namespace, routes and dedicated resources. Do not remove shared resources. Retain only authorized records.
2. Disconnect the webhook. Remove the bot from the group. If another Worker has taken over, do not activate the old one.
3. In Workers & Pages open the selected Worker's Settings. Review the delete action and dependencies before confirming. Never force deletion across dependencies. Verify whether the Durable Objects namespace remains. If necessary follow the official class deletion guide. Removing the class permanently erases its state and notes.
4. Under Workers KV verify the namespace ID and delete only the dedicated namespace. Removing a binding does not erase storage. Remove dedicated Turnstile widgets, DNS, routes, deployment tokens and integrations.
5. To reuse the bot, rotate its token in @BotFather. For permanent removal use /deletebot and verify the bot before confirming. Telegram chat history and backups are separate.
6. For your own repository, disable Pages and Actions and remove secrets. Only if you also intend to delete the source, use Settings → General → Danger Zone for that copy. Review local .dev.vars files, screenshots, exports and backups.
7. Verify the old setup page is gone, the webhook no longer points there and other projects still work.

## Official references

- [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Cloudflare Workers KV namespaces](https://developers.cloudflare.com/kv/reference/kv-commands/)
- [Cloudflare Durable Objects migrations and class deletion](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Telegram Bot API: deleteWebhook](https://core.telegram.org/bots/api#deletewebhook) and [BotFather](https://core.telegram.org/bots/features#botfather)
