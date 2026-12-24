import { isVerified, loadConfig } from './config.js';
import { pickLang } from './i18n/index.js';
import { deliverToStaff, relayToUser } from './relay.js';
import { listed } from './telegram.js';
import { uidByThread, userState } from './user-state.js';
import { askToVerify } from './verify.js';

/** 訊息在待辦清單中的編號。 */
export const jobKey = (msg) => `${msg.chat.id}:${msg.message_id}`;

/**
 * 補送一則中斷的訊息（或一組相簿）。順利結束代表不用再試；丟出 RetryLater 代表稍後再試。
 * 已經有對應紀錄的訊息代表先前已送達，不重複傳送。final 為 true 時是最後一次，失敗會通知傳送的人。
 */
export async function recover(bindings, items, final) {
	const env = await loadConfig(bindings);
	const group = env.SUPPORT_CHAT_ID;
	// 相簿中任何一張的說明是指令時，整組都不轉發
	if (!group || items.some((m) => m.command)) return;
	const [msg] = items;
	const options = { retryable: !final };

	if (msg.message_thread_id && String(msg.chat.id) === group) {
		const uid = listed(env.SUPPORT_STAFF_IDS, msg.from?.id) && (await uidByThread(env, msg.message_thread_id));
		if (!uid) return;
		for (const m of items) if (await userState(env, uid).findByTopicMsg(group, m.message_id)) return;
		return relayToUser(env, items, uid, options);
	}
	if (msg.chat.id !== msg.from?.id) return;

	const uid = String(msg.from.id);
	const state = userState(env, uid);
	const s = await state.getState(uid);
	const lang = s.lang || pickLang(msg.from.language_code, env.DEFAULT_LANG);
	if (s.banned) return;
	if (!isVerified(env, s)) {
		let held = false;
		for (const { message_id, chat, from, reply_to_message } of items) {
			held = (await state.holdMessage(uid, { message_id, chat, from, reply_to_message, group })) === 'held' || held;
		}
		if (held) await askToVerify(env, uid, lang, msg.origin);
		return;
	}
	for (const m of items) if (await state.findByUserMsg(group, m.message_id)) return;
	await deliverToStaff(env, items, uid, s, lang, options);
}
