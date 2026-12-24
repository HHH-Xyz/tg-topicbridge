import { DurableObject } from 'cloudflare:workers';
import { recover } from './recover.js';
import { RetryLater } from './relay.js';
import { tg } from './telegram.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAP_TTL_MS = 30 * DAY_MS;
const ALBUM_WAIT_MS = 1500;
const AWAY_EVERY_MS = 6 * 60 * 60 * 1000;
const QUIZ_TRIES = 3;
const QUIZ_LOCK_MS = 10 * 60 * 1000;
const QUIZ_SIZE = 6;
const MAX_PENDING = 5;
const PENDING_TTL = 30 * 60_000;
// 背景工作最多約 30 秒，90 秒後仍在清單上的就是中斷了
const JOB_WAIT_MS = 90_000;
const JOB_TRIES = 4;
const JOB_BATCH = 10;
const LOGIN_TRIES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;

/**
 * 每位客人一個 Durable Object，保存驗證、封鎖、語言、Topic、訊息對應與備註。
 * 相較 KV：讀寫立即一致，且同一位客人的 Topic 建立會排隊，不會重複建立。
 * 話題與訊息編號只在同一個群組內唯一，所以都連同群組 ID（group）記錄，更換客服群組時不會對應到別的客人。
 * KV 只保留 thread: 反向索引，以及給 /stats 計數用的 topic: / ban: / verify:。
 */
export class UserState extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		this.sql = ctx.storage.sql;
		this.queue = Promise.resolve();
		this.albums = new Map();
		this.sql.exec(`
			CREATE TABLE IF NOT EXISTS transient (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires INTEGER NOT NULL);
			CREATE INDEX IF NOT EXISTS transient_expiry ON transient(expires);
			CREATE TABLE IF NOT EXISTS jobs (key TEXT PRIMARY KEY, album TEXT, item TEXT NOT NULL, tries INTEGER NOT NULL, due INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS messages (
				user_msg INTEGER PRIMARY KEY,
				chat TEXT NOT NULL,
				topic_msg INTEGER NOT NULL,
				thread INTEGER NOT NULL,
				from_user INTEGER NOT NULL,
				ts INTEGER NOT NULL
			);
			CREATE INDEX IF NOT EXISTS messages_topic ON messages (topic_msg);
			CREATE TABLE IF NOT EXISTS logins (ip TEXT PRIMARY KEY, tries INTEGER NOT NULL, since INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS note_ids (id INTEGER PRIMARY KEY AUTOINCREMENT);
CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, author TEXT, text TEXT, ts INTEGER);
		`);
	}

	/** 補送中斷的訊息，並自動刪除到期的訊息對應與登入紀錄，不必等下一則訊息。 */
	async alarm() {
		await this.#runJobs();
		const now = Date.now();
		this.sql.exec('DELETE FROM transient WHERE expires <= ?', now);
		const { expires } = this.sql.exec('SELECT MIN(expires) AS expires FROM transient').one();
		if (expires) await this.#cleanAt(expires);
		this.sql.exec('DELETE FROM messages WHERE ts <= ?', now - MAP_TTL_MS);
		this.sql.exec('DELETE FROM logins WHERE since <= ?', now - LOGIN_LOCK_MS);
		const { ts } = this.sql.exec('SELECT MIN(ts) AS ts FROM messages').one();
		const { since } = this.sql.exec('SELECT MIN(since) AS since FROM logins').one();
		if (ts) await this.#cleanAt(ts + MAP_TTL_MS);
		if (since) await this.#cleanAt(since + LOGIN_LOCK_MS);
		const { due } = this.sql.exec('SELECT MIN(due) AS due FROM jobs').one();
		if (due) await this.#cleanAt(Math.max(due, now + 1000));
	}

	/** 列入待辦：只存訊息編號與寄件人名稱，不存內容。由名為 updates 的物件統一記錄。 */
	async addJobs(jobs) {
		const due = Date.now() + JOB_WAIT_MS;
		for (const { key, item } of jobs) {
			const album = item.media_group_id ? `${item.chat.id}:${item.media_group_id}` : null;
			this.sql.exec('INSERT OR IGNORE INTO jobs VALUES (?, ?, ?, 0, ?)', key, album, JSON.stringify(item), due);
		}
		await this.#cleanAt(due);
	}

	finishJobs(keys) {
		for (const key of keys) this.sql.exec('DELETE FROM jobs WHERE key = ?', key);
	}

	/** Telegram 要求等待，或暫時故障時，延後再送。 */
	async postponeJobs(keys, seconds) {
		const due = Date.now() + Math.min(Math.max(seconds + 1, 30), 600) * 1000;
		for (const key of keys) this.sql.exec('UPDATE jobs SET due = ? WHERE key = ?', due, key);
		await this.#cleanAt(due);
	}

	async #runJobs() {
		const due = this.sql.exec('SELECT key, album FROM jobs WHERE due <= ? ORDER BY due, rowid LIMIT ?', Date.now(), JOB_BATCH).toArray();
		const done = new Set();
		for (const { key, album } of due) {
			if (done.has(album ?? key)) continue;
			done.add(album ?? key);
			const rows = this.sql.exec('SELECT key, item, tries FROM jobs WHERE key = ? OR album = ?', key, album).toArray();
			if (!rows.length) continue;
			const keys = rows.map((r) => r.key);
			const tries = Math.max(...rows.map((r) => r.tries)) + 1;
			if (tries > JOB_TRIES) {
				this.finishJobs(keys);
				continue;
			}
			// 先記錄次數與下次時間，補送途中再次中斷也不會無限重試
			for (const k of keys) this.sql.exec('UPDATE jobs SET tries = ?, due = ? WHERE key = ?', tries, Date.now() + tries * JOB_WAIT_MS, k);
			const items = rows.map((r) => JSON.parse(r.item)).sort((a, b) => a.message_id - b.message_id);
			try {
				await recover(this.env, items, tries === JOB_TRIES);
				this.finishJobs(keys);
			} catch (e) {
				if (e instanceof RetryLater) await this.postponeJobs(keys, e.seconds);
				else console.error('recover failed:', e.message);
			}
		}
	}

	#read(key) {
		const row = this.sql.exec('SELECT value FROM transient WHERE key=? AND expires>?', key, Date.now()).toArray()[0];
		return row && JSON.parse(row.value);
	}

	#store(key, value, expires) {
		this.sql.exec('INSERT OR REPLACE INTO transient VALUES (?,?,?)', key, JSON.stringify(value), expires);
		return this.#cleanAt(expires);
	}

	/** 同一則更新只處理一次。job 有值時同時列入待辦，送達後才移除。 */
	async claimUpdate(id, job = null) {
		const key = 'update:' + id;
		if (this.#read(key)) return false;
		await this.#store(key, 1, Date.now() + DAY_MS);
		if (job) await this.addJobs([job]);
		return true;
	}

	async issueCode(uid, digest) {
		await this.#store('code:' + uid, digest, Date.now() + 300000);
	}
	async startLogin(ip, digest) {
		await this.#store('challenge:' + digest, ip, Date.now() + 300000);
	}
	async completeLogin(ip, challenge, uid, code, session) {
		const key = 'challenge:' + challenge;
		if (this.#read(key) !== ip || !this.consumeCode(uid, code)) return false;
		this.sql.exec('DELETE FROM transient WHERE key=?', key);
		await this.#store('session:' + session, { uid, ip }, Date.now() + 900000);
		return true;
	}
	revokeSession(digest) {
		this.sql.exec('DELETE FROM transient WHERE key=?', 'session:' + digest);
	}
	sessionOwner(ip, digest) {
		const session = this.#read('session:' + digest);
		return session?.ip === ip ? session.uid : null;
	}

	consumeCode(uid, digest) {
		const key = 'code:' + uid;
		if (this.#read(key) !== digest) return false;
		this.sql.exec('DELETE FROM transient WHERE key=?', key);
		return true;
	}

	async #cleanAt(time) {
		const planned = await this.ctx.storage.getAlarm();
		if (!planned || planned > time) await this.ctx.storage.setAlarm(time);
	}

	/** 讀取狀態；第一次使用時匯入舊版 Bot 存在 KV 的資料。舊版沒有記錄群組，所屬群組由環境變數 LEGACY_CHAT_ID 或 SUPPORT_CHAT_ID 決定；都沒有時不匯入話題。 */
	async #load(uid) {
		let state = await this.ctx.storage.get('state');
		if (state?.pending) {
			// 舊格式沒有到期時間與目的群組，避免將過期訊息轉給新群組。
			delete state.pending;
			await this.ctx.storage.put('state', state);
		}
		if (state) return state;
		const kv = this.env.SUPPORT_KV;
		const [thread, verified, banned, joined] = await Promise.all(['topic', 'verify', 'ban', 'join'].map((k) => kv.get(`${k}:${uid}`)));
		const notes = [];
		if (thread) {
			const { keys } = await kv.list({ prefix: `note:${thread}:` });
			for (const k of keys) {
				const note = await kv.get(k.name, 'json');
				if (note) notes.push(note);
			}
		}
		// 等待 KV 期間，可能已有其他請求完成匯入
		state = await this.ctx.storage.get('state');
		if (state) return state;
		state = {
			topics:
				thread && (this.env.LEGACY_CHAT_ID || this.env.SUPPORT_CHAT_ID)
					? { [this.env.LEGACY_CHAT_ID || this.env.SUPPORT_CHAT_ID]: { threadId: Number(thread), indexed: false } }
					: {},
			verifiedAt: verified ? Date.now() : null,
			trusted: false,
			closed: false,
			lang: null,
			banned: !!banned,
			joinedAt: Number(joined) || null,
		};
		for (const n of notes) this.sql.exec('INSERT INTO notes (author, text, ts) VALUES (?, ?, ?)', n.author, n.text, n.ts);
		await this.ctx.storage.put('state', state);
		return state;
	}

	/** change 可以是要合併的欄位，或以目前狀態計算欄位的函式。 */
	async #update(uid, change) {
		await this.#load(uid);
		// 重新讀取後立刻寫入，中間沒有外部 I/O，不會蓋掉其他請求的變更
		const current = await this.ctx.storage.get('state');
		const state = { ...current, ...(typeof change === 'function' ? change(current) : change) };
		await this.ctx.storage.put('state', state);
		return state;
	}

	/** 寫入 KV 索引。失敗（例如額度用完）只記錄，不中斷流程。 */
	async #index(key, value) {
		try {
			await (value === null ? this.env.SUPPORT_KV.delete(key) : this.env.SUPPORT_KV.put(key, value));
			return true;
		} catch (e) {
			console.error('KV index failed:', e.message);
			return false;
		}
	}

	/**
	 * 設定網頁的登入限制，由名為 login 的物件統一記錄。
	 * 先計次再比對密碼。准許時回傳 true，鎖定時回傳剩餘秒數。
	 */
	async countLogin(ip) {
		const now = Date.now();
		const [row] = this.sql.exec('SELECT tries, since FROM logins WHERE ip = ?', ip).toArray();
		const active = row && now - row.since < LOGIN_LOCK_MS;
		if (active && row.tries >= LOGIN_TRIES) return Math.ceil((row.since + LOGIN_LOCK_MS - now) / 1000);
		this.sql.exec('INSERT OR REPLACE INTO logins (ip, tries, since) VALUES (?, ?, ?)', ip, active ? row.tries + 1 : 1, now);
		await this.#cleanAt(now + LOGIN_LOCK_MS);
		return true;
	}

	clearLogin(ip) {
		this.sql.exec('DELETE FROM logins WHERE ip = ?', ip);
	}
	releaseLoginAttempt(ip) {
		this.sql.exec('UPDATE logins SET tries=tries-1 WHERE ip=? AND tries>0', ip);
	}

	/** group 有值時，threadId 是客人在該群組的話題。 */
	async getState(uid, group) {
		const state = await this.#load(uid);
		return { ...state, threadId: state.topics?.[group]?.threadId ?? null };
	}

	async #setTopic(uid, group, topic) {
		await this.#update(uid, ({ topics = {} }) => {
			const { [group]: _, ...others } = topics;
			return { topics: topic ? { ...others, [group]: topic } : others };
		});
	}

	/**
	 * 客人傳來一則訊息：記錄首次時間並檢查速度。
	 * over 為 true 時不處理這則訊息；warn 只在每分鐘第一次超過時為 true，避免提示也洗版。
	 */
	async admit(uid, limit, album = null) {
		let state = await this.#load(uid);
		if (!state.joinedAt) state = await this.#update(uid, { joinedAt: Date.now() });
		if (state.trusted) return { ...state, over: false };
		const now = Date.now();
		const rate = this.#read('rate') ?? { since: now, count: 0, album: null };
		// 一組相簿只算一則
		const counted = !album || album !== rate.album;
		if (counted) rate.count++;
		rate.album = album;
		await this.#store('rate', rate, rate.since + 60000);
		return { ...state, over: rate.count > limit, warn: counted && rate.count === limit + 1 };
	}

	async setLang(uid, lang) {
		await this.#update(uid, { lang });
	}

	async setClosed(uid, closed) {
		await this.#update(uid, { closed });
	}

	async setTrusted(uid, trusted = true) {
		await this.#update(uid, { trusted });
	}

	/** 取消驗證時一併取消信任。 */
	async setVerified(uid, verified) {
		await this.#update(uid, verified ? { verifiedAt: Date.now() } : { verifiedAt: null, trusted: false });
		await this.#index(`verify:${uid}`, verified ? '1' : null);
	}

	async setBanned(uid, banned) {
		if (banned) this.sql.exec("DELETE FROM transient WHERE key IN ('pending','quiz')");
		await this.#update(uid, { banned });
		await this.#index(`ban:${uid}`, banned ? '1' : null);
	}

	/** 非營業時間的自動回覆，每 6 小時最多一次。 */
	async shouldSendAway(uid) {
		let due = false;
		await this.#update(uid, ({ awayAt }) => {
			due = !awayAt || Date.now() - awayAt >= AWAY_EVERY_MS;
			return due ? { awayAt: Date.now() } : {};
		});
		return due;
	}

	/** 暫存驗證前傳來的訊息，通過後補送。只存編號與寄件人，不存內容。 */
	async holdMessage(uid, msg) {
		const queue = this.#read('pending') ?? { items: [], expires: Date.now() + PENDING_TTL };
		if (queue.items.some((x) => x.message_id === msg.message_id)) return 'duplicate';
		if (queue.items.length >= MAX_PENDING) {
			if (queue.full) return 'skip';
			queue.full = true;
			await this.#store('pending', queue, queue.expires);
			return 'full';
		}
		queue.items.push(msg);
		await this.#store('pending', queue, queue.expires);
		return 'held';
	}

	async takePending(uid) {
		const taken = this.#read('pending')?.items ?? [];
		this.sql.exec("DELETE FROM transient WHERE key IN ('pending','quiz')");
		return taken.sort((a, b) => a.message_id - b.message_id);
	}

	/** 出一題「點選指定圖案」。wordCount 是圖案總數；鎖定期間回傳 locked。 */
	async newQuiz(wordCount) {
		const old = this.#read('quiz');
		if (old?.lockedUntil > Date.now()) return { locked: true };
		const pool = Array.from({ length: wordCount }, (_, i) => i);
		for (let i = pool.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[pool[i], pool[j]] = [pool[j], pool[i]];
		}
		const options = pool.slice(0, QUIZ_SIZE);
		const answer = options[Math.floor(Math.random() * options.length)];
		const id = crypto.randomUUID().slice(0, 8);
		await this.#store('quiz', { id, answer, wrong: old?.wrong ?? 0 }, Date.now() + PENDING_TTL);
		return { id, options, answer };
	}

	/** 回傳 ok、wrong、locked 或 stale。每題只能回答一次。 */
	async answerQuiz(id, choice) {
		const quiz = this.#read('quiz');
		if (quiz?.lockedUntil > Date.now()) return 'locked';
		if (!quiz || quiz.id !== id) return 'stale';
		if (choice === quiz.answer) {
			this.sql.exec("DELETE FROM transient WHERE key='quiz'");
			return 'ok';
		}
		if (++quiz.wrong < QUIZ_TRIES) {
			await this.#store('quiz', { wrong: quiz.wrong }, Date.now() + PENDING_TTL);
			return 'wrong';
		}
		const lockedUntil = Date.now() + QUIZ_LOCK_MS;
		await this.#store('quiz', { lockedUntil }, lockedUntil);
		return 'locked';
	}

	/**
	 * 相簿的每張圖是分開送達的。第一個呼叫者等待 1.5 秒後取得整組，其餘得到 null。
	 */
	async collectAlbum(key, item) {
		const album = this.albums.get(key);
		if (album) {
			album.push(item);
			return null;
		}
		const items = [item];
		this.albums.set(key, items);
		await new Promise((r) => setTimeout(r, ALBUM_WAIT_MS));
		this.albums.delete(key);
		return items.sort((a, b) => a.message_id - b.message_id);
	}

	/** 話題已不存在時解除綁定；期間若已換成新話題則不動。 */
	async dropTopic(uid, group, threadId) {
		if ((await this.getState(uid, group)).threadId === threadId) {
			await this.#setTopic(uid, group, null);
			await this.#index(`topic:${group}:${uid}`, null);
		}
		await forgetThread(this.env, group, threadId);
		this.sql.exec('DELETE FROM messages WHERE chat = ? AND thread = ?', group, threadId);
	}

	/**
	 * 取得 Topic，沒有就建立。stale 是呼叫端確認已失效的 Topic；
	 * 若其他請求已換成新的，就直接沿用，不會重建兩次。
	 */
	ensureTopic(uid, group, name, stale = null) {
		const run = this.queue.then(() => this.#ensureTopic(uid, group, name, stale));
		this.queue = run.catch(() => {});
		return run;
	}

	async #ensureTopic(uid, group, name, stale) {
		const topic = (await this.#load(uid)).topics?.[group];
		if (topic && topic.threadId !== stale) {
			if (!topic.indexed) await this.#indexTopic(uid, group, topic.threadId);
			return { ok: true, threadId: topic.threadId, created: false };
		}
		const r = await tg(this.env, 'createForumTopic', {
			chat_id: Number(group),
			name: `${[...name].slice(0, 60).join('')} (${uid})`,
		});
		if (!r.ok) return { ok: false, description: r.description };
		const threadId = r.result.message_thread_id;
		await this.#setTopic(uid, group, { threadId, indexed: false });
		await this.#indexTopic(uid, group, threadId);
		return { ok: true, threadId, created: true };
	}

	async #indexTopic(uid, group, threadId) {
		// thread: 是客服回覆時找到客人的依據，寫入失敗時下次會重試
		const indexed = await this.#index(`thread:${group}:${threadId}`, String(uid));
		await this.#index(`topic:${group}:${uid}`, String(threadId));
		if (indexed) await this.#setTopic(uid, group, { threadId, indexed: true });
	}

	async addMessage({ userMsg, group, topicMsg, thread, fromUser }) {
		const now = Date.now();
		this.sql.exec(
			'INSERT OR REPLACE INTO messages (user_msg, chat, topic_msg, thread, from_user, ts) VALUES (?, ?, ?, ?, ?, ?)',
			userMsg,
			group,
			topicMsg,
			thread,
			fromUser ? 1 : 0,
			now,
		);
		await this.#cleanAt(now + MAP_TTL_MS);
	}

	findByUserMsg(group, id) {
		return this.sql.exec('SELECT * FROM messages WHERE chat = ? AND user_msg = ?', group, id).toArray()[0] ?? null;
	}

	findByTopicMsg(group, id) {
		return this.sql.exec('SELECT * FROM messages WHERE chat = ? AND topic_msg = ? ORDER BY ts DESC', group, id).toArray()[0] ?? null;
	}

	/** 一則客服訊息對應的所有客人端副本；換過媒體的訊息會有多份。 */
	copiesOf(group, topicMsg) {
		return this.sql
			.exec('SELECT user_msg FROM messages WHERE chat = ? AND topic_msg = ? AND from_user = 0', group, topicMsg)
			.toArray()
			.map((r) => r.user_msg);
	}

	forgetTopicMsg(group, topicMsg) {
		this.sql.exec('DELETE FROM messages WHERE chat = ? AND topic_msg = ?', group, topicMsg);
	}

	/** 清掉某個 Topic 的訊息對應，並回傳仍可刪除（Telegram 限 48 小時內）的 Bot 訊息。 */
	takeThreadMessages(group, thread) {
		const ids = this.sql
			.exec(
				'SELECT user_msg FROM messages WHERE chat = ? AND thread = ? AND from_user = 0 AND ts > ?',
				group,
				thread,
				Date.now() - 2 * DAY_MS + 600_000,
			)
			.toArray()
			.map((r) => r.user_msg);
		this.sql.exec('DELETE FROM messages WHERE chat = ? AND thread = ?', group, thread);
		return ids;
	}

	async addNote(uid, author, text) {
		await this.#load(uid);
		this.ctx.storage.transactionSync(() => {
			this.sql.exec('INSERT OR IGNORE INTO note_ids(id) SELECT MAX(id) FROM notes HAVING MAX(id) IS NOT NULL');
			const { id } = this.sql.exec('INSERT INTO note_ids DEFAULT VALUES RETURNING id').one();
			this.sql.exec('INSERT INTO notes(id,author,text,ts) VALUES (?,?,?,?)', id, author, text, Date.now());
			this.sql.exec('DELETE FROM note_ids');
		});
	}

	async getNotes(uid, page = 0) {
		await this.#load(uid);
		const size = 5;
		const { total } = this.sql.exec('SELECT COUNT(*) AS total FROM notes').one();
		const pages = Math.ceil(total / size);
		const current = Math.max(0, Math.min(page, pages - 1));
		const notes = this.sql.exec('SELECT id,author,text,ts FROM notes ORDER BY id DESC LIMIT ? OFFSET ?', size, current * size).toArray();
		return { notes, total, pages, current };
	}

	async deleteNote(uid, id) {
		await this.#load(uid);
		return this.sql.exec('DELETE FROM notes WHERE id=?', id).rowsWritten > 0;
	}
}

export function userState(env, uid) {
	return env.USER_STATE.get(env.USER_STATE.idFromName(String(uid)));
}

/** 由目前客服群組的話題找到客人。舊版的索引沒有群組 ID，只在群組仍與環境變數相同時採用。 */
export async function uidByThread(env, threadId) {
	const uid = await env.SUPPORT_KV.get(`thread:${env.SUPPORT_CHAT_ID}:${threadId}`);
	return uid || (env.LEGACY_CHAT_ID === env.SUPPORT_CHAT_ID ? env.SUPPORT_KV.get(`thread:${threadId}`) : null);
}

export async function forgetThread(env, group, threadId) {
	await env.SUPPORT_KV.delete(`thread:${group}:${threadId}`);
	// 在 Durable Object 內 env 是原始環境變數，在主程式則是合併後的設定
	if (group === (env.LEGACY_CHAT_ID || env.SUPPORT_CHAT_ID)) await env.SUPPORT_KV.delete(`thread:${threadId}`);
}
