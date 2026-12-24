import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const fixture = `
import { UserState } from './user-state.js';
export default { fetch: (req, env) => env.DATA.get(env.DATA.idFromName('42')).fetch(req) };
export class Fixture extends UserState {
	async fetch() {
		const { sql } = this.ctx.storage;
		const add = (userMsg) => this.addMessage({ userMsg, group: '-100', topicMsg: userMsg, thread: 7, fromUser: true });
		await add(1);
		await add(2);
		await this.countLogin('old');
		await this.countLogin('recent');
		const DAY = 86400000;
		sql.exec('UPDATE messages SET ts = ts - ? WHERE user_msg = 1', 31 * DAY);
		sql.exec("UPDATE logins SET since = since - ? WHERE ip = 'old'", DAY);
		const clean = async () => {
			await this.ctx.storage.deleteAlarm();
			await this.alarm();
			return (await this.ctx.storage.getAlarm()) - Date.now();
		};
		const next = await clean();
		await this.ctx.storage.put('state',{joinedAt:1});
		await this.holdMessage('42',{message_id:9});
		await this.admit('42',1);
		const quiz=await this.newQuiz(8);
		await this.claimUpdate(55);
		const live=sql.exec('SELECT key FROM transient ORDER BY key').toArray().map(r=>r.key);
		sql.exec('UPDATE transient SET expires=0');
		await clean();
		const expired=sql.exec('SELECT COUNT(*) AS n FROM transient').one().n;
		const answer=await this.answerQuiz(quiz.id,quiz.answer);
		const messages = sql.exec('SELECT user_msg FROM messages').toArray();
		const logins = sql.exec('SELECT ip FROM logins').toArray();
		this.clearLogin('recent');
		return Response.json({ next, messages, logins,live,expired,answer, nextWithoutLogin: await clean() });
	}
}`;

test('到期自動刪除訊息對應與登入紀錄，並排定下一次清理', async (t) => {
	const mf = new Miniflare({
		modules: true,
		modulesRoot: root,
		scriptPath: `${root}fixture.js`,
		script: fixture,
		modulesRules: [{ type: 'ESModule', include: ['**/*.js'] }],
		compatibilityDate: '2025-08-22',
		durableObjects: { DATA: { className: 'Fixture', useSQLite: true } },
	});
	t.after(() => mf.dispose());
	const result = await (await mf.dispatchFetch('https://fixture.test/')).json();
	assert.deepEqual(result.messages, [{ user_msg: 2 }]);
	assert.deepEqual(result.logins, [{ ip: 'recent' }]);
	assert.deepEqual(result.live, ['pending', 'quiz', 'rate', 'update:55']);
	assert.equal(result.expired, 0);
	assert.equal(result.answer, 'stale');
	const MINUTE = 60_000;
	assert.ok(result.next > 14 * MINUTE && result.next <= 15 * MINUTE);
	assert.ok(result.nextWithoutLogin > 29 * 1440 * MINUTE && result.nextWithoutLogin <= 30 * 1440 * MINUTE);
});
