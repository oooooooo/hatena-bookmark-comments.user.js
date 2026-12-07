import { describe, expect, test } from "vitest";
import {
	BLOG_URL,
	ENTRY_URL,
	expectPlacedForEyes,
	expectShowing,
	GITHUB_CSP,
	manyRecent,
	onlyRecent,
	openBlog,
	popoverBox,
	popoverCount,
	RECENT,
	RECENT_PANEL,
	setupBrowser,
	showComments,
	style,
	TAB_ACTIVE,
} from "./helpers.js";

setupBrowser();

describe("the 注目コメント and 新着コメント tabs", () => {
	for (const [name, csp] of [
		["a page without CSP", undefined],
		["GitHub", GITHUB_CSP],
	]) {
		test(`新着コメント shows the recent comments and 注目コメント brings back the popular ones on ${name}`, async () => {
			const page = await openBlog({ csp });
			await showComments(page);
			await expectShowing(page, "popular");

			await page.getByText("新着コメント").click();
			await expectShowing(page, "recent");

			await page.getByText("注目コメント").click();
			await expectShowing(page, "popular");
		});

		test(`the recent comments have their icons and Hatena links on ${name}`, async () => {
			const page = await openBlog({ csp });
			await showComments(page);

			await page.getByText("新着コメント").click();

			const icon = page.locator(RECENT_PANEL).getByAltText("recentuser");
			await expect
				.poll(() =>
					icon.evaluate((img) => img.complete && img.naturalWidth === 1),
				)
				.toBe(true);
			expect(
				await page
					.locator(RECENT_PANEL)
					.locator(".entry-comment-username a")
					.evaluate((a) => a.href),
			).toBe("https://b.hatena.ne.jp/recentuser/");
		});
	}

	test("clicking the tab already shown keeps it shown", async () => {
		const page = await openBlog();
		await showComments(page);

		await page.getByText("新着コメント").click();
		await page.getByText("新着コメント").click();
		await expectShowing(page, "recent");

		await page.getByText("注目コメント").click();
		await page.getByText("注目コメント").click();
		await expectShowing(page, "popular");
	});

	test("clicking a comment does not switch tabs", async () => {
		const page = await openBlog();
		await showComments(page);
		await page.getByText("新着コメント").click();

		await page.locator(RECENT_PANEL).locator(".entry-comment-text").click();

		await expectShowing(page, "recent");
	});

	test("a disabled 注目コメント does nothing while recent comments are shown", async () => {
		const page = await openBlog({ entryHtml: onlyRecent() });
		await showComments(page, RECENT);

		await page.getByText("注目コメント").click();

		expect(await page.getByText(RECENT).isVisible()).toBe(true);
		expect(await style(page.getByText("新着コメント"), "color")).toBe(
			TAB_ACTIVE,
		);
	});

	test("a disabled tab does nothing when there are no comments", async () => {
		const page = await openBlog({ entry: "entry-no-comments.html" });
		await showComments(page, "コメントはまだありません");

		await page.getByText("注目コメント").click();

		expect(await page.getByText("コメントはまだありません").isVisible()).toBe(
			true,
		);
		expect(await style(page.getByText("新着コメント"), "color")).toBe(
			TAB_ACTIVE,
		);
	});

	test("30 recent comments stay inside the popover at the same place", async () => {
		const page = await openBlog({ entryHtml: manyRecent() });
		await showComments(page);
		const before = await popoverBox(page);

		await page.getByText("新着コメント").click();

		const after = await popoverBox(page);
		expectPlacedForEyes(after);
		expect(after.top).toBe(before.top);
		expect(after.height).toBeCloseTo(720, 0);
		await page.locator("#close-hatena-popover").click();
		await expect.poll(() => popoverCount(page)).toBe(0);
	});

	test("the tabs work after Ctrl+Q is pressed twice", async () => {
		const page = await openBlog();
		await showComments(page);
		await showComments(page);

		await page.getByText("新着コメント").click();

		await expectShowing(page, "recent");
	});

	test("Ctrl+Q again opens on 注目コメント, and the tabs still work", async () => {
		const page = await openBlog();
		await showComments(page);
		await page.getByText("新着コメント").click();
		await page.keyboard.press("Escape");

		await showComments(page);
		await expectShowing(page, "popular");

		await page.getByText("新着コメント").click();
		await expectShowing(page, "recent");
	});
});

describe("Readmore under 新着コメント", () => {
	for (const [name, csp] of [
		["a page without CSP", undefined],
		["GitHub", GITHUB_CSP],
	]) {
		test(`opens the entry's Hatena Bookmark page in a new tab on ${name}`, async () => {
			const page = await openBlog({ csp });
			await showComments(page);
			await page.getByText("新着コメント").click();

			const [tab] = await Promise.all([
				page.context().waitForEvent("page"),
				page.getByText("Readmore").click(),
			]);

			expect(tab.url()).toBe(ENTRY_URL);
			expect(await page.getByText(RECENT).isVisible()).toBe(true);
			expect(page.url()).toBe(BLOG_URL);
		});
	}
});
