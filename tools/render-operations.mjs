import { readFile, writeFile } from 'node:fs/promises';

const locales = {
	'zh-TW': ['管理與復原', '回到圖解教學', '章節導覽', '帳號安全、復原與刪除教學'],
	'zh-CN': ['管理与恢复', '返回图解教程', '章节导航', '账号安全、恢复与删除教程'],
	en: ['Administration and recovery', 'Back to visual guide', 'Contents', 'Account security, recovery and deletion guide'],
	ja: ['管理と復旧', '図解ガイドへ戻る', '目次', 'アカウントの安全、復旧、削除の手引き'],
};

const escapeHtml = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function inline(value) {
	return escapeHtml(value)
		.replace(/`([^`]+)`/g, '<code>$1</code>')
		.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
		.replace(/\*([^*]+)\*/g, '<em>$1</em>')
		.replace(/\[([^\]]+)\]\((https?:\/\/[^ )]+|[^ )]+)\)/g, (_, label, url) => '<a href="' + escapeHtml(url) + '">' + label + '</a>');
}

function render(markdown) {
	const lines = markdown.replace(/^\uFEFF/, '').split(/\r?\n/);
	const body = [];
	const toc = [];
	let index = 0;
	let heading = 0;

	while (index < lines.length) {
		const line = lines[index].trim();
		if (!line) {
			index++;
			continue;
		}

		const match = line.match(/^(#{1,3})\s+(.+)$/);
		if (match) {
			const id = 'section-' + ++heading;
			const level = Math.min(4, match[1].length + 1);
			toc.push('<li><a href="#' + id + '">' + inline(match[2]) + '</a></li>');
			body.push('<h' + level + ' id="' + id + '">' + inline(match[2]) + '</h' + level + '>');
			index++;
			continue;
		}

		if (line.startsWith('|')) {
			const rows = [];
			while (index < lines.length && lines[index].trim().startsWith('|')) {
				const cells = lines[index++]
					.trim()
					.slice(1, -1)
					.split('|')
					.map((cell) => cell.trim());
				if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) rows.push(cells);
			}
			if (rows.length) {
				body.push(
					'<div class="table-wrap"><table><thead><tr>' +
						rows[0].map((cell) => '<th>' + inline(cell) + '</th>').join('') +
						'</tr></thead><tbody>' +
						rows
							.slice(1)
							.map((row) => '<tr>' + row.map((cell) => '<td>' + inline(cell) + '</td>').join('') + '</tr>')
							.join('') +
						'</tbody></table></div>',
				);
			}
			continue;
		}

		if (/^(\d+\.|-)\s/.test(line)) {
			const ordered = /^\d+\./.test(line);
			const tag = ordered ? 'ol' : 'ul';
			const items = [];
			while (index < lines.length && new RegExp(ordered ? '^\\d+\\.\\s' : '^-\\s').test(lines[index].trim())) {
				items.push('<li>' + inline(lines[index++].trim().replace(ordered ? /^\d+\.\s/ : /^-\s/, '')) + '</li>');
			}
			body.push('<' + tag + '>' + items.join('') + '</' + tag + '>');
			continue;
		}

		if (line.startsWith('>')) {
			body.push('<blockquote>' + inline(line.slice(1).trim()) + '</blockquote>');
			index++;
			continue;
		}

		const paragraph = [line];
		index++;
		while (index < lines.length && lines[index].trim() && !/^(#{1,3}\s|\||>|(\d+\.|-)\s)/.test(lines[index].trim())) {
			paragraph.push(lines[index++].trim());
		}
		const text = paragraph.join(' ');
		const caution = /永久|無法復原|不可逆|cannot be undone|permanent|不可恢复/.test(text) ? ' class="caution"' : '';
		body.push('<p' + caution + '>' + inline(text) + '</p>');
	}
	return { body: body.join('\n'), toc: toc.join('') };
}

for (const [locale, labels] of Object.entries(locales)) {
	const [title, back, contents, descriptionText] = labels;
	const markdown = await readFile(new URL('../docs/' + locale + '/operations.md', import.meta.url), 'utf8');
	const { body, toc } = render(markdown);
	const description = escapeHtml(descriptionText);
	const page =
		'<!doctype html><html lang="' +
		locale +
		'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="index,follow"><title>' +
		escapeHtml(title) +
		' · tg-topicbridge</title><meta name="description" content="' +
		description +
		'"><link rel="stylesheet" href="../assets/style.css"><link rel="stylesheet" href="../assets/operations.css"><script src="../assets/theme.js"></script></head><body><header class="band hero"><div class="in"><nav class="lang"><a href="../zh-TW/operations.html" lang="zh-TW">繁體中文</a><a href="../zh-CN/operations.html" lang="zh-CN">简体中文</a><a href="../en/operations.html" lang="en">English</a><a href="../ja/operations.html" lang="ja">日本語</a></nav><a class="back" href="./">' +
		escapeHtml(back) +
		'</a><h1>' +
		escapeHtml(title) +
		'</h1><p>tg-topicbridge</p></div></header><main class="band"><div class="in ops"><aside class="toc"><b>' +
		escapeHtml(contents) +
		'</b><ol>' +
		toc +
		'</ol></aside><article>' +
		body +
		'</article></div></main><footer class="band"><div class="in"><a class="back" href="./">' +
		escapeHtml(back) +
		'</a></div></footer></body></html>';
	await writeFile(new URL('../docs/' + locale + '/operations.html', import.meta.url), page);
}
