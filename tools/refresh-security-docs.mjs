import { readFile, writeFile } from 'node:fs/promises';

const pages = {
	'zh-TW': {
		password: '第一步：先輸入管理密碼',
		second: '第二步：從核准的 Telegram 帳號取得一次性碼',
		operations: '忘記密碼、換手機、重設、暫停和完整刪除，請看<a href="operations.html">管理與復原手冊</a>。',
	},
	'zh-CN': {
		password: '第一步：先输入管理密码',
		second: '第二步：从获准的 Telegram 账号获取一次性验证码',
		operations: '忘记密码、换手机、重置、暂停和完整删除，请看<a href="operations.html">管理与恢复手册</a>。',
	},
	en: {
		password: 'Step 1: Enter the admin password',
		second: 'Step 2: Get a one-time code from an approved Telegram account',
		operations:
			'For password recovery, changing phones, resetting, pausing and permanent removal, read the <a href="operations.html">administration guide</a>.',
	},
	ja: {
		password: 'ステップ 1：管理パスワードを入力',
		second: 'ステップ 2：許可された Telegram アカウントでコードを取得',
		operations:
			'パスワード再設定、端末変更、初期化、一時停止、完全削除は<a href="operations.html">管理と復旧の手引き</a>を参照してください。',
	},
};

for (const [locale, text] of Object.entries(pages)) {
	const file = new URL('../docs/' + locale + '/index.html', import.meta.url);
	let html = await readFile(file, 'utf8');
	html = html.replace('src="login.png"', 'src="password-step.svg"');
	html = html.replace(
		/(<img src="password-step\.svg" alt=")[^"]*(" width=")[^"]*(" height=")[^"]*(")/,
		'$1' + text.password + '$2' + '760' + '$3' + '470' + '$4',
	);
	html = html.replace(
		/<figcaption>[^<]*(?:password|密碼|密码|パスワード)[^<]*<\/figcaption>/i,
		'<figcaption>' + text.password + '</figcaption>',
	);
	html = html.replace(/<figure><img src="second-step\.svg"[^>]*><figcaption>[^<]*<\/figcaption><\/figure>/g, '');
	html = html.replace(
		/(<figure><img src="password-step\.svg"[^>]*><figcaption>[^<]*<\/figcaption><\/figure>)/,
		'$1<figure><img src="second-step.svg" alt="' +
			text.second +
			'" width="760" height="470" loading="lazy"><figcaption>' +
			text.second +
			'</figcaption></figure>',
	);
	const safeStart = html.indexOf('id="safe"');
	let paragraphStart = safeStart;
	while (paragraphStart >= 0) {
		paragraphStart = html.indexOf('<p>', paragraphStart);
		if (paragraphStart < 0) break;
		const paragraphEnd = html.indexOf('</p>', paragraphStart);
		if (paragraphEnd < 0) break;
		const paragraph = html.slice(paragraphStart, paragraphEnd + 4);
		if (paragraph.includes('operations.md')) {
			html = html.slice(0, paragraphStart) + '<p>' + text.operations + '</p>' + html.slice(paragraphEnd + 4);
			break;
		}
		paragraphStart = paragraphEnd + 4;
	}
	await writeFile(file, html);
}
