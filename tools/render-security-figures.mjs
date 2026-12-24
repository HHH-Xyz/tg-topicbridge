import { writeFile } from 'node:fs/promises';

const locales = {
	'zh-TW': [
		'管理密碼',
		'部署時設定的 ADMIN_KEY',
		'繼續',
		'忘記密碼或登入被鎖？',
		'第 2 步 · Telegram 帳號驗證',
		['用核准帳號私訊 Bot，傳送 /admin。', '將 5 分鐘內有效的一次性碼貼到此處。'],
		'一次性驗證碼',
		'登入',
		'示意用代碼，並非實際帳號或驗證碼',
	],
	'zh-CN': [
		'管理密码',
		'部署时设置的 ADMIN_KEY',
		'继续',
		'忘记密码或登录被锁？',
		'第 2 步 · Telegram 账号验证',
		['用获准账号私聊 Bot，发送 /admin。', '将 5 分钟内有效的一次性码粘贴到这里。'],
		'一次性验证码',
		'登录',
		'示意代码，不是真实账号或验证码',
	],
	en: [
		'Admin password',
		'The ADMIN_KEY set during deployment',
		'Continue',
		'Forgot your password or locked out?',
		'Step 2 · Telegram verification',
		['Privately send /admin to the bot from an approved account.', 'Paste the single-use code here within 5 minutes.'],
		'One-time code',
		'Sign in',
		'Example only · no real account or code',
	],
	ja: [
		'管理パスワード',
		'デプロイ時に設定した ADMIN_KEY',
		'続ける',
		'パスワードを忘れた場合・ロック時',
		'ステップ 2 · Telegram の確認',
		['許可されたアカウントから Bot に /admin を送信します。', '5分以内に届いた使い捨てコードをここに入力します。'],
		'使い捨てコード',
		'ログイン',
		'説明用です。実際の ID やコードではありません',
	],
};

const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const shell = (content) =>
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 470" role="img"><rect width="760" height="470" rx="26" fill="#f5f9fc"/><rect x="1" y="1" width="758" height="468" rx="25" fill="none" stroke="#c8dce8" stroke-width="2"/>' +
	content +
	'</svg>';
const text = (x, y, value, size, weight, color) =>
	'<text x="' +
	x +
	'" y="' +
	y +
	'" font-family="system-ui,Segoe UI,Arial,sans-serif" font-size="' +
	size +
	'" font-weight="' +
	weight +
	'" fill="' +
	color +
	'">' +
	escape(value) +
	'</text>';
const field = (y) => '<rect x="32" y="' + y + '" width="696" height="68" rx="14" fill="#e8f2f8" stroke="#b9cedb" stroke-width="2"/>';
const button = (y, label) =>
	'<rect x="32" y="' +
	y +
	'" width="696" height="64" rx="14" fill="#0872b4"/><text x="380" y="' +
	(y + 42) +
	'" text-anchor="middle" font-family="system-ui,Segoe UI,Arial,sans-serif" font-size="26" font-weight="700" fill="#fff">' +
	escape(label) +
	'</text>';

for (const [locale, words] of Object.entries(locales)) {
	const password =
		'<rect x="0" y="0" width="760" height="470" rx="26" fill="#fff"/>' +
		text(32, 72, words[0], 28, 700, '#142633') +
		field(94) +
		text(54, 139, '● ● ● ● ● ● ● ● ● ● ● ● ● ● ● ●', 20, 500, '#19374a') +
		text(32, 190, words[1], 20, 400, '#536f80') +
		button(230, words[2]) +
		'<path d="m40 345 10 0-5 9z" fill="#0b6aa6"/>' +
		text(66, 361, words[3], 20, 500, '#0b6aa6');
	const second =
		'<rect x="0" y="0" width="760" height="470" rx="26" fill="#fff"/>' +
		text(32, 66, words[4], 28, 700, '#142633') +
		'<text x="32" y="111" font-family="system-ui,Segoe UI,Arial,sans-serif" font-size="19" font-weight="400" fill="#536f80"><tspan x="32">' +
		escape(words[5][0]) +
		'</tspan><tspan x="32" dy="27">' +
		escape(words[5][1]) +
		'</tspan></text>' +
		text(32, 204, words[6], 24, 600, '#142633') +
		field(220) +
		text(54, 266, words[8], 17, 400, '#536f80') +
		button(326, words[7]);
	await writeFile(new URL('../docs/' + locale + '/password-step.svg', import.meta.url), shell(password));
	await writeFile(new URL('../docs/' + locale + '/second-step.svg', import.meta.url), shell(second));
}
