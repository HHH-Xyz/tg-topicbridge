import { topicCommandMenu } from './admin.js';
import { loadConfig, publicConfig, saveConfig } from './config.js';
import { LANGS, t } from './i18n/index.js';
import { listed, sendText, tg } from './telegram.js';
import { userState } from './user-state.js';

const MIN_KEY_LENGTH = 12;
const encoder = new TextEncoder();
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

const codeHash = async (code) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(code)));
export async function issueSetupCode(env, uid, lang) {
	if (!env.SETUP_ADMIN_IDS || !listed(env.SETUP_ADMIN_IDS, uid)) return;
	const code = uid + '.' + crypto.randomUUID();
	await userState(env, 'login').issueCode(uid, await codeHash(code));
	return tg(env, 'sendMessage', {
		chat_id: Number(uid),
		text: t(lang, 'adminCode') + '\n<code>' + code + '</code>',
		parse_mode: 'HTML',
		protect_content: true,
	});
}

/** 先雜湊再比對，避免以回應時間推測金鑰。 */
export async function safeEqual(a, b) {
	if (!a || !b) return false;
	const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(s)));
	const [x, y] = await Promise.all([digest(a), digest(b)]);
	return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
}

/** Webhook 的驗證碼由 Bot Token 推導，不需要另外設定。 */
export async function webhookSecret(env) {
	const key = await crypto.subtle.importKey('raw', encoder.encode(env.BOT_TOKEN), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
	return hex(await crypto.subtle.sign('HMAC', key, encoder.encode('tg-topicbridge webhook')));
}

async function runChecks(env, origin) {
	const me = await tg(env, 'getMe');
	const checks = [
		{ id: 'chkToken', ok: me.ok },
		{ id: 'chkKey', ok: true }, // 長度不足時無法登入，走不到這裡,
	];
	if (!me.ok) return checks;
	const chat_id = Number(env.SUPPORT_CHAT_ID);
	const [hook, chat, member] = await Promise.all([
		tg(env, 'getWebhookInfo'),
		chat_id ? tg(env, 'getChat', { chat_id }) : { ok: false },
		chat_id ? tg(env, 'getChatMember', { chat_id, user_id: me.result.id }) : { ok: false },
	]);
	const can = (right) => member.ok && member.result[right] === true;
	return [
		...checks,
		{ id: 'chkWebhook', ok: hook.ok && hook.result.url === `${origin}/webhook` },
		{ id: 'chkGroup', ok: chat.ok },
		{ id: 'chkForum', ok: chat.ok && chat.result.is_forum === true },
		{ id: 'chkTopics', ok: can('can_manage_topics') },
		{ id: 'chkDelete', ok: can('can_delete_messages') },
		{ id: 'chkPin', ok: can('can_pin_messages') },
	];
}

/** 連接 Telegram 並更新指令選單。 */
async function activate(env, origin) {
	await tg(env, 'setWebhook', {
		url: `${origin}/webhook`,
		secret_token: await webhookSecret(env),
		allowed_updates: ['message', 'edited_message', 'callback_query'],
	});
	const menu = (lang) => [
		{ command: 'start', description: t(lang, 'cmdStart') },
		{ command: 'lang', description: t(lang, 'cmdLang') },
	];
	await tg(env, 'setMyCommands', { commands: menu(env.DEFAULT_LANG) });
	// Telegram 只接受兩個字母的語言代碼，中文用客服介面的繁簡設定
	const zh = env.DEFAULT_LANG === 'zh-CN' ? 'zh-CN' : 'zh-TW';
	for (const lang of Object.keys(LANGS).filter((l) => !l.startsWith('zh') || l === zh)) {
		await tg(env, 'setMyCommands', { commands: menu(lang), language_code: lang.slice(0, 2) });
	}
	if (env.SUPPORT_CHAT_ID) {
		await tg(env, 'setMyCommands', {
			commands: topicCommandMenu(env.DEFAULT_LANG),
			scope: { type: 'chat_administrators', chat_id: Number(env.SUPPORT_CHAT_ID) },
		});
	}
}

/** 登入限制以 IP 計算；IPv6 用前四段，因為同一個人可以任意更換後半段。 */
function clientIp(request) {
	const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
	return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}

/** 設定網頁的 API：GET 讀取、POST 儲存並啟用、DELETE 中斷與 Telegram 的連接。 */
export async function handleSetup(request, bindings, origin) {
	if (!['GET', 'POST', 'DELETE'].includes(request.method))
		return new Response(null, { status: 405, headers: { Allow: 'GET, POST, DELETE' } });
	const header = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
	let key = '';
	try {
		key = decodeURIComponent(header); // 密碼可能含中文，HTTP 標頭只能放 ASCII
	} catch {
		// 格式錯誤時視為密碼不正確
	}
	const adminKey = bindings.ADMIN_KEY?.trim() || '';
	// 太短的密碼容易被猜到，完全不開放登入
	if (adminKey.length < MIN_KEY_LENGTH) return Response.json({ error: 'setupWeakKey' }, { status: 403 });
	const ip = clientIp(request);
	const logins = userState(bindings, 'login');
	const admission = await logins.countLogin(ip);
	if (admission !== true)
		return Response.json(
			{ error: 'setupLocked', retryAfter: admission },
			{ status: 429, headers: { 'Retry-After': String(admission), 'Cache-Control': 'no-store' } },
		);
	if (!(await safeEqual(key, adminKey))) return Response.json({ error: 'setupWrongKey' }, { status: 403 });
	const headers = { 'Cache-Control': 'no-store' };
	if (bindings.SETUP_ADMIN_IDS) {
		const session = request.headers.get('X-Setup-Session');
		const challenge = request.headers.get('X-Setup-Challenge');
		const code = request.headers.get('X-Setup-Code') || '';
		if (session) {
			const owner = await logins.sessionOwner(ip, await codeHash(session));
			if (!owner || !listed(bindings.SETUP_ADMIN_IDS, owner))
				return Response.json({ error: 'setupSessionExpired' }, { status: 403, headers });
		} else if (request.method === 'GET' && !challenge && !code) {
			const token = crypto.randomUUID();
			await logins.startLogin(ip, await codeHash(token));
			await logins.releaseLoginAttempt(ip);
			return Response.json({ challenge: token }, { status: 202, headers });
		} else if (request.method === 'GET' && challenge) {
			const uid = code.split('.')[0];
			const ticket = crypto.randomUUID();
			if (
				!listed(bindings.SETUP_ADMIN_IDS, uid) ||
				!(await logins.completeLogin(ip, await codeHash(challenge), uid, await codeHash(code), await codeHash(ticket)))
			)
				return Response.json({ error: 'setupCodeInvalid' }, { status: 403, headers });
			headers['X-Setup-Session'] = ticket;
		} else return Response.json({ error: 'setupCodeInvalid' }, { status: 403, headers });
	}
	await logins.clearLogin(ip);

	if (request.method === 'POST' && request.headers.get('X-Setup-Action') === 'logout') {
		const session = request.headers.get('X-Setup-Session');
		if (session) await logins.revokeSession(await codeHash(session));
		return Response.json({ ok: true }, { headers });
	}
	let env = await loadConfig(bindings);
	if (request.method === 'DELETE') {
		const hook = await tg(env, 'getWebhookInfo');
		if (!hook.ok || (hook.result.url && hook.result.url !== origin + '/webhook'))
			return Response.json({ error: 'setupPauseFailed' }, { status: 409, headers });
		const result = await tg(env, 'deleteWebhook');
		return Response.json({ ok: result.ok }, { headers });
	}
	if (request.method === 'POST') {
		const before = env;
		const { field } = await saveConfig(bindings, (await request.json().catch(() => null)) || {});
		if (field) return Response.json({ field }, { status: 400 });
		env = await loadConfig(bindings);
		// 密碼外流時，原本的群組能立刻發現客人的訊息被轉走
		if (before.SUPPORT_CHAT_ID && before.SUPPORT_CHAT_ID !== env.SUPPORT_CHAT_ID) {
			await sendText(
				env,
				{ chat_id: Number(before.SUPPORT_CHAT_ID) },
				t(before.DEFAULT_LANG, 'groupMoved', { id: env.SUPPORT_CHAT_ID || '-' }),
			);
		}
		await activate(env, origin);
	}
	return Response.json({ config: publicConfig(env), checks: await runChecks(env, origin) }, { headers });
}
