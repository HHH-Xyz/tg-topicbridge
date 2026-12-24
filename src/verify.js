import { customReply, verifyMode } from './config.js';
import { pickLang, t } from './i18n/index.js';
import { jobKey } from './recover.js';
import { relayToTopic, replyIfAway, RetryLater } from './relay.js';
import { sendText, tg } from './telegram.js';
import { userState } from './user-state.js';

const MAX_AGE_SEC = 60 * 60;
const encoder = new TextEncoder();

const hmacKey = (raw, usage) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

/** 驗證 Telegram WebApp initData 的簽章與時效；成功回傳 uid，否則回傳 null。 */
export async function checkInitData(initData, botToken, now = Date.now()) {
	const params = new URLSearchParams(initData);
	const hash = params.get('hash') || '';
	if (!/^[0-9a-f]{64}$/.test(hash)) return null;
	params.delete('hash');
	const data = [...params]
		.map(([k, v]) => `${k}=${v}`)
		.sort()
		.join('\n');

	const secret = await crypto.subtle.sign('HMAC', await hmacKey(encoder.encode('WebAppData'), 'sign'), encoder.encode(botToken));
	const signature = Uint8Array.from(hash.match(/../g), (h) => parseInt(h, 16));
	if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), signature, encoder.encode(data)))) return null;

	const age = now / 1000 - Number(params.get('auth_date'));
	if (!(age > -300 && age < MAX_AGE_SEC)) return null;
	try {
		const { id } = JSON.parse(params.get('user'));
		return Number.isSafeInteger(id) ? String(id) : null;
	} catch {
		return null;
	}
}

async function checkTurnstile(env, token, ip) {
	const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
	if (ip) body.set('remoteip', ip);
	try {
		const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
		return (await r.json()).success === true;
	} catch {
		return false;
	}
}

const QUIZ_ICONS = ['🐱', '🐶', '🍎', '🚗', '⭐', '🐟', '🔑', '☂️'];

/** 請客人驗證：有 Turnstile 時開網頁，否則在對話中點圖案。 */
export async function askToVerify(env, uid, lang, origin) {
	const target = { chat_id: Number(uid) };
	if (verifyMode(env) === 'turnstile') {
		return sendText(env, target, t(lang, 'verifyIntro'), {
			inline_keyboard: [[{ text: t(lang, 'verifyButton'), web_app: { url: `${origin}/verify?lang=${lang}` } }]],
		});
	}
	const quiz = await userState(env, uid).newQuiz(QUIZ_ICONS.length);
	if (quiz.locked) return sendText(env, target, t(lang, 'quizLocked'));
	const buttons = quiz.options.map((i) => ({ text: QUIZ_ICONS[i], callback_data: `quiz:${quiz.id}:${i}` }));
	return sendText(env, target, t(lang, 'quiz', { word: t(lang, 'quizWords').split(',')[quiz.answer] }), {
		inline_keyboard: [buttons.slice(0, 3), buttons.slice(3)],
	});
}

/** 通過驗證後：通知客人，並補送驗證前傳來的訊息。 */
async function finish(env, uid, lang) {
	const pending = await userState(env, uid).takePending(uid);
	const inbox = userState(env, 'updates');
	// 先列入待辦，補送到一半中斷時才能接著送
	if (pending.length) await inbox.addJobs(pending.map((msg) => ({ key: jobKey(msg), item: msg })));
	const finished = [];
	let sent = 0;
	let queued = 0;
	const failed = [];
	for (const [i, msg] of pending.entries()) {
		try {
			if (msg.group === env.SUPPORT_CHAT_ID && (await relayToTopic(env, [msg], uid, lang, { silent: true, retryable: true }))) {
				sent++;
				finished.push(jobKey(msg));
				continue;
			}
		} catch (e) {
			if (e instanceof RetryLater) {
				queued++;
				await inbox.postponeJobs([jobKey(msg)], e.seconds);
				continue;
			}
			console.error('pending relay failed');
		}
		failed.push(i + 1);
		finished.push(jobKey(msg));
	}
	if (finished.length) await inbox.finishJobs(finished);
	const notes = [
		failed.length && t(lang, 'pendingFailed', { sent, total: pending.length, failed: failed.join(', ') }),
		queued && t(lang, 'pendingQueued', { n: queued }),
		sent && !failed.length && !queued && t(lang, 'pendingSent'),
	].filter(Boolean);
	const next = notes.join('\n') || customReply(env, 'WELCOME_TEXT', lang) || t(lang, 'welcome');
	await sendText(env, { chat_id: Number(uid) }, `${t(lang, 'verified')}\n\n${next}`);
	if (sent) await replyIfAway(env, uid, lang);
}

export async function handleQuizAnswer(env, query, uid, lang, origin) {
	const [, id, choice] = query.data.split(':');
	const result = await userState(env, uid).answerQuiz(id, Number(choice));
	const alert = { wrong: 'quizWrong', locked: 'quizLocked', stale: 'quizStale' }[result];
	await tg(env, 'answerCallbackQuery', { callback_query_id: query.id, ...(alert && { text: t(lang, alert), show_alert: true }) });
	// 每題只能答一次，移除用過的題目
	if (query.message) await tg(env, 'deleteMessage', { chat_id: Number(uid), message_id: query.message.message_id });
	if (result === 'ok') {
		await userState(env, uid).setVerified(uid, true);
		await finish(env, uid, lang);
	} else if (result === 'wrong') await askToVerify(env, uid, lang, origin);
}

export async function handleVerify(request, env, ctx) {
	const { token, initData, lang: code } = (await request.json().catch(() => null)) || {};
	const lang = pickLang(typeof code === 'string' ? code : null, env.DEFAULT_LANG);
	const fail = (key) => Response.json({ success: false, message: t(lang, key) }, { status: 400 });
	if (typeof token !== 'string' || typeof initData !== 'string') return fail('pageRejected');

	const uid = await checkInitData(initData, env.BOT_TOKEN);
	if (!uid) return fail('pageExpired');
	if (!(await checkTurnstile(env, token, request.headers.get('CF-Connecting-IP')))) return fail('pageRejected');

	await userState(env, uid).setVerified(uid, true);
	ctx.waitUntil(finish(env, uid, lang).catch((e) => console.error('finish failed:', e)));
	return Response.json({ success: true });
}
