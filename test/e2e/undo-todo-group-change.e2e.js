// ToDo のグループを変えたら、何をどこへ移したかを画面の下に出し、元に戻せることを確かめる
//   - 移動先で古い ToDo として畳まれる ToDo も、移動先の一覧を開いて見えるようにする
//   - 「元に戻す」で元のグループへ戻し、「×」では戻さずに閉じる
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {launchExtension, resetStorage} from './extension.js';
import {recordKeyOf as monthKey} from '../../chrome-extension/record-storage.js';

test('ToDo のグループの変更を元に戻せる', async () => {
	const {ctx, base, errors} = await launchExtension();
	const now = Date.now();
	const day = 24 * 3600e3;
	const record = (title, start) => ({type: '開発', title, start, end: start + 60e3});
	// B には最近計測した ToDo が 5 件あるので、10 日前に計測した「移す」は B では古い ToDo として畳まれる
	const records = [
		record('移す', now - 10 * day),
		...['b1', 'b2', 'b3', 'b4', 'b5'].map((title, i) => record(title, now - (i + 2) * 60e3)),
	];
	const items = {
		type: [{name: '開発'}],
		todo: [
			{type: '開発', title: '移す', group: 'A'},
			...['b1', 'b2', 'b3', 'b4', 'b5'].map(title => ({type: '開発', title, group: 'B'})),
		],
		'todo-group': ['A', 'B'],
		'setting.use-todo-group': true,
	};
	for (const r of records) (items[monthKey(r.start)] ??= []).push(r);

	const page = await ctx.newPage();
	await page.goto(`${base}/main.html`);
	await resetStorage(page, items);
	await page.reload();
	await page.locator('h3', {hasText: 'B'}).waitFor();
	// ToDo 側の編集モード（2つ目のタブ）
	await page.getByRole('button', {name: '編集モード'}).nth(1).click();

	const bar = page.getByRole('status');
	const row = page.locator('li', {has: page.locator('input[value="移す"]')});
	const groupSelect = row.locator('select').first();
	/** 「移す」が表示されている一覧の見出し。表示されていなければ null */
	const shownUnder = () => page.evaluate(() => {
		const input = [...document.querySelectorAll('input')].find(input => input.value === '移す');
		return input?.closest('ul').previousElementSibling.firstChild.textContent ?? null;
	});
	const storedGroup = async () => (await page.evaluate(() => chrome.storage.local.get('todo'))).todo[0].group;

	assert.equal(await bar.count(), 0);
	assert.equal(await shownUnder(), 'A');

	// A → B: 移動先が畳まれていても開いて見せる
	await groupSelect.selectOption('B');
	await bar.waitFor();
	assert.equal(await bar.innerText(), '「開発(移す)」を「A」から「B」へ移動しました 元に戻す ×');
	assert.equal(await storedGroup(), 'B');
	assert.equal(await shownUnder(), 'B');

	// 元に戻す
	await bar.getByRole('button', {name: '元に戻す'}).click();
	assert.equal(await bar.count(), 0);
	assert.equal(await storedGroup(), 'A');
	assert.equal(await shownUnder(), 'A');

	// グループなしへ移して、× で閉じる（戻さない）
	await groupSelect.selectOption('');
	assert.equal(await bar.innerText(), '「開発(移す)」を「A」から「(グループなし)」へ移動しました 元に戻す ×');
	await bar.getByRole('button', {name: '×'}).click();
	assert.equal(await bar.count(), 0);
	assert.equal(await storedGroup(), undefined);
	assert.equal(await shownUnder(), '(グループなし)');

	assert.deepEqual(errors, []);
});
