import { describe, expect, test } from "vitest";
import {
	articleState,
	BLOG_URL,
	backgroundBehind,
	DIV_CSS,
	ICON_URL,
	openBlog,
	POPULAR,
	popoverCount,
	setupBrowser,
	showComments,
	style,
} from "./helpers.js";

setupBrowser();

describe("Ctrl+Q on a Hatena Blog article", () => {
	test("shows the comments without changing the article", async () => {
		const page = await openBlog();
		const before = await articleState(page);
		expect(before.container.left).toBeGreaterThan(100);

		await showComments(page);

		expect(await articleState(page)).toEqual(before);
	});

	test("does not widen a narrow window", async () => {
		const page = await openBlog({ width: 700 });
		const before = await articleState(page);

		await showComments(page);

		expect(await articleState(page)).toEqual(before);
	});

	test("keeps the article in place when the entry has no comments", async () => {
		const page = await openBlog({ entry: "entry-no-comments.html" });
		const before = await articleState(page);

		await showComments(page, "コメントはまだありません");

		expect(await articleState(page)).toEqual(before);
	});

	test("does nothing when the entry page has no comment section", async () => {
		const page = await openBlog({
			entry: "entry-without-comments-section.html",
		});
		const before = await articleState(page);

		await page.keyboard.press("Control+q");
		await page.waitForLoadState("networkidle");

		expect(await popoverCount(page)).toBe(0);
		expect(await articleState(page)).toEqual(before);
		expect(page.errors).toEqual([]);
	});

	test("shows the comments styled by Hatena Bookmark's stylesheet", async () => {
		const page = await openBlog();
		await showComments(page);

		await expect
			.poll(() =>
				style(
					page.locator(POPULAR).locator(".entry-comment-username a"),
					"color",
				),
			)
			.toBe("rgb(0, 154, 208)");
		expect(await page.locator(POPULAR).getByAltText("非公開").isVisible()).toBe(
			false,
		);
		expect(
			await page.locator(POPULAR).getByText("お気に入りに追加").isVisible(),
		).toBe(false);
	});

	for (const [name, hostCss] of [
		["the article's body", ""],
		["every div of the article", DIV_CSS],
	]) {
		test(`shows the comments in Hatena Bookmark's font even when the page styles ${name}`, async () => {
			const page = await openBlog({ hostCss });
			await showComments(page);

			const text = page.locator(POPULAR).locator(".entry-comment-text");
			expect(await style(text, "fontSize")).toBe("16px");
			expect(await style(text, "lineHeight")).toBe("24px");
			expect(await style(text, "textAlign")).toBe("left");
			expect(await style(text, "fontFamily")).toMatch(/^Helvetica,/);
		});

		test(`wraps a long URL in a comment even when the page styles ${name}`, async () => {
			const page = await openBlog({ hostCss });
			await showComments(page);

			const overflow = await page.evaluate(() => {
				const popover = document.querySelector("#hatena-comments-popover");
				return popover.scrollWidth - popover.clientWidth;
			});
			expect(overflow).toBe(0);
		});
	}

	test("links in the comments point to Hatena Bookmark", async () => {
		const page = await openBlog();
		await showComments(page);

		const hrefs = await page
			.locator(POPULAR)
			.locator("a")
			.evaluateAll((links) => links.map((a) => a.href));
		expect(hrefs).toEqual([
			"https://b.hatena.ne.jp/someuser/",
			"https://b.hatena.ne.jp/someuser/",
			"https://b.hatena.ne.jp/search?q=a&b=1",
			"https://b.hatena.ne.jp/someuser/%E8%BB%A2%E5%A3%B2/",
			"https://b.hatena.ne.jp/someuser/20261126#bookmark-1",
			"https://b.hatena.ne.jp/entry/1/comment/someuser",
			"https://b.hatena.ne.jp/#bookmark-1",
		]);
		// Images are fetched from Hatena and shown as data: URLs.
		await expect
			.poll(() =>
				page
					.locator(POPULAR)
					.locator("img")
					.evaluateAll((imgs) => imgs.map((img) => img.src.slice(0, 15))),
			)
			.toEqual(["data:image/png;", "data:image/svg+"]);
		expect(page.gmCount(ICON_URL)).toBe(1);
		expect(page.gmCount("https://b.hatena.ne.jp/images/icon-private.svg")).toBe(
			1,
		);
	});

	test("links in the article keep pointing to the blog", async () => {
		const page = await openBlog();
		await showComments(page);

		const state = await articleState(page);
		expect(state.baseURI).toBe(BLOG_URL);
		expect(state.hostLink).toBe("https://blog.example.test/about");
	});

	const themes = [
		{
			name: "a light OS",
			colorScheme: "light",
			background: "rgb(255, 255, 255)",
			text: "rgb(51, 51, 51)",
		},
		{
			name: "a dark OS",
			colorScheme: "dark",
			background: "rgb(28, 28, 28)",
			text: "rgb(232, 232, 232)",
		},
		{
			name: "a dark-themed article on a light OS",
			colorScheme: "light",
			hostCss: "html{color-scheme:dark} body{color:#fff;background:#000}",
			background: "rgb(255, 255, 255)",
			text: "rgb(51, 51, 51)",
		},
		{
			name: "a light-themed article on a dark OS",
			colorScheme: "dark",
			hostCss: "body{color:#000;background:#fff}",
			background: "rgb(28, 28, 28)",
			text: "rgb(232, 232, 232)",
		},
		{
			name: "an article that styles every div, on a light OS",
			colorScheme: "light",
			hostCss: DIV_CSS,
			background: "rgb(255, 255, 255)",
			text: "rgb(51, 51, 51)",
		},
		{
			name: "an article that styles every div, on a dark OS",
			colorScheme: "dark",
			hostCss: DIV_CSS,
			background: "rgb(28, 28, 28)",
			text: "rgb(232, 232, 232)",
		},
	];
	for (const theme of themes) {
		test(`comment text is readable on ${theme.name}`, async () => {
			const page = await openBlog(theme);
			await showComments(page);

			const text = page.locator(POPULAR).locator(".entry-comment-text");
			expect(await backgroundBehind(text)).toBe(theme.background);
			expect(await style(text, "color")).toBe(theme.text);
		});
	}

	test("pressing Ctrl+Q again shows a single popover", async () => {
		const page = await openBlog();
		await showComments(page);
		await showComments(page);

		expect(await popoverCount(page)).toBe(1);
	});
});
