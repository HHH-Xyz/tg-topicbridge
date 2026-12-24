import { t } from './i18n/index.js';
import { formatTime, userInfo } from './info.js';
import { openTopic, setClosed, TOPIC_GONE } from './relay.js';
import { displayName, fetchName, isAdmin, sendText, tg } from './telegram.js';
import { forgetThread, uidByThread, userState } from './user-state.js';

const CLEANUP_BATCH = 30; // 免費方案每次執行最多 50 個對外請求

/** 話題內的指令，選單與 /help 共用。args 只用在 /help 的說明。 */
const TOPIC_COMMANDS = [
	['help', 'cmdHelp'],
	['who', 'cmdWho'],
	['note', 'cmdNote', ' <…>'],
	['notes', 'cmdNotes'],
	['del', 'cmdDel'],
	['close', 'cmdClose'],
	['open', 'cmdOpen'],
	['ban', 'cmdBan'],
	['unban', 'cmdUnban'],
	['trust', 'cmdTrust'],
	['clearverify', 'cmdClearverify'],
	['clear', 'cmdClear'],
];

export const topicCommandMenu = (lang) => TOPIC_COMMANDS.map(([command, key]) => ({ command, description: t(lang, key) }));

async function listKeys(env, prefix) {
	const names = [];
	let cursor;
	do {
		const page = await env.SUPPORT_KV.list({ prefix, cursor });
		names.push(...page.keys.map((k) => k.name));
		cursor = page.list_complete ? undefined : page.cursor;
	} while (cursor);
	return names;
}

const say = (env, target, key, vars) => sendText(env, target, t(env.DEFAULT_LANG, key, vars));

/** 指令與按鈕共用的動作。target 是結果要送到哪裡。 */
const actions = {
	async who(env, target, uid) {
		const { text, markup } = await userInfo(env, uid);
		await sendText(env, { ...target, link_preview_options: { is_disabled: true } }, text, markup);
	},
	async ban(env, target, uid) {
		await userState(env, uid).setBanned(uid, true);
		await say(env, target, 'didBan', { uid });
	},
	async unban(env, target, uid) {
		await userState(env, uid).setBanned(uid, false);
		await say(env, target, 'didUnban', { uid });
	},
	async trust(env, target, uid) {
		await userState(env, uid).setTrusted(uid);
		await say(env, target, 'didTrust', { uid });
	},
	async untrust(env, target, uid) {
		await userState(env, uid).setTrusted(uid, false);
		await say(env, target, 'didUntrust', { uid });
	},
	async clearverify(env, target, uid) {
		await userState(env, uid).setVerified(uid, false);
		await say(env, target, 'didClearverify', { uid });
	},
	async close(env, target, uid) {
		const { closed, lang } = await userState(env, uid).getState(uid);
		if (!closed) await sendText(env, { chat_id: Number(uid) }, t(lang || env.DEFAULT_LANG, 'closed'));
		await say(env, target, 'didClose');
		await setClosed(env, uid, true);
	},
	async open(env, target, uid) {
		await setClosed(env, uid, false);
		await say(env, target, 'didOpen');
	},
	async notes(env, target, uid, page = 0) {
		const { notes, total, pages, current } = await userState(env, uid).getNotes(uid, page);
		if (!notes.length) return say(env, target, 'notesEmpty');
		const lines = notes.map((n) => `#${n.id} [${formatTime(env, n.ts)}] ${n.author}: ${n.text}`);
		const nav = [];
		if (current > 0) nav.push({ text: '◀ ' + current, callback_data: `page:${uid}:${current - 1}` });
		if (current + 1 < pages) nav.push({ text: current + 2 + ' ▶', callback_data: `page:${uid}:${current + 1}` });
		const remove = notes.map((n) => ({ text: '🗑 #' + n.id, callback_data: `remove:${uid}:${n.id}` }));
		const title = t(env.DEFAULT_LANG, 'notesTitle', { n: total });
		await sendText(env, target, `${title} · ${current + 1}/${pages}\n\n${lines.join('\n')}`, {
			inline_keyboard: nav.length ? [nav, remove] : [remove],
		});
	},
	async stats(env, target) {
		const [topics, bans, verified] = await Promise.all([`topic:${env.SUPPORT_CHAT_ID}:`, 'ban:', 'verify:'].map((p) => listKeys(env, p)));
		await say(env, target, 'stats', { topics: topics.length, bans: bans.length, verified: verified.length });
	},
	/** 分批檢查話題是否還在。不帶任何修改的 editForumTopic 不會留下痕跡。 */
	async cleanup(env, target, from) {
		const offset = Number(from) || 0;
		const prefix = `topic:${env.SUPPORT_CHAT_ID}:`;
		const all = await listKeys(env, prefix);
		const batch = all.slice(offset, offset + CLEANUP_BATCH);
		let removed = 0;
		for (const name of batch) {
			const threadId = Number(await env.SUPPORT_KV.get(name));
			const r = await tg(env, 'editForumTopic', { chat_id: Number(env.SUPPORT_CHAT_ID), message_thread_id: threadId });
			if (r.ok || !TOPIC_GONE.test(r.description)) continue;
			const uid = name.slice(prefix.length);
			await userState(env, uid).dropTopic(uid, env.SUPPORT_CHAT_ID, threadId);
			removed++;
		}
		const done = offset + batch.length;
		const lang = env.DEFAULT_LANG;
		// 已清理的會從清單消失，下一批的起點要往前移
		const more = done < all.length && { inline_keyboard: [[{ text: t(lang, 'btnMore'), callback_data: `cleanup:${done - removed}` }]] };
		await sendText(env, target, t(lang, 'cleanup', { done, total: all.length, removed }), more || undefined);
	},
};

/** 先建好新 Topic 再刪舊的，中途失敗也不會讓客人失去通道。 */
async function clearTopic(env, thread, uid) {
	const chat_id = Number(env.SUPPORT_CHAT_ID);
	const topic = await openTopic(env, uid, (await fetchName(env, uid)) || 'User', thread);
	if (!topic.ok) return say(env, { chat_id, message_thread_id: thread }, 'clearFailed', { reason: topic.description });
	let incomplete = false;
	const ids = await userState(env, uid).takeThreadMessages(env.SUPPORT_CHAT_ID, thread);
	for (let i = 0; i < ids.length; i += 100) {
		const result = await tg(env, 'deleteMessages', { chat_id: Number(uid), message_ids: ids.slice(i, i + 100) });
		if (!result.ok) incomplete = true;
	}
	const target = { chat_id, message_thread_id: topic.threadId };
	const removed = await tg(env, 'deleteForumTopic', { chat_id, message_thread_id: thread });
	if (!removed.ok) await say(env, target, 'clearOld', { reason: removed.description });
	else await forgetThread(env, env.SUPPORT_CHAT_ID, thread);
	if (removed.ok) await say(env, target, 'didClear');
	if (incomplete) await say(env, target, 'clearPartial');
}

/** 刪除客服傳出的訊息：先刪客人端，成功後才刪話題內的，避免客服誤以為已收回。 */
async function deleteReply(env, msg, uid, target) {
	const topicMsg = msg.reply_to_message?.message_id;
	const state = userState(env, uid);
	const copies = topicMsg ? await state.copiesOf(env.SUPPORT_CHAT_ID, topicMsg) : [];
	if (!copies.length) return say(env, target, 'usageDel');
	for (const message_id of copies) {
		const r = await tg(env, 'deleteMessage', { chat_id: Number(uid), message_id });
		if (!r.ok && !/message to delete not found/i.test(r.description)) return say(env, target, 'delFailed', { reason: r.description });
	}
	await state.forgetTopicMsg(env.SUPPORT_CHAT_ID, topicMsg);
	const removed = await tg(env, 'deleteMessage', { chat_id: msg.chat.id, message_id: topicMsg });
	await say(env, target, removed.ok ? 'didDel' : 'didDelUser');
}

async function helpMarkup(env, uid) {
	const { banned, closed } = await userState(env, uid).getState(uid, env.SUPPORT_CHAT_ID);
	const button = (key, action) => ({ text: t(env.DEFAULT_LANG, key), callback_data: `${action}:${uid}` });
	return {
		inline_keyboard: [
			[button('btnWho', 'who'), button('btnNotes', 'notes')],
			[closed ? button('btnOpen', 'open') : button('btnClose', 'close'), banned ? button('btnUnban', 'unban') : button('btnBan', 'ban')],
		],
	};
}

/** Topic 內以 / 開頭的訊息。無論指令是否有效，都不會轉給客人。 */
export async function handleTopicCommand(env, msg, uid, { cmd, rest }) {
	const target = { chat_id: msg.chat.id, message_thread_id: msg.message_thread_id };
	if (!(await isAdmin(env, msg.from.id))) return say(env, target, 'needAdmin');
	if (typeof msg.text !== 'string') return say(env, target, 'noAttachment');
	if (!uid) return say(env, target, 'noUser');

	const lang = env.DEFAULT_LANG;
	if (cmd === 'help' || cmd === 'start') {
		const lines = TOPIC_COMMANDS.map(([name, key, args = '']) => `/${name}${args} — ${t(lang, key)}`);
		const text = `${t(lang, 'helpTitle')}\n\n${lines.join('\n')}\n\n${t(lang, 'helpNote')}`;
		return sendText(env, target, text, await helpMarkup(env, uid));
	}
	if (cmd === 'note') {
		if (!rest) return say(env, target, 'usageNote');
		await userState(env, uid).addNote(uid, displayName(msg.from), rest);
		return say(env, target, 'didNote');
	}
	if (cmd === 'del') return deleteReply(env, msg, uid, target);
	if (cmd === 'clear') {
		return sendText(env, target, t(lang, 'confirmClear') + '\n' + t(lang, 'clearLimit'), {
			inline_keyboard: [
				[
					{ text: t(lang, 'btnClear'), callback_data: `clear:${uid}:${Date.now() + 60000}` },
					{ text: t(lang, 'btnCancel'), callback_data: `cancel:${uid}` },
				],
			],
		});
	}
	if (TOPIC_COMMANDS.some(([name]) => name === cmd)) return actions[cmd](env, target, uid);
	return say(env, target, 'unknownCmd');
}

/** 管理員私訊 Bot 的指令。 */
export async function handlePrivateCommand(env, msg, { cmd, rest }) {
	const target = { chat_id: msg.chat.id };
	if (cmd === 'stats' || cmd === 'cleanup') return actions[cmd](env, target);
	if (!['who', 'ban', 'unban', 'trust', 'send'].includes(cmd)) {
		const lang = env.DEFAULT_LANG;
		return sendText(env, target, t(lang, 'privateHelp'), { inline_keyboard: [[{ text: t(lang, 'btnStats'), callback_data: 'stats:' }]] });
	}
	const [, uid, text] = /^(\d{1,15})(?:\s+([\s\S]+))?$/.exec(rest) || [];
	if (cmd === 'send') {
		if (!text) return say(env, target, 'usageSend');
		const r = await sendText(env, { chat_id: Number(uid) }, text);
		return r.ok ? say(env, target, 'didSend', { uid }) : say(env, target, 'sendFailedAdmin', { reason: r.description });
	}
	return uid ? actions[cmd](env, target, uid) : say(env, target, 'usageUid', { cmd });
}

export async function handleAdminButton(env, query) {
	const answer = (key) =>
		tg(env, 'answerCallbackQuery', { callback_query_id: query.id, ...(key && { text: t(env.DEFAULT_LANG, key), show_alert: true }) });
	if (!(await isAdmin(env, query.from.id))) return answer('needAdminShort');
	const note = /^(page|remove|deleteNote):(\d+):(\d+)$/.exec(query.data || '');
	if (note && query.message) {
		const [, op, uid, num] = note;
		const { chat, message_thread_id: thread, message_id } = query.message;
		const target = { chat_id: chat.id, message_thread_id: thread };
		if (
			chat.id !== Number(env.SUPPORT_CHAT_ID) ||
			!thread ||
			(await uidByThread(env, thread)) !== uid ||
			!Number.isSafeInteger(Number(num))
		)
			return answer('staleButton');
		await answer();
		if (op === 'page') return actions.notes(env, target, uid, Number(num));
		if (op === 'remove')
			return sendText(env, target, t(env.DEFAULT_LANG, 'removeNote', { id: num }), {
				inline_keyboard: [
					[
						{ text: t(env.DEFAULT_LANG, 'btnCancel'), callback_data: 'cancel:' + uid },
						{ text: '🗑 #' + num, callback_data: 'deleteNote:' + uid + ':' + num },
					],
				],
			});
		if (!(await tg(env, 'deleteMessage', { chat_id: chat.id, message_id })).ok) return;
		const deleted = await userState(env, uid).deleteNote(uid, Number(num));
		return say(env, target, deleted ? 'noteRemoved' : 'staleButton', { id: num });
	}
	const [, action, arg, expiry] =
		/^(who|ban|unban|trust|untrust|notes|close|open|stats|cleanup|clear|cancel):(\d*)(?::(\d+))?$/.exec(query.data || '') || [];
	if (expiry && action !== 'clear') return answer('staleButton');
	if (!action || !query.message || (!arg && action !== 'stats')) return answer('staleButton');
	const thread = query.message.message_thread_id;
	const target = { chat_id: query.message.chat.id, ...(thread && { message_thread_id: thread }) };
	if (action === 'clear' || action === 'cancel') {
		const current = target.chat_id === Number(env.SUPPORT_CHAT_ID) && thread && (await uidByThread(env, thread)) === arg;
		// 刪除確認訊息只會成功一次，連按兩下也不會清空兩次
		const first = current && (await tg(env, 'deleteMessage', { chat_id: target.chat_id, message_id: query.message.message_id })).ok;
		if (!first) return answer('staleButton');
		if (action === 'cancel') return answer();
		if (!expiry || Date.now() >= Number(expiry)) return answer('clearExpired');
		await answer();
		return clearTopic(env, thread, arg);
	}
	await answer();
	await actions[action](env, target, arg);
	if (['ban', 'unban', 'trust', 'untrust', 'close', 'open'].includes(action)) {
		const keyboard = query.message.reply_markup?.inline_keyboard;
		if (keyboard?.flat().some((b) => b.callback_data === `who:${arg}`)) {
			await tg(env, 'editMessageReplyMarkup', {
				chat_id: target.chat_id,
				message_id: query.message.message_id,
				reply_markup: await helpMarkup(env, arg),
			});
		} else if (keyboard?.flat().some((b) => b.callback_data === 'notes:' + arg)) {
			const { text, markup } = await userInfo(env, arg);
			const hint = t(env.DEFAULT_LANG, 'cardHint');
			await tg(env, 'editMessageText', {
				chat_id: target.chat_id,
				message_id: query.message.message_id,
				text: query.message.text?.endsWith(hint) ? text + '\n\n' + hint : text,
				reply_markup: markup,
				link_preview_options: { is_disabled: true },
			});
		}
	}
}
