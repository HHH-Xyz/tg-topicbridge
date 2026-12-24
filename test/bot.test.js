import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { after, beforeEach, test } from 'node:test';
import { Miniflare, Response } from 'miniflare';
import { isOpen } from '../src/config.js';
import { pickLang, TEXTS } from '../src/i18n/index.js';

// 在本機 Workers 執行環境跑真正的程式碼，只把 Telegram 與 Turnstile 換成假的
const GROUP = -100123456;
const ADMIN = 1;
const USER = 5000;
const BOT_TOKEN = '123:test';
const ADMIN_KEY = '管理密碼-test-key';
const SECRET = createHmac('sha256', BOT_TOKEN).update('tg-topicbridge webhook').digest('hex');

let calls = [];
let respond = () => undefined;
let nextId = 1000;

async function outbound(request) {
	const url = new URL(request.url);
	if (url.hostname === 'challenges.cloudflare.com') return Response.json({ success: true });
	assert.equal(url.hostname, 'api.telegram.org');
	const method = url.pathname.split('/').pop();
	const body = await request.json();
	calls.push({ method, body });
	const custom = respond(method, body);
	if (custom) return Response.json(custom);
	if (method === 'getChatMember') return Response.json({ ok: true, result: { status: body.user_id === ADMIN ? 'creator' : 'member' } });
	if (method === 'getMe') return Response.json({ ok: true, result: { id: 9, username: 'test_bot' } });
	if (method === 'getChat' && body.chat_id === GROUP) return Response.json({ ok: true, result: { is_forum: true } });
	if (method === 'copyMessages') return Response.json({ ok: true, result: body.message_ids.map(() => ({ message_id: nextId++ })) });
	if (method === 'createForumTopic') {
		await new Promise((r) => setTimeout(r, 30));
		return Response.json({ ok: true, result: { message_thread_id: nextId++ } });
	}
	return Response.json({ ok: true, result: { message_id: nextId++, first_name: 'Test' } });
}

const root = fileURLToPath(new URL('../src/', import.meta.url));
const options = {
	modules: true,
	modulesRoot: root,
	modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
	// 等這次請求的背景工作完成，避免下一個案例先清空呼叫紀錄。
	scriptPath: root + 'test-driver.js',
	script: `
		import worker from './index.js';
		export { UserState } from './index.js';
		export default {
			async fetch(request, env) {
				const jobs = [];
				const response = await worker.fetch(request, env, { waitUntil(job) { jobs.push(job); } });
				await Promise.all(jobs);
				return response;
			}
		};
	`,
	compatibilityDate: '2025-08-22',
	kvNamespaces: ['SUPPORT_KV'],
	durableObjects: { USER_STATE: { className: 'UserState', useSQLite: true } },
	bindings: {
		BOT_TOKEN,
		ADMIN_KEY,
		TURNSTILE_SECRET: 'turnstile-secret',
		TURNSTILE_SITE_KEY: 'site-key-123',
		SUPPORT_CHAT_ID: String(GROUP),
		WELCOME_TEXT: '歡迎',
		SHOP_NAME: '<b>小店',
	},
	outboundService: outbound,
};
const mf = new Miniflare(options);
after(() => mf.dispose());

let uid = USER;
beforeEach(() => {
	uid++; // 每個測試使用不同客人，互不影響
	calls = [];
	respond = () => undefined;
});

/** 等背景工作結束：連續 150ms 沒有新的 API 呼叫。 */
async function settle() {
	let seen = -1;
	while (seen !== calls.length) {
		seen = calls.length;
		await new Promise((r) => setTimeout(r, 150));
	}
}
async function post(update, secret = SECRET) {
	return mf.dispatchFetch('https://bot.test/webhook', {
		method: 'POST',
		headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
		body: JSON.stringify(update),
	});
}
async function send(...updates) {
	await Promise.all(updates.map((u) => post(u)));
}
const fromUser = (extra) => ({
	message_id: nextId++,
	chat: { id: uid, type: 'private' },
	from: { id: uid, first_name: 'Test', language_code: 'zh-TW' },
	...extra,
});
const inTopic = (thread, extra) => ({
	message_id: nextId++,
	message_thread_id: thread,
	chat: { id: GROUP, type: 'supergroup' },
	from: { id: ADMIN, first_name: 'Admin' },
	...extra,
});
const of = (method) => calls.filter((c) => c.method === method).map((c) => c.body);
const texts = () => of('sendMessage').map((b) => b.text);
const copiesToUser = () => of('copyMessage').filter((b) => b.chat_id === uid);

function initData(overrides = {}, token = BOT_TOKEN) {
	const params = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }), ...overrides };
	const data = Object.keys(params)
		.sort()
		.map((k) => `${k}=${params[k]}`)
		.join('\n');
	const secret = createHmac('sha256', 'WebAppData').update(token).digest();
	return new URLSearchParams({ ...params, hash: createHmac('sha256', secret).update(data).digest('hex') }).toString();
}
const verify = (data = initData()) =>
	mf.dispatchFetch('https://bot.test/verify', { method: 'POST', body: JSON.stringify({ token: 't', initData: data }) });

/** 完成驗證並送出第一則訊息，回傳 Topic ID。 */
async function openedTopic() {
	assert.equal((await verify()).status, 200);
	await send({ message: fromUser({ text: 'hi' }) });
	const thread = of('copyMessage')[0].message_thread_id;
	calls = [];
	return thread;
}

const setup = (method, body, key = ADMIN_KEY, ip = '192.0.2.1') =>
	mf.dispatchFetch('https://bot.test/api/setup', {
		method,
		headers: { Authorization: `Bearer ${encodeURIComponent(key)}`, 'CF-Connecting-IP': ip },
		body: body && JSON.stringify(body),
	});
/** 暫時改設定，跑完後還原。 */
async function withConfig(config, run) {
	assert.equal((await setup('POST', config)).status, 200);
	calls = [];
	try {
		await run();
	} finally {
		await setup('POST', Object.fromEntries(Object.keys(config).map((k) => [k, ''])));
	}
}

test('webhook 與設定 API 需要金鑰', async () => {
	assert.equal((await post({}, 'wrong')).status, 401);
	assert.equal((await setup('GET', undefined, 'wrong')).status, 403);
	assert.equal((await mf.dispatchFetch('https://bot.test/', { redirect: 'manual' })).headers.get('Location'), 'https://bot.test/setup');
});

test('設定網頁：儲存、啟用、檢查，且不洩漏密鑰', async () => {
	respond = (method, body) =>
		method === 'getWebhookInfo'
			? { ok: true, result: { url: 'https://bot.test/webhook' } }
			: method === 'getChatMember' && body.user_id === 9
				? { ok: true, result: { status: 'administrator', can_manage_topics: true, can_delete_messages: true, can_pin_messages: false } }
				: undefined;
	const bad = await setup('POST', { BUSINESS_HOURS: '9點' });
	assert.equal(bad.status, 400);
	assert.deepEqual(await bad.json(), { field: 'BUSINESS_HOURS' });

	const text = await (await setup('POST', { TIME_ZONE: 'Asia/Tokyo' })).text();
	assert.ok(!text.includes('turnstile-secret'));
	const { config, checks } = JSON.parse(text);
	assert.equal(config.TIME_ZONE, 'Asia/Tokyo');
	assert.deepEqual(
		checks.filter((c) => !c.ok).map((c) => c.id),
		['chkPin'],
	);
	assert.equal(of('setWebhook')[0].secret_token, SECRET);
	await setup('POST', { TIME_ZONE: '' });
	assert.match(await (await mf.dispatchFetch('https://bot.test/setup?lang=ja')).text(), /<html lang="ja">/);
});

test('/id 回報群組 ID', async () => {
	await send({ message: { message_id: 1, chat: { id: -100999, type: 'supergroup' }, from: { id: 2 }, text: '/id@test_bot' } });
	assert.match(texts()[0], /-100999/);
});

test('各語言的文字齊全，變數一致', () => {
	const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
	const base = TEXTS['zh-TW'];
	for (const [lang, texts] of Object.entries(TEXTS)) {
		assert.deepEqual(Object.keys(texts).sort(), Object.keys(base).sort(), lang);
		for (const key of Object.keys(base)) assert.equal(vars(texts[key]), vars(base[key]), `${lang}.${key}`);
		assert.equal(texts.quizWords.split(',').length, 8, lang);
	}
	assert.deepEqual(
		['zh-hant', 'zh-hans', 'en-US', 'ja', 'fr', undefined].map((c) => pickLang(c)),
		['zh-TW', 'zh-CN', 'en', 'ja', 'en', 'zh-TW'],
	);
});

test('營業時間判斷，包含跨午夜與營業日', () => {
	const at = (iso, cfg) => isOpen({ TIME_ZONE: 'Asia/Taipei', ...cfg }, Date.parse(iso));
	const day = { BUSINESS_HOURS: '09:00-18:00', BUSINESS_DAYS: '1,2,3,4,5' };
	assert.equal(at('2026-12-23T10:00+08:00', day), true); // 星期三
	assert.equal(at('2026-12-23T18:00+08:00', day), false);
	assert.equal(at('2026-12-26T10:00+08:00', day), false); // 星期六
	const night = { BUSINESS_HOURS: '18:00-02:00', BUSINESS_DAYS: '5' };
	assert.equal(at('2026-12-26T01:00+08:00', night), true); // 星期五的凌晨時段
	assert.equal(at('2026-12-25T01:00+08:00', night), false);
	assert.equal(at('2026-12-26T10:00+08:00', {}), true);
});

test('未驗證的客人會收到驗證按鈕，訊息不轉發', async () => {
	await send({ message: fromUser({ text: 'hi' }) });
	assert.equal(of('copyMessage').length, 0);
	assert.equal(of('sendMessage')[0].reply_markup.inline_keyboard[0][0].web_app.url, 'https://bot.test/verify?lang=zh-TW');
	const page = await (await mf.dispatchFetch('https://bot.test/verify')).text();
	assert.match(page, /data-sitekey="site-key-123"/);
	assert.ok(page.includes('&#60;b&#62;小店') && !page.includes('<b>小店'));
});

test('拒絕偽造與過期的 initData', async () => {
	assert.equal((await verify(initData({}, 'other:token'))).status, 400);
	assert.equal((await verify(initData({ auth_date: String(Math.floor(Date.now() / 1000) - 7200) }))).status, 400);
	assert.equal((await verify()).status, 200);
});

test('同時傳多則訊息只建立一個 Topic', async () => {
	await verify();
	await send(...[1, 2, 3, 4].map((n) => ({ message: fromUser({ text: `m${n}` }) })));
	assert.equal(of('createForumTopic').length, 1);
	assert.equal(of('copyMessage').length, 4);
	assert.equal(of('pinChatMessage').length, 1);
});

test('Topic 被刪除時重建並重送', async () => {
	const old = await openedTopic();
	respond = (method, body) =>
		method === 'copyMessage' && body.message_thread_id === old && { ok: false, description: 'Bad Request: message thread not found' };
	await send({ message: fromUser({ text: 'a' }) }, { message: fromUser({ text: 'b' }) });
	assert.equal(of('createForumTopic').length, 1);
	assert.equal(of('copyMessage').filter((b) => b.message_thread_id !== old).length, 2);
	assert.ok(!texts().some((t) => t.includes('未能送達')));
});

test('客服回覆會轉給客人；失敗時在 Topic 回報', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '您好' }) });
	assert.equal(copiesToUser().length, 1);
	respond = (method) => method === 'copyMessage' && { ok: false, description: 'Forbidden: bot was blocked by the user' };
	await send({ message: inTopic(thread, { text: '在嗎' }) });
	assert.match(texts().at(-1), /未送達客人：客人已封鎖 Bot/);
});

test('轉發失敗時通知客人', async () => {
	await openedTopic();
	respond = (method) => method === 'copyMessage' && { ok: false, description: 'Internal Server Error' };
	await send({ message: fromUser({ text: 'x' }) });
	assert.match(texts().at(-1), /未能送達客服/);
});

test('隱私設定禁止檔案按鈕時，改為不附按鈕送出', async () => {
	await openedTopic();
	respond = (method, body) =>
		method === 'copyMessage' && body.reply_markup && { ok: false, description: 'Bad Request: BUTTON_USER_PRIVACY_RESTRICTED' };
	await send({ message: fromUser({ text: 'x' }) });
	assert.equal(of('copyMessage').length, 2);
	assert.equal(of('sendMessage').length, 0);
});

test('以 / 開頭的內容絕不轉給客人', async () => {
	const thread = await openedTopic();
	await send(
		{ message: inTopic(thread, { text: '/nots 很難搞' }) },
		{ message: inTopic(thread, { text: '/Note 大寫備註' }) },
		{ message: inTopic(thread, { text: '/x@other_bot' }) },
		{ message: inTopic(thread, { photo: [{}], caption: '/note 圖片備註' }) },
	);
	assert.equal(copiesToUser().length, 0);
	assert.ok(texts().includes('📝 備註已記錄。'));
});

test('編輯指令不會重複執行', async () => {
	const thread = await openedTopic();
	const msg = inTopic(thread, { text: '/note 一' });
	await send({ message: msg });
	await send({ edited_message: { ...msg, text: '/note 二' } });
	await send({ message: inTopic(thread, { text: '/notes' }) });
	assert.match(texts().at(-1), /共 1 筆/);
});

test('雙向回覆與編輯都對應到正確訊息', async () => {
	const thread = await openedTopic();
	const mine = fromUser({ text: '問題' });
	await send({ message: mine });
	const info = nextId - 1; // Topic 內副本的 ID
	await send({ message: inTopic(thread, { text: '答案', reply_to_message: { message_id: info } }) });
	assert.deepEqual(copiesToUser()[0].reply_parameters, { message_id: mine.message_id, allow_sending_without_reply: true });
	await send({ edited_message: { ...mine, text: '新問題' } });
	assert.equal(of('editMessageText')[0].message_id, info);
	await send({ message: inTopic(thread, { pinned_message: { message_id: info } }) });
	assert.equal(of('pinChatMessage')[0].message_id, mine.message_id);
});

test('/del 從兩邊刪除客服訊息，失敗時保留並回報', async () => {
	const thread = await openedTopic();
	const reply = inTopic(thread, { text: '傳錯了' });
	await send({ message: reply });
	const del = (id) => ({ message: inTopic(thread, { text: '/del', reply_to_message: { message_id: id } }) });

	respond = (method) => method === 'deleteMessage' && { ok: false, description: "Bad Request: message can't be deleted for everyone" };
	await send(del(reply.message_id));
	assert.equal(of('deleteMessage').length, 1);
	assert.match(texts().at(-1), /客人仍看得到/);

	respond = () => undefined;
	calls = [];
	await send(del(reply.message_id));
	assert.deepEqual(
		of('deleteMessage').map((b) => b.chat_id),
		[uid, GROUP],
	);
	assert.equal(of('deleteMessage')[1].message_id, reply.message_id);

	calls = [];
	await send(del(reply.message_id));
	await send(del(thread));
	assert.equal(of('deleteMessage').length, 0);
	assert.match(texts().at(-1), /用法/);
});

test('/clear 重建話題、保留備註並刪除 Bot 訊息', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '您好' }) });
	await send({ message: inTopic(thread, { text: '/note 重要' }) });
	await send({ message: inTopic(thread, { text: '/clear' }) });
	assert.equal(of('deleteMessages').length, 0);
	assert.equal(of('deleteForumTopic').length, 0);
	assert.equal(of('createForumTopic').length, 0);
	const button = of('sendMessage').at(-1).reply_markup.inline_keyboard[0][0].callback_data;
	const press = (from, id = 50) => ({
		callback_query: {
			id: 'q',
			from: { id: from },
			data: button,
			message: { message_id: id, message_thread_id: thread, chat: { id: GROUP } },
		},
	});
	await send(press(USER));
	assert.equal(of('deleteForumTopic').length, 0);
	// 連按兩下：第二次刪除確認訊息會失敗，不會再清空一次
	const gone = new Set();
	respond = (method, body) => {
		if (method !== 'deleteMessage') return undefined;
		if (gone.has(body.message_id)) return { ok: false, description: 'Bad Request: message to delete not found' };
		gone.add(body.message_id);
		return { ok: true, result: true };
	};
	await send(press(ADMIN), press(ADMIN));
	assert.equal(of('deleteForumTopic').length, 1);
	assert.equal(of('createForumTopic').length, 1);
	assert.equal(of('deleteMessages')[0].message_ids.length, 1);
	assert.equal(of('deleteForumTopic')[0].message_thread_id, thread);
	const fresh = of('sendMessage').at(-1).message_thread_id;
	assert.notEqual(fresh, thread);
	await send({ message: inTopic(fresh, { text: '/notes' }) });
	assert.match(texts().at(-1), /重要/);
});

test('封鎖後 /help 可解除封鎖，點擊後原選單能再次封鎖', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/ban' }) });
	await send({ message: inTopic(thread, { text: '/help' }) });
	let markup = of('sendMessage').at(-1).reply_markup;
	for (const action of ['unban', 'ban']) {
		const button = markup.inline_keyboard[1][1];
		assert.equal(button.callback_data, `${action}:${uid}`);
		assert.equal(button.text, action === 'ban' ? '🚫 封鎖' : '✅ 解除封鎖');
		const message = inTopic(thread, { reply_markup: markup });
		await send({ callback_query: { id: action, from: { id: ADMIN }, data: button.callback_data, message } });
		const edit = of('editMessageReplyMarkup').at(-1);
		assert.equal(edit.message_id, message.message_id);
		markup = edit.reply_markup;
	}
	assert.equal(markup.inline_keyboard[1][1].callback_data, `unban:${uid}`);
});

test('封鎖立即生效，且非管理員不能操作', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/ban', from: { id: 2, first_name: 'Staff' } }) });
	await send({ callback_query: { id: 'q', from: { id: 2 }, data: `ban:${uid}`, message: inTopic(thread) } });
	await send({ message: fromUser({ text: '還能傳' }) });
	assert.equal(of('copyMessage').length, 1);
	await send({ callback_query: { id: 'q', from: { id: ADMIN }, data: `ban:${uid}`, message: inTopic(thread) } });
	await send({ message: fromUser({ text: '不能傳' }) });
	assert.equal(of('copyMessage').length, 1);
	assert.match(texts().at(-1), /已被封鎖/);
});

test('沿用舊版 KV 資料', async () => {
	const kv = await mf.getKVNamespace('SUPPORT_KV');
	await kv.put(`topic:${uid}`, '77');
	await kv.put('thread:77', String(uid));
	await kv.put(`verify:${uid}`, '1');
	await kv.put('note:77:1700000000000', JSON.stringify({ author: 'A', text: '舊備註', ts: 1700000000000 }));
	await send({ message: fromUser({ text: 'hi' }) });
	assert.equal(of('createForumTopic').length, 0);
	assert.equal(of('copyMessage')[0].message_thread_id, 77);
	await send({ message: inTopic(77, { text: '/notes' }) });
	assert.match(texts().at(-1), /舊備註/);
});

test('管理員私訊指令', async () => {
	const admin = (text) => ({ message: { ...fromUser({ text }), chat: { id: ADMIN, type: 'private' }, from: { id: ADMIN } } });
	await send(admin(`/send ${uid} 第一行\n第二行`));
	assert.equal(of('sendMessage')[0].text, '第一行\n第二行');
	await send(admin(`/who ${uid}`));
	assert.match(texts().at(-1), /註冊（推測）/);
	await send(admin('/stats'));
	assert.match(texts().at(-1), /統計/);
});

test('點圖案驗證：答對後補送先前的訊息', async () => {
	await withConfig({ VERIFY_MODE: 'quiz' }, async () => {
		const words = TEXTS['zh-TW'].quizWords.split(',');
		const first = fromUser({ text: '有貨嗎' });
		await send({ message: first });
		assert.equal(of('copyMessage').length, 0);
		const answerFor = (body) => {
			const right = words.findIndex((w) => body.text.includes(`「${w}」`));
			const all = body.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
			return { right: all.find((d) => d.endsWith(`:${right}`)), wrong: all.find((d) => !d.endsWith(`:${right}`)) };
		};
		const tap = (data) => ({
			callback_query: { id: 'q', from: { id: uid, language_code: 'zh-TW' }, data, message: { message_id: 1, chat: { id: uid } } },
		});
		await send(tap(answerFor(of('sendMessage').at(-1)).wrong));
		assert.equal(of('copyMessage').length, 0);
		await send(tap(answerFor(of('sendMessage').at(-1)).right));
		assert.equal(of('copyMessage')[0].message_id, first.message_id);
		assert.match(texts().at(-1), /已轉給客服/);
	});
});

test('點圖案驗證：連錯三次會鎖定', async () => {
	await withConfig({ VERIFY_MODE: 'quiz' }, async () => {
		const words = TEXTS['zh-TW'].quizWords.split(',');
		await send({ message: fromUser({ text: 'hi' }) });
		for (let i = 0; i < 3; i++) {
			const body = of('sendMessage').at(-1);
			const right = words.findIndex((w) => body.text.includes(`「${w}」`));
			const data = body.reply_markup.inline_keyboard.flat().find((b) => !b.callback_data.endsWith(`:${right}`)).callback_data;
			await send({
				callback_query: { id: 'q', from: { id: uid, language_code: 'zh-TW' }, data, message: { message_id: 1, chat: { id: uid } } },
			});
		}
		await send({ message: fromUser({ text: 'hi' }) });
		assert.match(texts().at(-1), /10 分鐘/);
	});
});

test('相簿整組轉發，任一張說明是指令時整組不外流', async () => {
	const thread = await openedTopic();
	const album = (make, id, captions) => captions.map((caption) => ({ message: make({ photo: [{}], media_group_id: id, caption }) }));
	const mine = album(fromUser, 'a', ['照片', undefined, undefined]);
	await send(...mine);
	await new Promise((r) => setTimeout(r, 1600));
	await settle();
	assert.deepEqual(
		of('copyMessages')[0].message_ids,
		mine.map((u) => u.message.message_id),
	);
	calls = [];
	await send(
		...album((x) => inTopic(thread, x), 'b', [undefined, '/note 內部', undefined]),
		...album((x) => inTopic(thread, x), 'c', ['型錄', undefined]),
	);
	await new Promise((r) => setTimeout(r, 1600));
	await settle();
	assert.equal(of('copyMessages').length, 1);
	assert.equal(of('copyMessages')[0].message_ids.length, 2);
	assert.equal(copiesToUser().length, 0);
});

test('/close 通知客人，客人再傳訊息時自動重新開啟', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/close' }) });
	assert.ok(of('sendMessage').some((b) => b.chat_id === uid && /已結束/.test(b.text)));
	assert.equal(of('closeForumTopic').length, 1);
	await send({ message: fromUser({ text: '還有問題' }) });
	assert.equal(of('reopenForumTopic').length, 1);
	assert.equal(of('copyMessage').length, 1);
});

test('/trust 免驗證，/clearverify 取消', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/clearverify' }) });
	await send({ message: inTopic(thread, { text: '/trust' }) });
	calls = [];
	await send({ message: fromUser({ text: 'a' }) });
	assert.equal(of('copyMessage').length, 1);
	await send({ message: inTopic(thread, { text: '/clearverify' }) });
	await send({ message: fromUser({ text: 'b' }) });
	assert.equal(of('copyMessage').length, 1);
});

test('洗版時只提醒一次，超過的訊息不轉發', async () => {
	await openedTopic();
	await withConfig({ RATE_LIMIT: '3' }, async () => {
		for (let i = 0; i < 5; i++) await send({ message: fromUser({ text: String(i) }) });
		assert.equal(of('copyMessage').length, 2); // 開話題時已用掉一則
		assert.equal(texts().filter((x) => /太快/.test(x)).length, 1);
	});
});

test('非營業時間自動回覆，短時間內只回一次', async () => {
	await openedTopic();
	const hour = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format());
	const pad = (h) => String((h + 24) % 24).padStart(2, '0');
	await withConfig({ BUSINESS_HOURS: `${pad(hour + 3)}:00-${pad(hour + 4)}:00`, AWAY_TEXT: '打烊了' }, async () => {
		await send({ message: fromUser({ text: 'a' }) });
		await send({ message: fromUser({ text: 'b' }) });
		assert.equal(of('copyMessage').length, 2);
		assert.equal(texts().filter((x) => x === '打烊了').length, 1);
	});
});

test('依客人的語言回覆，並可用 /lang 切換', async () => {
	const from = { id: uid, first_name: 'Test', language_code: 'en' };
	await send({ message: fromUser({ text: 'hi', from }) });
	assert.match(texts().at(-1), /quick check/);
	await send({ message: fromUser({ text: '/lang', from }) });
	await send({ callback_query: { id: 'q', from, data: 'lang:ja', message: { message_id: 1, chat: { id: uid } } } });
	await send({ message: fromUser({ text: 'hi', from }) });
	assert.match(texts().at(-1), /確認/);
});

test('/cleanup 只清理已刪除的話題，客人下次傳訊息會重建', async () => {
	const thread = await openedTopic();
	respond = (method, body) =>
		method === 'editForumTopic' && body.message_thread_id === thread
			? { ok: false, description: 'Bad Request: TOPIC_ID_INVALID' }
			: undefined;
	const admin = { chat: { id: ADMIN, type: 'private' }, from: { id: ADMIN } };
	await send({ message: { ...fromUser({ text: '/cleanup' }), ...admin } });
	assert.match(texts().at(-1), /清理 1 個/);
	await send({ message: fromUser({ text: 'x' }) });
	assert.equal(of('createForumTopic').length, 1);
});

test('連續輸錯密碼會鎖定該 IP，正確密碼也要等，其他 IP 不受影響', async () => {
	const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => setup('GET', undefined, `guess-${i}`, '198.51.100.7')));
	const count = (status) => tries.filter((r) => r.status === status).length;
	assert.deepEqual([count(403), count(429)], [5, 7]);
	assert.equal((await setup('GET', undefined, ADMIN_KEY, '198.51.100.7')).status, 429);
	assert.equal((await setup('GET', undefined, ADMIN_KEY, '198.51.100.8')).status, 200);
	// IPv6 更換後半段仍算同一個來源
	for (let i = 0; i < 5; i++) await setup('GET', undefined, 'x', `2001:db8:1:2:${i}::1`);
	assert.equal((await setup('GET', undefined, ADMIN_KEY, '2001:db8:1:2:9::1')).status, 429);
});

test('更改客服群組時通知原本的群組', async () => {
	await setup('POST', { SUPPORT_CHAT_ID: '-100777777' });
	const notice = of('sendMessage').find((b) => b.chat_id === GROUP);
	await setup('POST', { SUPPORT_CHAT_ID: String(GROUP) });
	assert.match(notice.text, /-100777777/);
	calls = [];
	await setup('POST', { SHOP_NAME: '<b>小店' });
	assert.equal(of('sendMessage').length, 0);
});

test('更換群組後，相同的話題與訊息編號不會對應到舊群組的客人；換回後沿用舊話題', async () => {
	const NEW = -100222222;
	const alice = uid;
	const aliceThread = await openedTopic();
	const aliceMsg = fromUser({ text: '舊群組的訊息' });
	await send({ message: aliceMsg });
	const inNew = (extra) => ({ ...inTopic(aliceThread, extra), chat: { id: NEW, type: 'supergroup' } });
	try {
		await setup('POST', { SUPPORT_CHAT_ID: String(NEW) });
		calls = [];
		// 新群組裡編號相同、但還沒有客人的話題
		await send({ message: inNew({ text: '不該送出' }) });
		assert.equal(of('copyMessage').length, 0);

		// 新客人在新群組剛好拿到相同的話題編號
		uid += 1000;
		const bob = uid;
		respond = (method) => (method === 'createForumTopic' ? { ok: true, result: { message_thread_id: aliceThread } } : undefined);
		assert.equal(await openedTopic(), aliceThread);
		respond = () => undefined;
		await send({ message: inNew({ text: '給新客人' }) });
		assert.deepEqual(
			of('copyMessage').map((b) => b.chat_id),
			[bob],
		);

		// 舊客人編輯舊訊息不會改到新群組；傳新訊息會在新群組開新話題，回覆也送得到
		uid = alice;
		calls = [];
		await send({ edited_message: { ...aliceMsg, text: '改過' } });
		assert.equal(of('editMessageText').length, 0);
		await send({ message: fromUser({ text: '我又來了' }) });
		assert.equal(of('createForumTopic')[0].chat_id, NEW);
		const copy = of('copyMessage')[0];
		assert.equal(copy.chat_id, NEW);
		calls = [];
		await send({ message: { ...inNew({ text: '回覆舊客人' }), message_thread_id: copy.message_thread_id } });
		assert.deepEqual(
			of('copyMessage').map((b) => b.chat_id),
			[alice],
		);
	} finally {
		uid = alice;
		await setup('POST', { SUPPORT_CHAT_ID: String(GROUP) });
	}
	calls = [];
	await send({ message: fromUser({ text: '換回來' }) });
	assert.equal(of('createForumTopic').length, 0);
	assert.equal(of('copyMessage')[0].message_thread_id, aliceThread);
	calls = [];
	await send({ message: inTopic(aliceThread, { text: '好的' }) });
	assert.deepEqual(
		of('copyMessage').map((b) => b.chat_id),
		[alice],
	);
});
test('雙向圖片原地清空說明、替換及加說明，不產生新副本', async () => {
	const thread = await openedTopic();
	for (const make of [fromUser, (x) => inTopic(thread, x)]) {
		const msg = make({ photo: [{ file_id: 'one' }], caption: 'old' });
		await send({ message: msg });
		const id = nextId - 1;
		for (const [file, caption] of [
			['one', undefined],
			['two', undefined],
			['three', 'new'],
		]) {
			await send({ edited_message: { ...msg, photo: [{ file_id: file }], caption } });
			const edit = of('editMessageMedia').at(-1);
			assert.equal(edit.message_id, id);
			assert.equal(edit.media.media, file);
			assert.equal(edit.media.caption, caption ?? '');
			assert.equal(!!edit.reply_markup, make === fromUser);
		}
	}
	assert.equal(of('copyMessage').length, 2);
	assert.equal(of('editMessageMedia').length, 6);
});
test('清空可取消，逾時及舊按鈕不能執行', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/clear' }) });
	const buttons = of('sendMessage').at(-1).reply_markup.inline_keyboard.flat();
	assert.ok(Number(buttons[0].callback_data.split(':')[2]) > Date.now());
	for (const data of [buttons[1].callback_data, 'clear:' + uid + ':1', 'clear:' + uid]) {
		await send({ callback_query: { id: 'q', from: { id: ADMIN }, data, message: inTopic(thread) } });
	}
	assert.equal(of('deleteForumTopic').length, 0);
	assert.equal(of('createForumTopic').length, 0);
	assert.equal(of('deleteMessage').length, 3);
});
test('資訊卡切換信任及結束，取消信任保留驗證', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/who' }) });
	let markup = of('sendMessage').at(-1).reply_markup;
	for (const [act, next] of [
		['trust', 'untrust'],
		['untrust', 'trust'],
		['close', 'open'],
		['open', 'close'],
	]) {
		const data = act + ':' + uid;
		assert.ok(markup.inline_keyboard.flat().some((b) => b.callback_data === data));
		await send({ callback_query: { id: act, from: { id: ADMIN }, data, message: inTopic(thread, { reply_markup: markup }) } });
		const edit = of('editMessageText').at(-1);
		markup = edit.reply_markup;
		assert.ok(markup.inline_keyboard.flat().some((b) => b.callback_data === next + ':' + uid));
		if (act === 'untrust') assert.match(edit.text, /已通過/);
	}
});
test('四語文字設定、共用回退與時區選單', async () => {
	const html = await (await mf.dispatchFetch('https://bot.test/setup?lang=zh-TW')).text();
	assert.match(html, /list="zones"/);
	for (const lang of ['ZH_TW', 'ZH_CN', 'JA', 'EN'])
		for (const key of ['WELCOME_TEXT', 'AWAY_TEXT']) assert.ok(html.includes('name="' + key + '_' + lang + '"'));
	await withConfig(
		{
			WELCOME_TEXT: 'shared',
			WELCOME_TEXT_JA: 'jp',
			AWAY_TEXT_JA: 'away-jp',
			TIME_ZONE: 'UTC',
			BUSINESS_HOURS: '00:00-00:00',
			BUSINESS_DAYS: String(((new Date().getUTCDay() + 2) % 7) + 1),
			VERIFY_MODE: 'off',
		},
		async () => {
			await send({ message: fromUser({ text: '/start' }) });
			assert.equal(texts().at(-1), 'shared');
			await send({ callback_query: { id: 'q', from: { id: uid }, data: 'lang:ja', message: { message_id: 1, chat: { id: uid } } } });
			await send({ message: fromUser({ text: '/start' }) });
			assert.equal(texts().at(-1), 'jp');
			await send({ message: fromUser({ text: 'hello' }) });
			assert.equal(texts().at(-1), 'away-jp');
		},
	);
});
test('help 結束及重開會更新原按鈕', async () => {
	const thread = await openedTopic();
	await send({ message: inTopic(thread, { text: '/help' }) });
	let markup = of('sendMessage').at(-1).reply_markup;
	for (const action of ['close', 'open']) {
		const data = markup.inline_keyboard[1][0].callback_data;
		assert.equal(data, action + ':' + uid);
		await send({ callback_query: { id: action, from: { id: ADMIN }, data, message: inTopic(thread, { reply_markup: markup }) } });
		markup = of('editMessageReplyMarkup').at(-1).reply_markup;
	}
	assert.equal(markup.inline_keyboard[1][0].callback_data, 'close:' + uid);
});
test('同一 update 同時送兩次只處理一次，暫時錯誤只重試一次', async () => {
	await openedTopic();
	const event = { update_id: 9123, message: fromUser({ text: 'hello' }) };
	let attempts = 0;
	respond = (m) => m === 'copyMessage' && ++attempts === 1 && { ok: false, error_code: 503, description: 'unavailable' };
	await send(event, event);
	await new Promise((resolve) => setTimeout(resolve, 400));
	assert.equal(attempts, 2);
	await send(event);
	assert.equal(attempts, 2);
});
test('驗證暫存上限與部分失敗明細', async () => {
	const batch = Array.from({ length: 6 }, () => fromUser({ text: 'a' }));
	for (const message of batch) await send({ message });
	assert.match(texts().at(-1), /最多暫存 5/);
	respond = (m, b) => m === 'copyMessage' && b.message_id === batch[1].message_id && { ok: false, description: 'cannot copy' };
	await verify();
	await settle();
	assert.equal(of('copyMessage').length, 5);
	assert.match(texts().at(-1), /4\/5.*第 2/);
	await verify();
	await settle();
	assert.equal(of('copyMessage').length, 5);
});
test('備註分頁、確認刪除及舊按鈕不能刪新備註', async () => {
	const thread = await openedTopic();
	const cmd = (text) => send({ message: inTopic(thread, { text }) });
	const press = (data) => send({ callback_query: { id: 'q', from: { id: ADMIN }, data, message: inTopic(thread) } });
	for (let n = 1; n <= 6; n++) await cmd('/note item' + n);
	await cmd('/notes');
	assert.match(texts().at(-1), /1\/2/);
	assert.doesNotMatch(texts().at(-1), /item1/);
	await press('page:' + uid + ':1');
	assert.match(texts().at(-1), /item1/);
	await press('remove:' + uid + ':6');
	assert.match(texts().at(-1), /確定刪除/);
	await press('deleteNote:' + uid + ':6');
	assert.match(texts().at(-1), /已刪除/);
	await cmd('/note new');
	await press('deleteNote:' + uid + ':6');
	await cmd('/notes');
	assert.match(texts().at(-1), /#7 .*new/);
	assert.doesNotMatch(texts().at(-1), /item6/);
});
test('登入鎖定提供實際剩餘時間', async () => {
	const ip = '192.0.2.73';
	for (let n = 0; n < 5; n++) await setup('GET', undefined, 'bad', ip);
	const res = await setup('GET', undefined, ADMIN_KEY, ip);
	assert.equal(res.status, 429);
	const { retryAfter } = await res.json();
	assert.ok(retryAfter > 0 && retryAfter <= 900);
	assert.equal(res.headers.get('Retry-After'), String(retryAfter));
});
test('兩階段登入、單次碼、多位管理員、客服名單', async (t) => {
	const instance = new Miniflare({ ...options, bindings: { ...options.bindings, SETUP_ADMIN_IDS: '123,456', SUPPORT_STAFF_IDS: '1' } });
	t.after(() => instance.dispose());
	const api = (headers = {}, method = 'GET') =>
		instance.dispatchFetch('https://bot.test/api/setup', {
			method,
			headers: { Authorization: 'Bearer ' + encodeURIComponent(ADMIN_KEY), 'CF-Connecting-IP': '192.0.2.123', ...headers },
		});
	const requestCode = async (id) => {
		calls = [];
		await instance.dispatchFetch('https://bot.test/webhook', {
			method: 'POST',
			headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET },
			body: JSON.stringify({ message: fromUser({ text: '/admin', from: { id }, chat: { type: 'private', id } }) }),
		});
		await settle();
		return texts()
			.at(-1)
			?.match(/<code>(.+)<\/code>/)?.[1];
	};
	assert.equal(await requestCode(789), undefined);
	for (const id of [123, 456]) {
		const first = await api();
		assert.equal(first.status, 202);
		const info = await first.json();
		assert.equal(info.config, undefined);
		const code = await requestCode(id);
		assert.ok(code);
		const headers = { 'X-Setup-Challenge': info.challenge, 'X-Setup-Code': code };
		const result = await api(headers);
		assert.equal(result.status, 200);
		assert.equal((await api(headers)).status, 403);
		assert.equal((await api({}, 'POST')).status, 403);
		const session = { 'X-Setup-Session': result.headers.get('X-Setup-Session') };
		assert.equal((await api(session)).status, 200);
		assert.equal((await api({ ...session, 'X-Setup-Action': 'logout' }, 'POST')).status, 200);
		assert.equal((await api(session)).status, 403);
	}
	const kv = await instance.getKVNamespace('SUPPORT_KV');
	await kv.put('thread:' + GROUP + ':123', '456');
	calls = [];
	for (const id of [2, 1]) {
		await instance.dispatchFetch('https://bot.test/webhook', {
			method: 'POST',
			headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET },
			body: JSON.stringify({ message: inTopic(123, { text: 'test', from: { id } }) }),
		});
		await settle();
	}
	assert.equal(of('copyMessage').length, 1);
});
test('中斷前核對 Webhook 所屬網址，不移除其他部署', async () => {
	let url = 'https://another.test/webhook';
	respond = (m) => m === 'getWebhookInfo' && { ok: true, result: { url } };
	assert.equal((await setup('DELETE')).status, 409);
	assert.equal(of('deleteWebhook').length, 0);
	url = 'https://bot.test/webhook';
	assert.ok((await (await setup('DELETE')).json()).ok);
	assert.equal(of('deleteWebhook').length, 1);
});

/** 直接觸發待辦清單的排程，不必真的等待。 */
async function runRecovery(instance, prepare = 'UPDATE jobs SET due = 0') {
	const ns = await instance.getDurableObjectNamespace('USER_STATE');
	const inbox = ns.get(ns.idFromName('updates'));
	return (await inbox.fetch('https://do.test/', { method: 'POST', body: prepare })).json();
}
const recoveryScript = `
import worker, { UserState as Base } from './index.js';
export default worker;
export class UserState extends Base {
	async fetch(request) {
		this.sql.exec(await request.text());
		await this.alarm();
		return Response.json(this.sql.exec('SELECT * FROM jobs').toArray());
	}
}`;
test('中斷或限速過久的訊息會自動補送，不重複、不存內容，最後才通知失敗', async (t) => {
	const { scriptPath, ...rest } = options;
	const instance = new Miniflare({
		...rest,
		scriptPath: `${root}recovery-fixture.js`,
		script: recoveryScript,
		bindings: { ...options.bindings, VERIFY_MODE: 'off' },
	});
	t.after(() => instance.dispose());
	let update = 77000;
	const hook = async (...messages) => {
		await Promise.all(
			messages.map((message) =>
				instance.dispatchFetch('https://bot.test/webhook', {
					method: 'POST',
					headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET },
					body: JSON.stringify({ update_id: update++, message }),
				}),
			),
		);
		await settle();
	};
	const limited = { ok: false, error_code: 429, description: 'Too Many Requests', parameters: { retry_after: 300 } };
	const keep = 'UPDATE jobs SET due = due';

	// 正常送達後清單是空的
	await hook(fromUser({ text: '一般訊息' }));
	const thread = of('copyMessage')[0].message_thread_id;
	assert.deepEqual(await runRecovery(instance, keep), []);

	// 限速過久：先不通知，也不存內容；恢復後只補送一次
	calls = [];
	respond = (m) => m === 'copyMessage' && limited;
	await hook(fromUser({ text: '機密內容' }));
	let jobs = await runRecovery(instance, keep);
	assert.equal(jobs.length, 1);
	assert.ok(!JSON.stringify(jobs).includes('機密內容'));
	assert.equal(texts().length, 0);
	respond = () => undefined;
	calls = [];
	assert.deepEqual(await runRecovery(instance), []);
	assert.equal(of('copyMessage').length, 1);
	assert.equal(of('copyMessage')[0].message_thread_id, thread);

	// 客服回覆也會補送
	respond = (m) => m === 'copyMessage' && limited;
	await hook(inTopic(thread, { text: '回覆' }));
	respond = () => undefined;
	calls = [];
	assert.deepEqual(await runRecovery(instance), []);
	assert.equal(copiesToUser().length, 1);

	// 已送達但待辦沒清掉（收尾時當掉）：不重複傳送
	const sent = fromUser({ text: 'x' });
	await hook(sent);
	calls = [];
	const item = JSON.stringify({ message_id: sent.message_id, chat: { id: uid }, from: { id: uid } });
	assert.deepEqual(await runRecovery(instance, `INSERT INTO jobs VALUES ('k', NULL, '${item}', 0, 0)`), []);
	assert.equal(of('copyMessage').length, 0);

	// 相簿整組補送；含指令的相簿不外流
	respond = (m) => m === 'copyMessages' && limited;
	const album = (id, caption) =>
		[1, 2].map((n) => fromUser({ media_group_id: id, photo: [{ file_id: 'p' + n }], ...(n === 2 && { caption }) }));
	await hook(...album('g1', '說明'));
	await new Promise((r) => setTimeout(r, 1600));
	await settle();
	assert.equal((await runRecovery(instance, keep)).length, 2);
	respond = () => undefined;
	calls = [];
	assert.deepEqual(await runRecovery(instance), []);
	assert.deepEqual(
		of('copyMessages').map((b) => b.message_ids.length),
		[2],
	);
	calls = [];
	const secret = [1, 2].map((n) => ({
		key: 's' + n,
		item: JSON.stringify({ message_id: 90 + n, message_thread_id: thread, chat: { id: GROUP }, from: { id: ADMIN }, command: n === 2 }),
	}));
	const rows = secret.map(({ key, item }) => `('${key}', 'g2', '${item}', 0, 0)`).join();
	assert.deepEqual(await runRecovery(instance, `INSERT INTO jobs VALUES ${rows}`), []);
	assert.equal(of('copyMessages').length + of('copyMessage').length, 0);

	// 一直失敗：最後一次才通知客人，並移出清單
	respond = (m) => m === 'copyMessage' && limited;
	await hook(fromUser({ text: 'y' }));
	calls = [];
	for (let n = 1; n <= 3; n++) assert.equal((await runRecovery(instance)).length, 1);
	assert.equal(texts().length, 0);
	assert.deepEqual(await runRecovery(instance), []);
	assert.match(texts()[0], /未能送達/);
});
test('驗證後補送遇到限速時改為排程，不誤報失敗', async () => {
	await send({ message: fromUser({ text: 'a' }) });
	respond = (m) => m === 'copyMessage' && { ok: false, error_code: 429, description: 'slow', parameters: { retry_after: 300 } };
	await verify();
	await settle();
	assert.match(texts().at(-1), /1 則暫時送不出去/);
});
