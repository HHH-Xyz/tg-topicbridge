import ages from './ages.js';
import { isVerified } from './config.js';
import { LANGS, t } from './i18n/index.js';
import { fetchName } from './telegram.js';
import { userState } from './user-state.js';

export function formatTime(env, ts) {
	return new Intl.DateTimeFormat(env.DEFAULT_LANG, {
		timeZone: env.TIME_ZONE,
		dateStyle: 'medium',
		timeStyle: 'short',
		hourCycle: 'h23',
	}).format(new Date(ts));
}

/** 以已知的 ID／日期資料線性插值，推測帳號註冊月份，僅供參考。 */
export function guessRegistration(lang, uid) {
	const id = Number(uid);
	const first = ages[0];
	const last = ages[ages.length - 1];
	const say = (key, ts) => t(lang, key, { month: new Date(ts).toISOString().slice(0, 7) });
	if (id <= first[0]) return say('regBefore', first[1]);
	if (id >= last[0]) return say('regAfter', last[1]);
	const i = ages.findIndex(([known]) => known >= id);
	const [a, b] = [ages[i - 1], ages[i]];
	return say('regAbout', a[1] + ((id - a[0]) / (b[0] - a[0])) * (b[1] - a[1]));
}

export async function userInfo(env, uid, knownName) {
	const lang = env.DEFAULT_LANG;
	const s = (key) => t(lang, key);
	const [state, name] = await Promise.all([userState(env, uid).getState(uid, env.SUPPORT_CHAT_ID), knownName ?? fetchName(env, uid)]);
	const status = state.banned ? 'stBanned' : state.closed ? 'stClosed' : 'stNormal';
	const verified = state.trusted ? 'vfTrusted' : isVerified(env, state) ? 'vfYes' : 'vfNo';
	const topic = state.threadId ? `https://t.me/c/${String(env.SUPPORT_CHAT_ID).replace(/^-100/, '')}/${state.threadId}` : s('none');
	const text = [
		s('infoTitle'),
		`- UID: ${uid}`,
		`- ${s('infoName')}: ${name || s('unknown')}`,
		`- ${s('infoStatus')}: ${s(status)}`,
		`- ${s('infoVerify')}: ${s(verified)}`,
		`- ${s('infoLang')}: ${LANGS[state.lang] ?? s('none')}`,
		`- ${s('infoJoined')}: ${state.joinedAt ? formatTime(env, state.joinedAt) : s('none')}`,
		`- ${s('infoRegistered')}: ${guessRegistration(lang, uid)}`,
		`- ${s('infoTopic')}: ${topic}`,
	].join('\n');
	const button = (key, action) => ({ text: s(key), callback_data: `${action}:${uid}` });
	const markup = {
		inline_keyboard: [
			[
				state.banned ? button('btnUnban', 'unban') : button('btnBan', 'ban'),
				state.trusted ? button('btnUntrust', 'untrust') : button('btnTrust', 'trust'),
			],
			[button('btnNotes', 'notes'), state.closed ? button('btnOpen', 'open') : button('btnClose', 'close')],
		],
	};
	return { text, markup };
}
