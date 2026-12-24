export const themeScript = `(()=>{
	const root = document.documentElement;
	const labels = { 'zh-TW': ['明亮', '深色'], 'zh-CN': ['明亮', '深色'], ja: ['ライト', 'ダーク'], en: ['Light', 'Dark'] }[root.lang] || [
		'Light',
		'Dark',
	];
	try {
		root.dataset.theme = localStorage.getItem('topicbridge-theme') === 'light' ? 'light' : 'dark';
	} catch {
		root.dataset.theme = 'dark';
	}
	document.addEventListener('DOMContentLoaded', () => {
		const bar = document.createElement('div');
		bar.className = 'brandbar';
		bar.innerHTML =
			'<strong><svg width="34" height="32" viewBox="0 0 34 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M2 25V7h30v18h-4a11 11 0 0 0-22 0Z"/><path d="M2 17Q17-3 32 17M2 11h30"/></svg>TopicBridge</strong>';
		const button = document.createElement('button');
		button.type = 'button';
		function draw() {
			button.textContent = root.dataset.theme === 'dark' ? '☀  ' + labels[0] : '☾  ' + labels[1];
		}
		button.onclick = () => {
			root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
			draw();
			try {
				localStorage.setItem('topicbridge-theme', root.dataset.theme);
			} catch {}
		};
		draw();
		bar.append(button);
		document.querySelector('.hero .in,main').prepend(bar);
	});
})();`;
