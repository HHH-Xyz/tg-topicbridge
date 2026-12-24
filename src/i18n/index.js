import en from './en.js';
import ja from './ja.js';
import zhCN from './zh-CN.js';
import zhTW from './zh-TW.js';

/** 要新增語言：複製一個語言檔並翻譯，再加到 LANGS 和 TEXTS；測試會檢查有沒有漏翻。 */
export const LANGS = { 'zh-TW': '繁體中文', 'zh-CN': '简体中文', en: 'English', ja: '日本語' };

export const TEXTS = { 'zh-TW': zhTW, 'zh-CN': zhCN, en, ja };

/** 把 Telegram 或瀏覽器的語言代碼對應到支援的語言；不支援的語言用英文。 */
export function pickLang(code, fallback = 'zh-TW') {
	if (!code) return fallback;
	const c = code.toLowerCase();
	if (c.startsWith('zh')) return /tw|hk|mo|hant/.test(c) ? 'zh-TW' : 'zh-CN';
	return Object.keys(LANGS).find((l) => c.split('-')[0] === l) ?? 'en';
}

export function t(lang, key, vars = {}) {
	const text = (TEXTS[lang] ?? zhTW)[key];
	return text.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');
}
