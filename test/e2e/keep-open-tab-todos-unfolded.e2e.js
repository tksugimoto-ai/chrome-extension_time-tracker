// メモの URL のタブが開いている ToDo は、グループの一覧で古い ToDo として畳まないことを確かめる
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {launchExtension, resetStorage} from './extension.js';
import {groupRecordsByKey} from '../../chrome-extension/record-storage.js';

const startServer = async () => {
	const server = http.createServer((req, res) => res.end('ok'));
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	after(() => server.close());
	return `http://127.0.0.1:${server.address().port}`;
};

test('メモの URL のタブが開いている ToDo は、古い ToDo として畳まない', async () => {
	const origin = await startServer();
	const {ctx, base, errors} = await launchExtension();
	const page = await ctx.newPage();
	await page.goto(`${base}/main.html`);
	// グループ g に計測したことのある ToDo が 6 件。最後に計測したのが一番古い「古い」は畳まれる
	const now = Date.now();
	const titles = ['古い', '2', '3', '4', '5', '6'];
	const records = titles.map((title, i) => ({type: '開発', title, start: now - (10 - i) * 3600e3, end: now - (10 - i) * 3600e3 + 60e3}));
	await resetStorage(page, {
		type: [{name: '開発'}],
		todo: titles.map(title => ({type: '開発', title, group: 'g', ...(title === '古い' ? {memo: `${origin}/a`} : {})})),
		'todo-group': ['g'],
		'setting.use-todo-group': true,
		...Object.fromEntries(groupRecordsByKey(records)),
	});
	await page.reload();
	const old = page.getByRole('link', {name: '(古い)'});
	const showButton = page.getByRole('button', {name: '古いToDoを表示（1件）'});
	await showButton.waitFor();
	assert.equal(await old.count(), 0, 'タブが開いていなければ畳む');

	// タブを開くと畳まない
	const tab = await ctx.newPage();
	await tab.goto(`${origin}/a`);
	await old.waitFor();
	assert.equal(await showButton.count(), 0);

	// タブを閉じると、また畳む
	await tab.close();
	await showButton.waitFor();
	assert.equal(await old.count(), 0);

	assert.deepEqual(errors, []);
});
