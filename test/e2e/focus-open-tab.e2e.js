// ToDo のメモの URL をクリックすると、その URL のタブがすでに開いていれば切り替え、なければ新しいタブで開くこと
// 開いているタブがあるリンクに印が付くことを確かめる
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {launchExtension, resetStorage} from './extension.js';

const startServer = async () => {
	const server = http.createServer((req, res) => res.end('ok'));
	await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
	after(() => server.close());
	return `http://127.0.0.1:${server.address().port}`;
};

test('メモの URL のクリックで、開いているタブに切り替える', async () => {
	const origin = await startServer();

	const {ctx, base, errors} = await launchExtension();
	for (const path of ['/a', '/']) await (await ctx.newPage()).goto(origin + path);
	const page = await ctx.newPage();
	await page.goto(`${base}/main.html`);
	await resetStorage(page, {
		type: [{name: '開発'}],
		todo: [
			{type: '開発', title: '開いている', memo: `${origin}/a`},
			// 末尾の / なし。タブの URL (正規化された URL) と同じとみなす
			{type: '開発', title: '開いている (/ なし)', memo: origin},
			{type: '開発', title: '開いていない', memo: `${origin}/b`},
		],
	});
	await page.reload();
	const link = name => page.getByRole('link', {name: `(${name})`});
	/** 拡張のページからリンクをクリックし、url のタブに切り替わって、新しいタブが開かないことを確かめる */
	const clickFocuses = async (name, url) => {
		await page.bringToFront();
		const count = ctx.pages().length;
		await link(name).click();
		await page.waitForFunction(url => chrome.tabs.query({active: true, currentWindow: true}).then(([tab]) => tab.url === url), url, {polling: 100});
		assert.equal(ctx.pages().length, count, '新しいタブは開かない');
	};
	/** リンクをクリックし、新しいタブで url が開くことを確かめる */
	const clickOpens = async (name, url, modifiers = []) => {
		await page.bringToFront();
		const [newPage] = await Promise.all([ctx.waitForEvent('page'), link(name).click({modifiers})]);
		await newPage.waitForLoadState();
		assert.equal(newPage.url(), url);
		return newPage;
	};

	await clickFocuses('開いている', `${origin}/a`);
	await clickFocuses('開いている (/ なし)', `${origin}/`);

	const newPage = await clickOpens('開いていない', `${origin}/b`);
	// 新しいタブから拡張のページを操作できない (noopener)
	assert.equal(await newPage.evaluate(() => window.opener), null);
	// もう一度クリックすると、今度は開いたタブに切り替える
	await clickFocuses('開いていない', `${origin}/b`);

	// Ctrl を押しながらのクリックは、開いていても新しいタブで開く
	await clickOpens('開いている', `${origin}/a`, ['Control']);

	assert.deepEqual(errors, []);
});

test('開いているタブがあるリンクに印が付き、タブの開閉・移動で変わる', async () => {
	const origin = await startServer();
	const {ctx, base, errors} = await launchExtension();
	const tabA = await ctx.newPage();
	await tabA.goto(`${origin}/a`);
	const page = await ctx.newPage();
	await page.goto(`${base}/main.html`);
	await resetStorage(page, {
		type: [{name: '開発'}],
		todo: [
			{type: '開発', title: 'A', memo: `${origin}/a`},
			// 末尾の / なしでも、開いているタブ (/ あり) と同じとみなす
			{type: '開発', title: 'ルート', memo: origin},
			{type: '開発', title: 'B', memo: `${origin}/b`},
		],
	});
	await page.reload();
	// リンクの文字 → 印があるか
	await page.evaluate(() => window.readMarks = () => Object.fromEntries([...document.querySelectorAll('li:has(a)')]
		.map(li => [li.querySelector('a').innerText, li.querySelector('.open-tab') !== null])));
	const waitMarks = async expected => {
		await page.waitForFunction(expected => JSON.stringify(window.readMarks()) === expected, JSON.stringify(expected), {polling: 100, timeout: 5000})
			// 待ちきれなくても、下の assert で違いを表示する
			.catch(() => {});
		assert.deepEqual(await page.evaluate(() => window.readMarks()), expected);
	};
	await waitMarks({'(A)': true, '(ルート)': false, '(B)': false});

	// タブを開く
	const tabRoot = await ctx.newPage();
	await tabRoot.goto(`${origin}/`);
	await waitMarks({'(A)': true, '(ルート)': true, '(B)': false});
	// タブの中で別の URL へ移動する
	await tabRoot.goto(`${origin}/b`);
	await waitMarks({'(A)': true, '(ルート)': false, '(B)': true});
	// タブを閉じる
	await tabA.close();
	await waitMarks({'(A)': false, '(ルート)': false, '(B)': true});

	assert.deepEqual(errors, []);
});
