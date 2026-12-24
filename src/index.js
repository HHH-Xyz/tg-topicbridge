import { handleAdminButton, handlePrivateCommand, handleTopicCommand } from './admin.js';
import { customReply, isVerified, loadConfig } from './config.js';
import { LANGS, pickLang, t } from './i18n/index.js';
import { setupPage, verifyPage } from './pages.js';
import { jobKey } from './recover.js';
import { deliverToStaff, relayToUser, RetryLater, syncPin, syncTopicEdit, syncUserEdit } from './relay.js';
import { handleSetup, issueSetupCode, safeEqual, webhookSecret } from './setup.js';
import { getMe, isAdmin, listed, parseCommand, sendText, tg } from './telegram.js';
import { uidByThread, userState } from './user-state.js';
import { askToVerify, handleQuizAnswer, handleVerify } from './verify.js';

export { UserState } from './user-state.js';

/** 系統訊息（加入群組、改話題名稱等）不是對話內容，不轉發。 */
const SERVICE_FIELDS = [
	'new_chat_members',
	'left_chat_member',
	'new_chat_title',
	'new_chat_photo',
	'delete_chat_photo',
	'message_auto_delete_timer_changed',
	'pinned_message',
	'write_access_allowed',
	'chat_background_set',
	'boost_added',
	'forum_topic_created',
	'forum_topic_edited',
	'forum_topic_closed',
	'forum_topic_reopened',
	'video_chat_scheduled',
	'video_chat_started',
	'video_chat_ended',
	'video_chat_participants_invited',
	'web_app_data',
];
const isService = (msg) => SERVICE_FIELDS.some((f) => f in msg);

/** 轉發需要的欄位，不含訊息內容。 */
const slim = (msg) => ({
	message_id: msg.message_id,
	message_thread_id: msg.message_thread_id,
	chat: { id: msg.chat.id },
	from: msg.from && { id: msg.from.id, first_name: msg.from.first_name, last_name: msg.from.last_name },
	caption: msg.caption,
	reply_to_message: msg.reply_to_message && { message_id: msg.reply_to_message.message_id },
	tracked: msg.tracked,
});

/** 需要保證送達的訊息：客人私訊與話題內的客服回覆。指令、編輯和按鈕不在此列。 */
function jobFor(env, { message: msg }, origin) {
	if (!msg?.from || msg.from.is_bot || isService(msg)) return null;
	const inTopic = msg.chat.id === Number(env.SUPPORT_CHAT_ID) && msg.message_thread_id;
	if (msg.chat.type !== 'private' && !inTopic) return null;
	const command = !!parseCommand(msg.text ?? msg.caption);
	if (command && !msg.media_group_id) return null;
	const { language_code } = msg.from;
	const item = { ...slim(msg), caption: undefined, media_group_id: msg.media_group_id, command, origin };
	return { key: jobKey(msg), item: { ...item, from: { ...item.from, language_code } } };
}

/** 一般訊息直接回傳；相簿會等整組到齊，由第一則負責處理，其餘得到 null。batch 記下這次負責的訊息。 */
async function collect(env, uid, side, msg) {
	const items = msg.media_group_id ? await userState(env, uid).collectAlbum(`${side}:${msg.media_group_id}`, slim(msg)) : [msg];
	msg.batch = items ?? [];
	return items;
}

const langKeyboard = {
	inline_keyboard: Object.entries(LANGS).map(([code, name]) => [{ text: name, callback_data: `lang:${code}` }]),
};

async function handlePrivate(env, msg, edited, origin) {
	if (msg.from.is_bot || isService(msg)) return;
	const uid = String(msg.from.id);
	const target = { chat_id: msg.chat.id };
	const state = userState(env, uid);

	if (edited) {
		const s = await state.getState(uid);
		if (isVerified(env, s) && !s.banned) await syncUserEdit(env, msg, uid, s.lang || pickLang(msg.from.language_code, env.DEFAULT_LANG));
		return;
	}

	const s = await state.admit(uid, Number(env.RATE_LIMIT), msg.media_group_id);
	const lang = s.lang || pickLang(msg.from.language_code, env.DEFAULT_LANG);
	const command = parseCommand(msg.text);
	if (s.over) return s.warn && sendText(env, target, t(lang, 'limited'));
	if (command?.cmd === 'myid') return sendText(env, target, 'Telegram ID · ' + uid);
	if (command?.cmd === 'admin') return issueSetupCode(env, uid, lang);
	if (command?.cmd === 'lang') return sendText(env, target, t(lang, 'chooseLang'), langKeyboard);
	if (command && env.SUPPORT_CHAT_ID && (await isAdmin(env, msg.from.id))) return handlePrivateCommand(env, msg, command);
	if (
		command &&
		[
			'who',
			'ban',
			'unban',
			'trust',
			'send',
			'cleanup',
			'stats',
			'note',
			'notes',
			'clear',
			'del',
			'clearverify',
			'open',
			'close',
			'help',
		].includes(command.cmd)
	)
		return sendText(env, target, t(lang, 'needAdmin'));
	if (!s.lang) await state.setLang(uid, lang);

	if (s.banned) return sendText(env, target, t(lang, 'banned'));
	if (!env.SUPPORT_CHAT_ID) return sendText(env, target, t(lang, 'notReady'));
	if (!isVerified(env, s)) {
		if (command?.cmd !== 'start') {
			const status = await state.holdMessage(uid, { ...slim(msg), caption: undefined, group: env.SUPPORT_CHAT_ID });
			if (status === 'full') return sendText(env, target, t(lang, 'pendingFull'));
			if (status !== 'held') return;
		}
		// 相簿有好幾則，只問一次
		if (!(await collect(env, uid, 'user', msg))) return;
		return askToVerify(env, uid, lang, origin);
	}
	if (command?.cmd === 'start') return sendText(env, target, customReply(env, 'WELCOME_TEXT', lang) || t(lang, 'welcome'));

	const items = await collect(env, uid, 'user', msg);
	if (!items) return;
	await deliverToStaff(env, items, uid, s, lang, { retryable: msg.tracked });
}

async function handleTopic(env, msg, edited) {
	if (!listed(env.SUPPORT_STAFF_IDS, msg.from?.id)) return;
	if (msg.pinned_message) return syncPin(env, msg);
	if (msg.from?.is_bot || isService(msg)) return;
	const uid = await uidByThread(env, msg.message_thread_id);

	if (edited) {
		// 編輯過的指令不重複執行，也不轉給客人
		if (!parseCommand(msg.text ?? msg.caption)) await syncTopicEdit(env, msg);
		return;
	}
	const items = uid ? await collect(env, uid, 'staff', msg) : [msg];
	if (!items) return;
	// 相簿中任何一張的說明是指令時，整組都不轉給客人
	const command = items.map((m) => parseCommand(m.text ?? m.caption)).find(Boolean);
	if (command) {
		if (command.mention && command.mention !== (await getMe(env))?.username.toLowerCase()) return;
		return handleTopicCommand(env, msg, uid, command);
	}
	if (uid) await relayToUser(env, items, uid, { retryable: msg.tracked });
}

async function handleCallback(env, query, origin) {
	const data = query.data || '';
	if (!/^(quiz|lang):/.test(data)) return handleAdminButton(env, query);
	const uid = String(query.from.id);
	const state = userState(env, uid);
	if (data.startsWith('lang:')) {
		const lang = data.slice(5);
		if (!Object.hasOwn(LANGS, lang)) return;
		await state.setLang(uid, lang);
		await tg(env, 'answerCallbackQuery', { callback_query_id: query.id });
		return sendText(env, { chat_id: Number(uid) }, t(lang, 'langSet'));
	}
	const { lang } = await state.getState(uid);
	return handleQuizAnswer(env, query, uid, lang || pickLang(query.from.language_code, env.DEFAULT_LANG), origin);
}

async function handleUpdate(env, update, origin) {
	if (update.callback_query) return handleCallback(env, update.callback_query, origin);
	const msg = update.message || update.edited_message;
	if (!msg) return;
	const edited = !!update.edited_message;
	if (msg.chat.type === 'private') return handlePrivate(env, msg, edited, origin);
	if (!edited && parseCommand(msg.text)?.cmd === 'id') {
		// 設定時用來查群組 ID；<code> 讓手機點一下就能複製
		return tg(env, 'sendMessage', {
			chat_id: msg.chat.id,
			...(msg.is_topic_message && { message_thread_id: msg.message_thread_id }),
			parse_mode: 'HTML',
			text: `${t(env.DEFAULT_LANG, 'groupId')}\n<code>${msg.chat.id}</code>`,
		});
	}
	if (msg.chat.id === Number(env.SUPPORT_CHAT_ID) && msg.message_thread_id) return handleTopic(env, msg, edited);
}

/** 處理完才從待辦移除。中途出錯時留在清單上，由排程補送。 */
async function process(env, update, origin) {
	const msg = update.message;
	const keys = () => (msg.batch ?? [msg]).map(jobKey);
	try {
		await handleUpdate(env, update, origin);
		if (msg?.tracked && keys().length) await userState(env, 'updates').finishJobs(keys());
	} catch (e) {
		if (e instanceof RetryLater) await userState(env, 'updates').postponeJobs(keys(), e.seconds);
		else console.error('update failed:', e);
	}
}

export default {
	async fetch(request, bindings, ctx) {
		const { pathname, origin, searchParams } = new URL(request.url);
		const route = `${request.method} ${pathname}`;
		const lang = () => pickLang(searchParams.get('lang') || request.headers.get('Accept-Language')?.split(',')[0]);

		if (route === 'GET /') return Response.redirect(`${origin}/setup`, 302);
		if (route === 'GET /health') return new Response('ok');
		if (route === 'GET /setup') return setupPage(lang(), !!bindings.SETUP_ADMIN_IDS);
		if (pathname === '/api/setup') return handleSetup(request, bindings, origin);

		if (route === 'GET /verify') return verifyPage(await loadConfig(bindings), lang());
		if (route === 'POST /verify') {
			const env = await loadConfig(bindings);
			if (!env.BOT_TOKEN || !env.TURNSTILE_SECRET) return new Response('Not found', { status: 404 });
			return handleVerify(request, env, ctx);
		}
		if (route === 'POST /webhook') {
			if (
				!bindings.BOT_TOKEN ||
				!(await safeEqual(request.headers.get('X-Telegram-Bot-Api-Secret-Token'), await webhookSecret(bindings)))
			) {
				return new Response('Unauthorized', { status: 401 });
			}
			const update = await request.json();
			const env = await loadConfig(bindings);
			if (Number.isSafeInteger(update.update_id)) {
				const inbox = userState(env, 'updates');
				const job = jobFor(env, update, origin);
				if (!(await inbox.claimUpdate(update.update_id, job))) return new Response('ok');
				if (job) update.message.tracked = true;
			}
			// 立即回應 Telegram，其餘在背景處理
			ctx.waitUntil(process(env, update, origin).catch((e) => console.error('update failed:', e)));
			return new Response('ok');
		}
		return new Response('Not found', { status: 404 });
	},
};
