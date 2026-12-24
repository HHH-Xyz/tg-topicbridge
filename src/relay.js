import { customReply, isOpen } from './config.js';
import { t } from './i18n/index.js';
import { displayName, sendText, tg } from './telegram.js';
import { userInfo } from './info.js';
import { uidByThread, userState } from './user-state.js';

/** 暫時送不出去，稍後可以安全重送。連線中斷時無法確認是否已送達，不算在內。 */
export class RetryLater extends Error {
	constructor(seconds) {
		super('retry later');
		this.seconds = seconds;
	}
}

function throwIfTemporary(r) {
	if (r.ok) return;
	if (r.parameters?.retry_after) throw new RetryLater(r.parameters.retry_after);
	if (r.error_code >= 500) throw new RetryLater(60);
}

export const TOPIC_GONE = /thread not found|TOPIC_DELETED|TOPIC_ID_INVALID/i;

/** 取得客人的 Topic；剛建立時送出並釘選資訊卡。 */
export async function openTopic(env, uid, name, stale) {
	const topic = await userState(env, uid).ensureTopic(uid, env.SUPPORT_CHAT_ID, name, stale);
	if (topic.created) {
		const chat_id = Number(env.SUPPORT_CHAT_ID);
		const { text, markup } = await userInfo(env, uid, name);
		const card = await sendText(
			env,
			{ chat_id, message_thread_id: topic.threadId, link_preview_options: { is_disabled: true } },
			`${text}\n\n${t(env.DEFAULT_LANG, 'cardHint')}`,
			markup,
		);
		if (card.ok) await tg(env, 'pinChatMessage', { chat_id, message_id: card.result.message_id, disable_notification: true });
	}
	return topic;
}

/** 結束或重新開啟對話，並同步話題圖示。圖示更新失敗不影響對話。 */
export async function setClosed(env, uid, closed) {
	const state = userState(env, uid);
	await state.setClosed(uid, closed);
	const { threadId } = await state.getState(uid, env.SUPPORT_CHAT_ID);
	if (threadId) {
		await tg(env, closed ? 'closeForumTopic' : 'reopenForumTopic', {
			chat_id: Number(env.SUPPORT_CHAT_ID),
			message_thread_id: threadId,
		});
	}
}

/** 附上「開啟客人檔案」按鈕呼叫 API；客人的隱私設定不允許時，改為不附按鈕重試。 */
async function withProfileButton(env, method, params, uid, name) {
	const reply_markup = { inline_keyboard: [[{ text: `From ${name} (${uid})`, url: `tg://user?id=${uid}` }]] };
	const r = await tg(env, method, { ...params, reply_markup });
	return !r.ok && /BUTTON_/.test(r.description) ? tg(env, method, params) : r;
}

const replyTo = (id) => (id ? { reply_parameters: { message_id: id, allow_sending_without_reply: true } } : {});

/** 記錄整組訊息的對應。數量不符代表有訊息被略過，無法確定順序，就不記錄。 */
async function recordCopies(state, group, items, copies, toRecord) {
	if (items.length !== copies.length) return;
	for (const [i, item] of items.entries()) await state.addMessage({ group, ...toRecord(item.message_id, copies[i].message_id) });
}

/** 客人 → Topic。items 是一則訊息或一組相簿。Topic 已被刪除時會自動重建並重送。 */
export async function relayToTopic(env, items, uid, lang, { silent = false, retryable = false } = {}) {
	const [msg] = items;
	const state = userState(env, uid);
	const name = displayName(msg.from);
	const target = msg.reply_to_message && (await state.findByUserMsg(env.SUPPORT_CHAT_ID, msg.reply_to_message.message_id));

	const send = async (stale) => {
		const topic = await openTopic(env, uid, name, stale);
		if (!topic.ok) return { ...topic, threadId: null };
		const base = { chat_id: Number(env.SUPPORT_CHAT_ID), message_thread_id: topic.threadId, from_chat_id: msg.chat.id };
		const r =
			items.length > 1
				? await tg(env, 'copyMessages', { ...base, message_ids: items.map((m) => m.message_id) })
				: await withProfileButton(
						env,
						'copyMessage',
						{ ...base, message_id: msg.message_id, ...replyTo(target?.thread === topic.threadId && target.topic_msg) },
						uid,
						name,
					);
		return { ...r, threadId: topic.threadId };
	};

	let r = await send();
	if (!r.ok && r.threadId && TOPIC_GONE.test(r.description)) r = await send(r.threadId);
	if (retryable) throwIfTemporary(r);
	if (!r.ok) {
		if (!silent)
			await sendText(env, { chat_id: msg.chat.id }, t(lang, /can't be copied/i.test(r.description) ? 'unsupported' : 'sendFailed'));
		return false;
	}
	await recordCopies(state, env.SUPPORT_CHAT_ID, items, [r.result].flat(), (userMsg, topicMsg) => ({
		userMsg,
		topicMsg,
		thread: r.threadId,
		fromUser: true,
	}));
	return true;
}

/** 已驗證客人的訊息：需要時重新開啟對話、轉給客服，並在非營業時間自動回覆。 */
export async function deliverToStaff(env, items, uid, state, lang, options) {
	if (state.closed) await setClosed(env, uid, false);
	if (await relayToTopic(env, items, uid, lang, options)) await replyIfAway(env, uid, lang);
}

/** 非營業時間時自動回覆客人。 */
export async function replyIfAway(env, uid, lang) {
	if (isOpen(env) || !(await userState(env, uid).shouldSendAway(uid))) return;
	await sendText(env, { chat_id: Number(uid) }, customReply(env, 'AWAY_TEXT', lang) || t(lang, 'away'));
}

/** Topic → 客人。送不到時在 Topic 內回報原因。 */
export async function relayToUser(env, items, uid, { retryable = false } = {}) {
	const [msg] = items;
	const thread = msg.message_thread_id;
	const state = userState(env, uid);
	const target = msg.reply_to_message && (await state.findByTopicMsg(env.SUPPORT_CHAT_ID, msg.reply_to_message.message_id));
	const base = { chat_id: Number(uid), from_chat_id: msg.chat.id };
	const r =
		items.length > 1
			? await tg(env, 'copyMessages', { ...base, message_ids: items.map((m) => m.message_id) })
			: await tg(env, 'copyMessage', { ...base, message_id: msg.message_id, ...replyTo(target?.user_msg) });
	if (r.ok) {
		await recordCopies(state, env.SUPPORT_CHAT_ID, items, [r.result].flat(), (topicMsg, userMsg) => ({
			userMsg,
			topicMsg,
			thread,
			fromUser: false,
		}));
		return;
	}
	if (retryable) throwIfTemporary(r);
	const reason = /blocked by the user/i.test(r.description) ? t(env.DEFAULT_LANG, 'blockedBot') : r.description;
	await sendText(
		env,
		{ chat_id: msg.chat.id, message_thread_id: thread, ...replyTo(msg.message_id) },
		t(env.DEFAULT_LANG, 'notDelivered', { reason }),
	);
}

// 在同一則訊息同步圖片和圖說，包含清空圖說。
function editCall(msg) {
	if (typeof msg.text === 'string') return ['editMessageText', { text: msg.text, entities: msg.entities }];
	const photo = msg.photo?.at(-1)?.file_id;
	if (photo)
		return [
			'editMessageMedia',
			{
				media: {
					type: 'photo',
					media: photo,
					caption: msg.caption ?? '',
					caption_entities: msg.caption_entities,
					has_spoiler: msg.has_media_spoiler,
					show_caption_above_media: msg.show_caption_above_media,
				},
			},
		];
	if (msg.caption) return ['editMessageCaption', { caption: msg.caption, caption_entities: msg.caption_entities }];
	return null;
}

export async function syncUserEdit(env, msg, uid, lang) {
	if (msg.location) return; // 即時位置會不斷觸發編輯，不同步
	const mapped = await userState(env, uid).findByUserMsg(env.SUPPORT_CHAT_ID, msg.message_id);
	if (!mapped?.from_user) return;
	const call = editCall(msg);
	if (!call) return relayToTopic(env, [msg], uid, lang);
	const params = { chat_id: Number(env.SUPPORT_CHAT_ID), message_id: mapped.topic_msg, ...call[1] };
	// 相簿內的訊息不能有按鈕
	if (msg.media_group_id) await tg(env, call[0], params);
	else await withProfileButton(env, call[0], params, uid, displayName(msg.from));
}

export async function syncTopicEdit(env, msg) {
	if (msg.location) return;
	const uid = await uidByThread(env, msg.message_thread_id);
	const mapped = uid && (await userState(env, uid).findByTopicMsg(env.SUPPORT_CHAT_ID, msg.message_id));
	if (!mapped || mapped.from_user) return;
	const call = editCall(msg);
	if (!call) return relayToUser(env, [msg], uid);
	await tg(env, call[0], { chat_id: Number(uid), message_id: mapped.user_msg, ...call[1] });
}

export async function syncPin(env, msg) {
	const uid = await uidByThread(env, msg.message_thread_id);
	const mapped = uid && (await userState(env, uid).findByTopicMsg(env.SUPPORT_CHAT_ID, msg.pinned_message.message_id));
	if (mapped) await tg(env, 'pinChatMessage', { chat_id: Number(uid), message_id: mapped.user_msg });
}
