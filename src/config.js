import { LANGS } from './i18n/index.js';

const CACHE_MS = 30_000;
const KEY = 'config';
let cache = null;

const validZone = (v) => {
	try {
		new Intl.DateTimeFormat('en', { timeZone: v });
		return true;
	} catch {
		return false;
	}
};
const intBetween = (min, max) => (v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max;
const upTo = (n) => (v) => v.length <= n;

/** 可以在設定網頁修改的項目，以及各自的檢查規則。 */
const RULES = {
	SUPPORT_CHAT_ID: (v) => /^-100\d{5,15}$/.test(v),
	DEFAULT_LANG: (v) => Object.hasOwn(LANGS, v),
	SHOP_NAME: upTo(60),
	WELCOME_TEXT: upTo(2000),
	AWAY_TEXT: upTo(2000),
	BUSINESS_HOURS: (v) => /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(v),
	BUSINESS_DAYS: (v) => /^[1-7](,[1-7])*$/.test(v),
	TIME_ZONE: validZone,
	VERIFY_MODE: (v) => ['auto', 'quiz', 'off'].includes(v),
	VERIFY_DAYS: intBetween(0, 3650),
	RATE_LIMIT: intBetween(1, 1000),
	TURNSTILE_SITE_KEY: (v) => /^[\w.-]{10,100}$/.test(v),
	TURNSTILE_SECRET: (v) => /^[\w.-]{10,100}$/.test(v),
};
export function replyKey(base, lang) {
	return base + '_' + lang.replace('-', '_').toUpperCase();
}
for (const lang of Object.keys(LANGS)) for (const base of ['WELCOME_TEXT', 'AWAY_TEXT']) RULES[replyKey(base, lang)] = upTo(2000);
export function customReply(env, base, lang) {
	return env[replyKey(base, lang)] || env[base];
}
const DEFAULTS = { DEFAULT_LANG: 'zh-TW', TIME_ZONE: 'Asia/Taipei', VERIFY_MODE: 'auto', VERIFY_DAYS: '0', RATE_LIMIT: '30' };

/** 合併設定。優先順序：設定網頁 > Cloudflare 環境變數 > 預設值。 */
export async function loadConfig(env) {
	if (!cache || Date.now() - cache.at > CACHE_MS) {
		cache = { at: Date.now(), saved: (await env.SUPPORT_KV.get(KEY, 'json')) || {} };
	}
	return { ...DEFAULTS, ...env, ...cache.saved, LEGACY_CHAT_ID: env.LEGACY_CHAT_ID || env.SUPPORT_CHAT_ID };
}

/** 給設定網頁顯示；Turnstile 的 Secret Key 只回報有沒有設定。 */
export function publicConfig(cfg) {
	const out = Object.fromEntries(Object.keys(RULES).map((k) => [k, String(cfg[k] ?? '')]));
	out.TURNSTILE_SECRET = '';
	return { ...out, hasSecret: !!cfg.TURNSTILE_SECRET };
}

/** 檢查並儲存。有錯時回傳 { field }，且完全不寫入。 */
export async function saveConfig(env, input) {
	const saved = { ...((await env.SUPPORT_KV.get(KEY, 'json')) || {}) };
	for (const [key, valid] of Object.entries(RULES)) {
		if (typeof input[key] !== 'string') continue;
		const value = input[key].trim();
		if (key === 'TURNSTILE_SECRET') {
			if (!value) continue;
			if (value === '-') {
				saved[key] = '';
				continue;
			}
		}
		if (value && !valid(value)) return { field: key };
		// 有預設值的項目清空時回到預設；其他項目存空字串，才能蓋掉環境變數
		if (!value && key in DEFAULTS) delete saved[key];
		else saved[key] = value;
	}
	await env.SUPPORT_KV.put(KEY, JSON.stringify(saved));
	cache = { at: Date.now(), saved };
	return {};
}

/** 現在是否為營業時間。沒有設定營業時間時一律視為營業中。 */
export function isOpen(cfg, now = Date.now()) {
	if (!cfg.BUSINESS_HOURS) return true;
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', { timeZone: cfg.TIME_ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
			.formatToParts(now)
			.map((p) => [p.type, p.value]),
	);
	const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday) + 1;
	const time = `${parts.hour}:${parts.minute}`;
	const [start, end] = cfg.BUSINESS_HOURS.split('-');
	const works = (d) => !cfg.BUSINESS_DAYS || cfg.BUSINESS_DAYS.split(',').includes(String(d));
	if (start < end) return works(day) && time >= start && time < end;
	// 跨午夜，例如 18:00-02:00：凌晨算前一個營業日
	return (works(day) && time >= start) || (works(day === 1 ? 7 : day - 1) && time < end);
}

/** 目前使用的驗證方式：turnstile、quiz 或 off。 */
export function verifyMode(cfg) {
	if (cfg.VERIFY_MODE === 'off' || cfg.VERIFY_MODE === 'quiz') return cfg.VERIFY_MODE;
	return cfg.TURNSTILE_SITE_KEY && cfg.TURNSTILE_SECRET ? 'turnstile' : 'quiz';
}

export function isVerified(cfg, state) {
	if (state.trusted || verifyMode(cfg) === 'off') return true;
	if (!state.verifiedAt) return false;
	const days = Number(cfg.VERIFY_DAYS);
	return !days || Date.now() - state.verifiedAt < days * 86_400_000;
}
