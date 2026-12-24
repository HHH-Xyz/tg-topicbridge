import { themeScript } from './theme.js';
import { replyKey } from './config.js';
import { LANGS, TEXTS, t } from './i18n/index.js';

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** 放進 <script> 的字串；< 要跳脫，避免內容提前結束標籤。 */
const inlineJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const htmlResponse = (html) => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

/** Turnstile 驗證頁，在 Telegram 內開啟。 */
export function verifyPage(env, lang) {
	const s = (key) => escapeHtml(t(lang, key));
	const js = (key) => inlineJson(t(lang, key));
	const siteKey = escapeHtml(env.TURNSTILE_SITE_KEY || '');
	const shop = escapeHtml(env.SHOP_NAME || t(lang, 'shop'));
	const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${shop} · ${s('pageTitle')}</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-content: center; justify-items: center; padding: 24px; box-sizing: border-box;
	font: 16px/1.6 system-ui, sans-serif; text-align: center;
	background: var(--tg-theme-bg-color, #fff); color: var(--tg-theme-text-color, #111); }
.icon { width: 76px; height: 76px; border-radius: 50%; display: grid; place-items: center;
	background: var(--tg-theme-button-color, #2481cc); color: var(--tg-theme-button-text-color, #fff); }
.icon svg { width: 40px; height: 40px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.tick { visibility: hidden; }
.done .icon { background: #2e9e4f; color: #fff; }
.done .tick { visibility: visible; }
.shop { margin: 14px 0 0; font-weight: 600; color: var(--tg-theme-hint-color, #6b7780); overflow-wrap: anywhere; }
h1 { font-size: 24px; line-height: 1.35; margin: 2px 0 10px; }
p { margin: 0; max-width: 20em; }
.cf-turnstile { min-height: 65px; margin: 24px 0 12px; }
#status { font-size: 15px; min-height: 1.6em; color: var(--tg-theme-hint-color, #6b7780); }
.done #status, .error #status { color: inherit; font-weight: 600; }
</style>
</head>
<body>
<div class="icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3l7.5 2.800v5.700c0 4.600-3 8-7.500 9.500-4.500-1.500-7.500-4.900-7.500-9.500V5.800z"/><path class="tick" d="M8.500 12l2.500 2.500 4.500-5"/></svg></div>
<p class="shop">${shop}</p>
<h1>${s('pageHeading')}</h1>
<p>${s('pageWhy')}</p>
<div class="cf-turnstile" data-sitekey="${siteKey}" data-callback="onVerified" data-error-callback="onWidgetError"></div>
<p id="status" role="status">${s('pageHint')}</p>
<script>
const app = window.Telegram && window.Telegram.WebApp;
const show = (text, state = '') => { document.getElementById('status').textContent = text; document.body.className = state; };
if (app && app.initData) {
	// 驗證框跟著 Telegram 的深淺色，而不是系統設定；要在 Turnstile 載入前設好
	document.querySelector('.cf-turnstile').dataset.theme = app.colorScheme === 'dark' ? 'dark' : 'light';
	app.ready();
	app.expand();
} else {
	show(${js('pageOpenInTelegram')}, 'error');
}
function onWidgetError() { show(${js('pageLoadFailed')}, 'error'); }
async function onVerified(token) {
	if (!app || !app.initData) return;
	show(${js('pageChecking')});
	try {
		const r = await fetch('/verify', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ token, initData: app.initData, lang: ${inlineJson(lang)} }),
		});
		const data = await r.json();
		if (data.success) { show(${js('pageDone')}, 'done'); setTimeout(() => app.close(), 1000); return; }
		show(data.message, 'error');
	} catch { show(${js('pageNetwork')}, 'error'); }
	window.turnstile.reset();
}
</script>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
</body>
</html>`;
	return htmlResponse(html);
}

/** 設定網頁。頁面本身不含任何設定；輸入管理密碼後才由 /api/setup 取得。 */
export function setupPage(lang, requireCode = false) {
	const s = (key) => escapeHtml(t(lang, key));
	const codeField = (id) =>
		requireCode
			? `<label for="${id}">${s('setupCode')}</label><input id="${id}" type="password" required autocomplete="one-time-code">`
			: '';
	const words = Object.fromEntries(Object.entries(TEXTS[lang]).filter(([key]) => /^(setup|chk)/.test(key)));
	const options = Object.entries(LANGS)
		.map(([code, name]) => `<option value="${code}">${name}</option>`)
		.join('');
	const links = Object.entries(LANGS)
		.map(([code, name]) => `<a href="?lang=${code}"${code === lang ? ' aria-current="true"' : ''}>${name}</a>`)
		.join('');
	const overrides = (base, label) =>
		'<details><summary>' +
		s('byLang') +
		'</summary>' +
		Object.entries(LANGS)
			.map(([code, name]) => field(replyKey(base, code), label, { area: true, suffix: ' · ' + name }))
			.join('') +
		'</details>';
	const field = (name, label, { hint, area, suffix = '', attrs = '' } = {}) => {
		const id = `f-${name}`;
		const described = hint ? ` aria-describedby="${id}-hint"` : '';
		const control = area
			? `<textarea id="${id}" name="${name}" rows="3"${described}></textarea>`
			: `<input id="${id}" name="${name}" autocomplete="off"${described} ${attrs}>`;
		return `<label for="${id}">${s(label)}${suffix}</label>${control}${hint ? `<small id="${id}-hint">${s(hint)}</small>` : ''}`;
	};
	const nonce = crypto.randomUUID();
	const response = htmlResponse(`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>TopicBridge · ${s('setupTitle')}</title>
<script nonce="${nonce}">${themeScript}</script>
<style>
:root { color-scheme: light dark; --bg: light-dark(#eaf3f9, #0e1a23); --card: light-dark(#fff, #182833); --ink: light-dark(#10222e, #e6eff5);
	--soft: light-dark(#4b6170, #a3b8c6); --line: light-dark(#b9cbd6, #35505f); --blue: light-dark(#0b6aa6, #4fa9de); --on: light-dark(#fff, #06141d); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, "Microsoft JhengHei", sans-serif; }
main { max-width: 600px; margin: auto; padding: 24px 16px 48px; }
nav { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 15px; }
nav a { color: var(--blue); padding: 8px 0; } nav a[aria-current] { color: var(--ink); font-weight: 700; text-decoration: none; }
h1 { font-size: 30px; line-height: 1.25; margin: 12px 0 16px; } h2 { font-size: 20px; margin: 0 0 4px; }
section { background: var(--card); border-radius: 14px; padding: 20px; margin-bottom: 16px; }
label { display: block; font-weight: 600; margin: 16px 0 4px; }
input, select, textarea { width: 100%; min-height: 46px; padding: 10px 12px; font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; }
small { display: block; color: var(--soft); font-size: 14px; margin-top: 4px; }
button { width: 100%; min-height: 50px; margin-top: 16px; border: 0; border-radius: 12px; background: var(--blue); color: var(--on); font: inherit; font-weight: 700; cursor: pointer; }
summary {cursor:pointer;color:var(--blue);margin-top:10px} details {margin-bottom:10px} #zone-auto {width:auto;font-size:14px;padding:6px 12px} button:disabled { opacity: .6; }
:focus-visible { outline: 3px solid #f6821f; outline-offset: 2px; }
ul { list-style: none; margin: 8px 0 0; padding: 0; } li { display: flex; gap: 10px; padding: 5px 0; }
.msg { min-height: 1.6em; margin: 12px 0 0; font-weight: 600; }
.brandbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;gap:12px}
.brandbar strong{display:flex;align-items:center;gap:9px;font:700 21px system-ui;letter-spacing:-.7px}
.brandbar svg{color:var(--accent)}
.brandbar button{color:inherit;background:transparent;border:1px solid var(--line);border-radius:9px;width:auto;margin:0;padding:6px 14px;font-size:14px;min-height:40px;cursor:pointer}
.brandbar button:hover{border-color:var(--accent)}

:root{--bg:light-dark(#f2f7f9,#0d1117);--card:light-dark(#fff,#151b23);--line:light-dark(#c8d8df,#33404b);--accent:light-dark(#006d79,#38dce6);--blue:var(--accent);--on:light-dark(white,#082128)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
body{min-height:100vh;background:radial-gradient(ellipse at 50% 0%,light-dark(#d8f4f4,#0e3139),transparent 510px),var(--bg)}
main{max-width:1040px}
main:has(#form[hidden]){max-width:510px;padding-top:clamp(20px,9vh,100px)}
nav{border-bottom:1px solid var(--line);font-size:14px}
nav a{text-decoration:none}nav a[aria-current]{border-bottom:2px solid var(--accent)}
h1{letter-spacing:-.03em;margin:24px 0 18px}
h2{border-bottom:1px solid var(--line);padding-bottom:12px}
section{padding:clamp(16px,3vw,26px);border:1px solid var(--line);box-shadow:0 12px 36px #00151e0c}
#password label,#factor label{margin-top:0}
input,textarea,select,button{border-radius:9px}
input:focus,textarea:focus,select:focus{outline:2px solid var(--accent)}
.msg:empty{display:none}
#status{display:flex;align-items:center;justify-content:space-between;gap:12px;color:var(--soft);font-size:14px;margin-bottom:16px}
#logout,#back,#zone-auto,#defaults,#pause{background:transparent;border:1px solid var(--line);color:var(--accent);padding:8px 14px;min-height:42px}
#logout{width:auto;margin:0;flex:none}
#pause{color:light-dark(#ae322d,#ff9e9a)}
#checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:4px 16px;font-size:14px}
#save{margin-top:0}
.actions{margin-bottom:20px}
@media(min-width:880px){.settings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-bottom:18px}.settings section:last-child{grid-column:1/-1}.settings section{margin:0}}
[hidden]{display:none!important}
</style>
</head>
<body>
<main>
<nav aria-label="Language">${links}</nav>
<h1>${s('setupTitle')}</h1>
<form id="login"><section>
<div id="password"><label for="key">${s('setupKey')}</label>
<input id="key" type="password" autocomplete="current-password" required aria-describedby="key-hint">
<small id="key-hint">${s('setupKeyHint')}</small>
</div><div id="factor" hidden></div>
<button>${s(requireCode ? 'setupContinue' : 'setupLogin')}</button>
<button type="button" id="back" hidden>${s('setupBack')}</button>
<p class="msg" id="login-msg" role="status"></p>
<details><summary>${s('setupRecover')}</summary><p>${s('setupRecovery')}</p></details>
</section></form>
<form id="form" hidden autocomplete="off">
<div id="status"><span>${s(requireCode ? 'setupTwoSteps' : 'setupPasswordOnly')}</span><button type="button" id="logout">${s('setupLogout')}</button></div>
<section><h2>${s('setupStatus')}</h2><ul id="checks"></ul></section>
<div class="settings"><section><h2>${s('setupBasic')}</h2>
${field('SUPPORT_CHAT_ID', 'setupGroup', { hint: 'setupGroupHint', attrs: 'placeholder="-1001234567890"' })}
<label for="f-DEFAULT_LANG">${s('setupLang')}</label><select id="f-DEFAULT_LANG" name="DEFAULT_LANG">${options}</select>
${field('SHOP_NAME', 'setupShop', { attrs: 'maxlength="60"' })}
${field('WELCOME_TEXT', 'setupWelcome', { hint: 'setupWelcomeHint', area: true })}
${overrides('WELCOME_TEXT', 'setupWelcome')}
</section>
<section><h2>${s('setupHoursTitle')}</h2>
${field('BUSINESS_HOURS', 'setupHours', { hint: 'setupHoursHint', attrs: 'placeholder="09:00-18:00"' })}
${field('BUSINESS_DAYS', 'setupDays', { hint: 'setupDaysHint', attrs: 'placeholder="1,2,3,4,5"' })}
${field('TIME_ZONE', 'setupZone', { attrs: 'list="zones"' })}
<datalist id="zones"></datalist>
<button type="button" id="zone-auto">${s('zoneAuto')}</button>
${field('AWAY_TEXT', 'setupAway', { hint: 'setupWelcomeHint', area: true })}
${overrides('AWAY_TEXT', 'setupAway')}
</section>
<section><h2>${s('setupVerify')}</h2>
<label for="f-VERIFY_MODE">${s('setupMode')}</label>
<select id="f-VERIFY_MODE" name="VERIFY_MODE"><option value="auto">${s('setupModeAuto')}</option><option value="quiz">${s('setupModeQuiz')}</option><option value="off">${s('setupModeOff')}</option></select>
${field('VERIFY_DAYS', 'setupDaysValid', { hint: 'setupDaysValidHint', attrs: 'inputmode="numeric"' })}
${field('RATE_LIMIT', 'setupRate', { attrs: 'inputmode="numeric"' })}
${field('TURNSTILE_SITE_KEY', 'setupSiteKey', { hint: 'setupSiteKeyHint' })}
${field('TURNSTILE_SECRET', 'setupSecret', { hint: 'setupSecretHint', attrs: 'type="password"' })}
</section>
</div><div class="actions"><button id="save">${s('setupSave')}</button>
<p class="msg" id="save-msg" role="status"></p></div>
<section><details><summary>${s('setupMaintenance')}</summary>
<p>${s('setupResetHelp')}</p>
<button id="defaults" type="button">${s('setupDefaults')}</button>
<p>${s('setupPauseHelp')}</p>
<button id="pause" type="button">${s('setupPause')}</button>
<p id="maintenance-msg" role="status"></p>
</details></section>
</form>
</main>
<script nonce="${nonce}">
const W = ${inlineJson(words)};
const $ = (id) => document.getElementById(id);
const form = $('form');
const zoneInput=$('f-TIME_ZONE');
zoneInput.addEventListener('focus',()=>zoneInput.select());
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
$('zone-auto').textContent += ' · '+deviceZone;
$('zone-auto').onclick=()=>{ $('f-TIME_ZONE').value=deviceZone; };
const zones=new Set(['UTC',deviceZone,'Asia/Taipei','Asia/Tokyo','Asia/Shanghai','Asia/Hong_Kong','Asia/Singapore','America/New_York','Europe/London',...(Intl.supportedValuesOf?.('timeZone')||[])]);
const now=new Date();
for(const zone of zones){
 const opt=document.createElement('option');
 opt.value=zone;
 try{
 const offset=new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'longOffset'}).formatToParts(now).find(p=>p.type==='timeZoneName').value;
 opt.label=zone.split('/').pop().replaceAll('_',' ')+' · '+offset.replace('GMT','UTC');
 }catch{}
 $('zones').append(opt);
}
let key = '';
let challenge='',session='';
let lockedUntil=0;
function countdown(seconds){
	lockedUntil=Date.now()+seconds*1000;
	const box=$('login').hidden?$('save-msg'):$('login-msg');
	const button=$('login').hidden?$('save'):$('login').querySelector('button');
	function tick(){
		const left=Math.max(0,Math.ceil((lockedUntil-Date.now())/1000));
		button.disabled=left>0;
		box.textContent=left?W.setupWait.replace('{time}',Math.floor(left/60)+':'+String(left%60).padStart(2,'0')):W.setupReady;
		if(left)setTimeout(tick,1000);
	}
	tick();
}
async function call(method, body) {
	const code=$('login-code');
	const r = await fetch('/api/setup', {
		method,
		headers: { Authorization: 'Bearer ' + encodeURIComponent(key), 'Content-Type': 'application/json',
			...(session?{'X-Setup-Session':session}:challenge?{'X-Setup-Challenge':challenge,'X-Setup-Code':code.value.trim()}:{}) },
		body: body && JSON.stringify(body),
	});
	const data = await r.json();
	if(r.headers.has('X-Setup-Session'))session=r.headers.get('X-Setup-Session');
	if(code)code.value='';
	if(r.status===429 && data.retryAfter) countdown(data.retryAfter);
	if (data.error) throw new Error(W[data.error]);
	if (data.field) {
		const input = form.elements[data.field];
		const section=input.closest('details');if(section)section.open=true;
  input.focus();
		throw new Error(W.setupInvalid.replace('{field}', input.labels[0].textContent));
	}
	return data;
}
function show(data) {
	$('checks').replaceChildren(...data.checks.map((c) => {
		const li = document.createElement('li');
		li.append(c.ok ? '✅' : '❌', ' ', W[c.id]);
		return li;
	}));
	for (const [name, value] of Object.entries(data.config)) if (form.elements[name]) form.elements[name].value = value;
	$('f-TURNSTILE_SECRET').placeholder = data.config.hasSecret ? '••••••••' : '';
}
$('defaults').onclick=()=>{
	if(!confirm(W.setupResetHelp))return;
	const defaults={DEFAULT_LANG:'zh-TW',TIME_ZONE:'Asia/Taipei',VERIFY_MODE:'auto',VERIFY_DAYS:'0',RATE_LIMIT:'30',TURNSTILE_SECRET:'-'};
	for(const input of form.elements)if(input.name && input.name!=='SUPPORT_CHAT_ID')input.value=defaults[input.name]??'';
	$('save-msg').textContent=W.setupDraft;
};
$('pause').onclick=async()=>{
	if(Date.now()<lockedUntil||!confirm(W.setupPauseHelp))return;
	$('pause').disabled=true;
	try{
		const result=await call('DELETE');
		if(!result.ok)throw new Error(W.setupPauseFailed);
		$('checks').replaceChildren();
		$('maintenance-msg').textContent=W.setupPaused;
		$('save-msg').textContent='';
	}catch(err){message('maintenance-msg',err)}
	finally{$('pause').disabled=false}
};
$('back').onclick=()=>location.reload();
$('logout').onclick=async()=>{
	$('logout').disabled=true;
	try{
		if(session){
			const result=await fetch('/api/setup',{method:'POST',headers:{Authorization:'Bearer '+encodeURIComponent(key),'X-Setup-Session':session,'X-Setup-Action':'logout'}});
			if(!result.ok && result.status!==403)throw new TypeError();
		}
	}catch(err){message('save-msg',err);$('logout').disabled=false;return}
	key=session=challenge='';
	form.reset();
	location.reload();
};
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
const message = (id, e) => { if(Date.now()>=lockedUntil)$(id).textContent = e instanceof TypeError ? ${inlineJson(t(lang, 'pageNetwork'))} : e.message; };
$('login').addEventListener('submit', async (e) => {
	e.preventDefault();
	if(!challenge)key = $('key').value.trim();
	const submit=$('login').querySelector('button');
	if(!key||submit.disabled)return;
	submit.disabled=true;
	$('login-msg').textContent = '';
	try {
		const data=await call('GET');
		if(data.challenge){
			challenge=data.challenge;
			$('key').value='';
			$('key').disabled=true;
			$('password').hidden=true;
			$('back').hidden=false;
			submit.textContent=W.setupLogin;
			$('factor').innerHTML=${inlineJson(codeField('login-code'))};
			$('factor').hidden=false;
			$('login-code').focus();
		}else{
			show(data);
			$('key').value='';
			challenge='';
			$('login').hidden = true;
			form.hidden = false;
		}
	} catch (err) { message('login-msg', err); }
	submit.disabled=Date.now()<lockedUntil;
});
form.addEventListener('submit', async (e) => {
	e.preventDefault();
	$('save').disabled = true;
	$('save-msg').textContent = W.setupSaving;
	try {
		const data = await call('POST', Object.fromEntries(new FormData(form)));
		show(data);
		$('maintenance-msg').textContent='';
		$('save-msg').textContent = W.setupSaved;
	} catch (err) { message('save-msg', err); }
	$('save').disabled = Date.now()<lockedUntil;
});
</script>
</body>
</html>`);
	response.headers.set(
		'Content-Security-Policy',
		`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
	);
	response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('Referrer-Policy', 'no-referrer');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	return response;
}
