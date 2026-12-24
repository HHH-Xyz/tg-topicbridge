/** 呼叫 Bot API。一律回傳 Telegram 的 JSON；網路錯誤也轉成 { ok: false }，呼叫端只需檢查 ok。 */
export async function tg(env, method, body = {}, retry = true) {
	let result;
	try {
		const resp = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
		});
		result = await resp.json();
		if (!result.ok && resp.status >= 500) result.error_code ??= resp.status;
	} catch {
		// 不記錄原始錯誤，避免網址中的 Token 進入日誌
		result = { ok: false, description: 'network error' };
	}
	// 有明確的暫時失敗才重試傳送。連線中斷時無法確認是否已送達。
	const safeToRepeat = /^(get|editMessage)/.test(method);
	const temporary = result.error_code >= 500 && result.error_code < 600;
	if (
		!result.ok &&
		retry &&
		!result.parameters?.retry_after &&
		((temporary && (safeToRepeat || ['copyMessage', 'copyMessages', 'sendMessage'].includes(method))) ||
			(safeToRepeat && result.description === 'network error'))
	) {
		await new Promise((resolve) => setTimeout(resolve, 250));
		return tg(env, method, body, false);
	}
	const wait = result.parameters?.retry_after;
	// 超過 Telegram 速度限制時等一下再送；Worker 的背景工作約有 30 秒可用
	if (!result.ok && retry && wait && wait <= 20) {
		await new Promise((r) => setTimeout(r, wait * 1000));
		return tg(env, method, body, false);
	}
	if (!result.ok) console.error(`${method} failed:`, result.description);
	return result;
}

/** 傳送純文字；超過 Telegram 4096 字上限時分段，按鈕放在最後一段。 */
export async function sendText(env, target, text, reply_markup) {
	const chunks = [];
	let remaining = text;
	while (remaining.length > 4000) {
		let cut = remaining.lastIndexOf('\n', 4000);
		if (cut < 1) cut = 4000;
		chunks.push(remaining.slice(0, cut));
		remaining = remaining.slice(cut).replace(/^\n/, '');
	}
	chunks.push(remaining);
	let result;
	for (const [i, chunk] of chunks.entries()) {
		const markup = i === chunks.length - 1 && reply_markup ? { reply_markup } : {};
		result = await tg(env, 'sendMessage', { ...target, ...markup, text: chunk });
		if (!result.ok) break;
	}
	return result;
}

export function displayName(user) {
	if (!user) return 'User';
	if (user.username) return `@${user.username}`;
	return [user.first_name, user.last_name].filter(Boolean).join(' ') || 'User';
}

export async function fetchName(env, uid) {
	const r = await tg(env, 'getChat', { chat_id: Number(uid) });
	return r.ok ? displayName(r.result) : null;
}

let me = null;

/** Bot 自己的資料。使用者名稱很少改變，查到後就留在記憶體。 */
export async function getMe(env) {
	if (!me) {
		const r = await tg(env, 'getMe');
		if (!r.ok) return null;
		me = r.result;
	}
	return me;
}

// 名單只由部署者設定。填錯時拒絕存取，避免誤開放。
export function listed(ids, userId) {
	if (ids === undefined || ids === '') return true;
	const list = String(ids)
		.split(',')
		.map((x) => x.trim());
	return list.every((x) => /^[1-9]\d{0,15}$/.test(x)) && list.includes(String(userId));
}

/** 管理權限每次重新確認，撤銷權限後不沿用舊快取。 */
export async function isAdmin(env, userId) {
	if (!listed(env.SUPPORT_STAFF_IDS, userId)) return false;
	const r = await tg(env, 'getChatMember', { chat_id: Number(env.SUPPORT_CHAT_ID), user_id: userId });
	if (!r.ok) return false;
	const value = ['administrator', 'creator'].includes(r.result.status);
	return value;
}

/** 解析指令，大小寫不拘。mention 是 /cmd@bot 裡指定的 Bot。 */
export function parseCommand(text) {
	const m = /^\/([^\s@]*)(?:@(\S+))?\s*([\s\S]*)$/.exec(text || '');
	if (!m) return null;
	return {
		cmd: m[1].toLowerCase(),
		mention: m[2]?.toLowerCase(),
		rest: m[3].trim(),
	};
}
