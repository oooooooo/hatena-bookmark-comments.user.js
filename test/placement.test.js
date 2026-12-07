import { describe, expect, test } from "vitest";
import {
	COMMENT,
	closeContext,
	expectPlacedForEyes,
	manyComments,
	openBlog,
	popoverBox,
	popoverCount,
	setupBrowser,
	showComments,
} from "./helpers.js";

setupBrowser();

describe("where the comments appear", () => {
	const amounts = [
		[
			"no comments",
			{ entry: "entry-no-comments.html" },
			"コメントはまだありません",
		],
		["one comment", {}, COMMENT],
		["many comments", { entryHtml: manyComments() }, COMMENT],
	];
	const windows = [
		{ width: 1400, height: 900 },
		{ width: 1837, height: 1850 },
	];

	for (const size of windows) {
		test(`the top edge stays put whatever the number of comments in a ${size.width}x${size.height} window`, async () => {
			const boxes = [];
			for (const [, options, text] of amounts) {
				const page = await openBlog({ ...options, ...size });
				await showComments(page, text);
				const box = await popoverBox(page);
				expectPlacedForEyes(box);
				boxes.push(box);
				await closeContext();
			}
			expect(boxes[1].top).toBe(boxes[0].top);
			expect(boxes[2].top).toBe(boxes[0].top);
			expect(boxes[1].left).toBe(boxes[0].left);
			expect(boxes[2].left).toBe(boxes[0].left);
		});
	}

	test("many comments fill 80% of the window and scroll inside it with the × button in view", async () => {
		const page = await openBlog({ entryHtml: manyComments() });
		await showComments(page);

		const box = await popoverBox(page);
		expect(box.height).toBeCloseTo(720, 0);
		const scrolled = await page.evaluate(() => {
			const popover = document.querySelector("#hatena-comments-popover");
			const scrollable = popover.scrollHeight > popover.clientHeight;
			popover.scrollTop = 2000;
			return { scrollable, scrollTop: popover.scrollTop };
		});
		expect(scrolled.scrollable).toBe(true);
		expect(scrolled.scrollTop).toBeGreaterThan(0);
		await page.locator("#close-hatena-popover").click();
		await expect.poll(() => popoverCount(page)).toBe(0);
	});

	test("appears at the same place on a page scrolled down, and stays when the page scrolls", async () => {
		const page = await openBlog({ hostCss: "body{height:5000px}" });
		await page.evaluate(() => scrollTo(0, 2000));
		await showComments(page);
		expectPlacedForEyes(await popoverBox(page));
		const before = await popoverBox(page);

		await page.evaluate(() => scrollBy(0, 500));

		expect(await popoverBox(page)).toEqual(before);
	});

	test("moves with the window when the window is resized", async () => {
		const page = await openBlog();
		await showComments(page);

		await page.setViewportSize({ width: 1837, height: 1850 });

		const box = await popoverBox(page);
		expect(box.viewport).toEqual({ width: 1837, height: 1850 });
		expectPlacedForEyes(box);
	});

	test("fits a window narrower than the popover and keeps the × button usable", async () => {
		const page = await openBlog({ width: 700 });
		await showComments(page);

		expectPlacedForEyes(await popoverBox(page));
		const button = await page.locator("#close-hatena-popover").boundingBox();
		expect(button.x + button.width).toBeLessThanOrEqual(700);
		await page.locator("#close-hatena-popover").click();
		await expect.poll(() => popoverCount(page)).toBe(0);
	});

	test("appears at the same place after Ctrl+Q twice and after reopening", async () => {
		const page = await openBlog();
		await showComments(page);
		const first = await popoverBox(page);
		await showComments(page);
		expect(await popoverBox(page)).toEqual(first);
		await page.keyboard.press("Escape");
		await showComments(page);
		expect(await popoverBox(page)).toEqual(first);
	});

	for (const hostCss of ["div{height:100%}", "div{padding:40px}"]) {
		test(`hugs the comments without empty space on a page with ${hostCss}`, async () => {
			const page = await openBlog({ hostCss });
			await showComments(page);

			const gap = await page.evaluate(() => {
				const popover = document.querySelector("#hatena-comments-popover");
				const wrapper = popover.shadowRoot.querySelector(".hatena-comments");
				const inner = popover.getBoundingClientRect();
				const content = wrapper.getBoundingClientRect();
				return {
					top: content.top - inner.top,
					bottom: inner.bottom - content.bottom,
					left: content.left - inner.left,
				};
			});
			// 1px is the popover's border.
			expect(gap).toEqual({ top: 1, bottom: 1, left: 1 });
		});
	}

	const pageCss = [
		"div{margin:40px}",
		"div{inset:auto}",
		"div{position:relative;top:100px;left:100px}",
		"div{transform:translate(100px,100px)}",
		"div{translate:100px 100px;scale:0.5;rotate:1deg}",
		"div{padding:40px;border:10px solid red}",
		"*{box-sizing:content-box}",
		"*,*::before,*::after{box-sizing:border-box}",
		"div{width:100%;height:100%;max-height:none;max-width:none}",
		"[popover]{margin:auto;inset:0}",
		"body{transform:scale(1)}",
	];
	for (const hostCss of pageCss) {
		test(`stays in place on a page with ${hostCss}`, async () => {
			const page = await openBlog({ hostCss });
			await showComments(page);

			expectPlacedForEyes(await popoverBox(page));
		});
	}
});
