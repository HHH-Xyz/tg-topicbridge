// 教學頁的互動示範，文字在各語言頁面的 demo-text
{
const $=id=>document.getElementById(id);
const T=JSON.parse($('demo-text').textContent);
const st={u:[['',T.hi,'14:02'],['me',T.ask,'14:03'],['',T.ans,'14:05']],
s:[['cust',T.ask,'14:03'],['me',T.ans,'14:05']],notes:[],ban:false};
const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;if(text)e.textContent=text;return e};
const ticks='<svg viewBox="0 0 17 11"><path d="M1 6l3.500 3.500L11 2M7.500 9l.5.500L15 2"/></svg>';
const row=(k,[c,text,at])=>{
	const r=el('div','row '+c),m=el('div','m');
	if(k==='s'&&c!=='me')m.append(el('b','',T.shop));
	m.append(text);
	const t=el('time','',at);if(c==='me')t.insertAdjacentHTML('beforeend',ticks);
	m.append(t);r.append(m);
	if(c==='cust')r.append(el('div','kb',T.from));
	return r;
};
const draw=()=>{for(const k of['u','s']){const log=$(k+'log');log.replaceChildren(el('div','day',T.today),...st[k].map(x=>row(k,x)));log.scrollTop=log.scrollHeight}};
const add=(k,c,t)=>{st[k].push([c,t,new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})]);draw()};
const later=f=>setTimeout(f,450);
function send(side,text){
	text=text.trim();if(!text)return;
	add(side,'me',text);
	if(side==='u')return later(()=>st.ban?add('u','sys',T.banned):add('s','cust',text));
	if(text[0]!=='/')return later(()=>add('u','',text));
	const [,cmd,rest]=/^\/(\S*)\s*([\s\S]*)$/.exec(text);
	later(()=>{
		let r=T.unknown;
		switch(cmd.toLowerCase()){
			case'help':r=T.help+'\n/note …\n/notes\n/close\n/ban\n/unban';break;
			case'note':if(rest){st.notes.push(rest);r=T.noted}else r=T.usage;break;
			case'notes':r=st.notes.length?T.notes.replace('{n}',st.notes.length)+'\n\n'+st.notes.map((n,i)=>`${i+1}. ${n}`).join('\n'):T.empty;break;
			case'ban':st.ban=true;r=T.ban.replace('{uid}','123456789');break;
			case'unban':st.ban=false;r=T.unban.replace('{uid}','123456789');break;
			case'close':add('u','',T.closed);r=T.close;break;
			case'who':case'open':case'trust':case'del':case'clear':case'clearverify':r=T.only;
		}
		add('s','sys',r);
	});
}
for(const k of['u','s'])$(k+'form').addEventListener('submit',e=>{e.preventDefault();send(k,$(k+'in').value);$(k+'in').value=''});
document.querySelectorAll('.try button').forEach(b=>b.addEventListener('click',()=>send(b.dataset.s,b.dataset.t)));
draw();
}
