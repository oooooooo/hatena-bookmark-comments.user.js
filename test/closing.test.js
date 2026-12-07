import { describe, expect, test } from "vitest";
import {
	articleState,
	COMMENT,
	openBlog,
	POPULAR,
	popoverCount,
	setupBrowser,
	showComments,
} from "./helpers.js";

setupBrowser();

describe("closing the comments", () => {
	const closers = {
		"the × button": (page) => page.locator("#close-hatena-popover").click(),
		Escape: (page) => page.keyboard.press("Escape"),
		"a click outside": (page) => page.mouse.click(5, 880),
	};

	for (const [name, close] of Object.entries(closers)) {
		test(`${name} hides the comments and leaves the article as it was`, async () => {
			const page = await openBlog();
			const before = await articleState(page);
			await showComments(page);

			await close(page);

			await expect.poll(() => popoverCount(page)).toBe(0);
			expect(await articleState(page)).toEqual(before);
			expect(page.errors).toEqual([]);
		});

		test(`${name} works after Ctrl+Q was pressed twice`, async () => {
			const page = await openBlog();
			await showComments(page);
			await showComments(page);

			await close(page);

			await expect.poll(() => popoverCount(page)).toBe(0);
			expect(page.errors).toEqual([]);
		});
	}

	test("Ctrl+Q shows the comments again after closing", async () => {
		const page = await openBlog();
		const before = await articleState(page);
		await showComments(page);
		await page.keyboard.press("Escape");

		await showComments(page);

		expect(await popoverCount(page)).toBe(1);
		expect(await page.getByText(COMMENT).isVisible()).toBe(true);
		expect(await articleState(page)).toEqual(before);
	});

	test("a click on a comment keeps them open", async () => {
		const page = await openBlog();
		await showComments(page);

		await page.locator(POPULAR).locator(".entry-comment-text").click();

		expect(await page.getByText(COMMENT).isVisible()).toBe(true);
	});

	test("a click on the bar around the × button keeps them open", async () => {
		const page = await openBlog();
		await showComments(page);

		const bar = await page.locator("#close-hatena-popover").evaluate((b) => {
			const r = b.parentElement.getBoundingClientRect();
			return { x: r.left + 10, y: r.top + r.height / 2 };
		});
		await page.mouse.click(bar.x, bar.y);

		expect(await page.getByText(COMMENT).isVisible()).toBe(true);
	});
});
