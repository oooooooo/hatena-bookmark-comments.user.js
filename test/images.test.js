import { describe, expect, test } from "vitest";
import {
	COMMENT,
	expectHatenaStyles,
	expectNoNoise,
	GITHUB_CSP,
	ICON_URL,
	iconLoaded,
	manyComments,
	openBlog,
	POPULAR,
	popoverCount,
	RECENT,
	RECENT_ICON_URL,
	remoteUrlsInSheets,
	setupBrowser,
	showComments,
	style,
} from "./helpers.js";

setupBrowser();

describe("images arriving after the comments", () => {
	test("the comments show without waiting for slow icons, which fill in later", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: { [ICON_URL]: { delay: 2000 } },
		});
		await page.keyboard.press("Control+q");
		await page.getByText(COMMENT).waitFor({ timeout: 1000 });

		expect(await iconLoaded(page)).toBe(false);
		await expect.poll(() => iconLoaded(page), { timeout: 4000 }).toBe(true);
		expect(
			page.consoleErrors.filter((text) => !text.includes("blog.example.test")),
		).toEqual([]);
	});

	test("the comments show without waiting for slow stylesheet images", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: {
				"https://b.st-hatena.com/test/images/comment.svg": { delay: 2000 },
			},
		});
		await page.keyboard.press("Control+q");
		await page.getByText(COMMENT).waitFor({ timeout: 1000 });

		await expectHatenaStyles(page);
		await expect
			.poll(
				() => style(page.locator(".entry-comment-title"), "backgroundImage"),
				{ timeout: 4000 },
			)
			.toMatch(/^url\("data:image\/svg\+xml/);
	});

	test("a stylesheet image Hatena does not have leaves the rest styled", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: {
				"https://b.st-hatena.com/test/images/comment.svg": { status: 404 },
			},
		});
		await showComments(page);

		await expect
			.poll(() =>
				style(page.locator(".entry-comments h3 span"), "backgroundImage"),
			)
			.toMatch(/^url\("data:image\/svg\+xml/);
		expect(
			await style(page.locator(".entry-comment-title"), "backgroundImage"),
		).toBe("none");
		await expectHatenaStyles(page);
		expect(page.errors).toEqual([]);
	});
});

describe("Hatena's images, fetched by the userscript manager", () => {
	const ICON_DELAY = { [ICON_URL]: { delay: 1500 } };
	const CSS_IMAGE = "https://b.st-hatena.com/test/images/comment.svg";

	test("icons waiting to arrive take no space for alt text and cause no errors", async () => {
		const page = await openBlog({ csp: GITHUB_CSP, gm: ICON_DELAY });
		await page.keyboard.press("Control+q");
		await page.getByText(COMMENT).waitFor();

		const src = await page
			.locator(POPULAR)
			.getByAltText("someuser")
			.evaluate((img) => img.getAttribute("src"));
		expect(src).toMatch(/^data:image\/gif/);
		expect(await remoteUrlsInSheets(page)).toEqual([]);
		await expect.poll(() => iconLoaded(page), { timeout: 4000 }).toBe(true);
		expectNoNoise(page);
	});

	test("Ctrl+Q again while icons are on their way still shows them, fetched once", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: { ...ICON_DELAY, [CSS_IMAGE]: { delay: 1500 } },
		});
		await page.keyboard.press("Control+q");
		await page.getByText(COMMENT).waitFor();
		await showComments(page);

		await expect.poll(() => iconLoaded(page), { timeout: 4000 }).toBe(true);
		await expect
			.poll(
				() => style(page.locator(".entry-comment-title"), "backgroundImage"),
				{
					timeout: 4000,
				},
			)
			.toMatch(/^url\("data:image\/svg/);
		expect(page.gmCount(ICON_URL)).toBe(1);
		expect(page.gmCount(CSS_IMAGE)).toBe(1);
		expect(await popoverCount(page)).toBe(1);
		expectNoNoise(page);
	});

	test("Escape while images are on their way leaves nothing behind, and reopening reuses them", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: { ...ICON_DELAY, [CSS_IMAGE]: { delay: 1500 } },
		});
		await page.keyboard.press("Control+q");
		await page.getByText(COMMENT).waitFor();
		await page.keyboard.press("Escape");
		await page.waitForTimeout(2000);

		expect(await popoverCount(page)).toBe(0);
		expectNoNoise(page);

		await showComments(page);
		await expect.poll(() => iconLoaded(page)).toBe(true);
		expect(page.gmCount(ICON_URL)).toBe(1);
		expect(page.gmCount(CSS_IMAGE)).toBe(1);
		expectNoNoise(page);
	});

	test("an image that never arrives does not hold back the others", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: { [CSS_IMAGE]: "hang", [ICON_URL]: "hang" },
		});
		await showComments(page);

		await expect
			.poll(() =>
				style(page.locator(".entry-comments h3 span"), "backgroundImage"),
			)
			.toMatch(/^url\("data:image\/svg/);
		await expect.poll(() => iconLoaded(page, "recentuser")).toBe(true);
		await page.getByText("新着コメント").click();
		expect(await page.getByText(RECENT).isVisible()).toBe(true);
		expect(await remoteUrlsInSheets(page)).toEqual([]);
		expectNoNoise(page);
	});

	test("an answer that is not an image is not shown as one", async () => {
		const login = { type: "text/html", body: "<h1>Log in</h1>" };
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: { [CSS_IMAGE]: login, [ICON_URL]: login },
		});
		await showComments(page);
		await expect
			.poll(() =>
				style(page.locator(".entry-comments h3 span"), "backgroundImage"),
			)
			.toMatch(/^url\("data:image\/svg/);
		await page.waitForTimeout(300);

		expect(
			await page
				.locator(POPULAR)
				.getByAltText("someuser")
				.evaluate((img) => img.getAttribute("src")),
		).toMatch(/^data:image\/gif/);
		expect(
			await style(page.locator(".entry-comment-title"), "backgroundImage"),
		).toBe("none");
		expect(page.gmCount(ICON_URL)).toBe(1);
		expectNoNoise(page);
	});

	test("an image both stylesheets use is fetched once and shown by both", async () => {
		const page = await openBlog({ csp: GITHUB_CSP });
		await showComments(page);

		for (const selector of [
			".entry-comment-title",
			`${POPULAR} .list-star-container`,
		]) {
			await expect
				.poll(() => style(page.locator(selector), "backgroundImage"))
				.toMatch(/^url\("data:image\/svg/);
		}
		expect(page.gmCount(CSS_IMAGE)).toBe(1);
		expect(await remoteUrlsInSheets(page)).toEqual([]);
		expectNoNoise(page);
	});

	test("the hidden 新着コメント icons are ready when the tab is opened, also after reopening", async () => {
		const page = await openBlog({ csp: GITHUB_CSP });
		await showComments(page);
		await page.getByText("新着コメント").click();
		await expect.poll(() => iconLoaded(page, "recentuser")).toBe(true);
		await page.keyboard.press("Escape");

		await showComments(page);
		await page.getByText("新着コメント").click();

		await expect.poll(() => iconLoaded(page, "recentuser")).toBe(true);
		expect(page.gmCount(RECENT_ICON_URL)).toBe(1);
		expect(page.gmCount("https://b.hatena.ne.jp/images/icon-private.svg")).toBe(
			1,
		);
		expectNoNoise(page);
	});

	test("many comments fetch the shared icon once and show it everywhere, without CSP too", async () => {
		const page = await openBlog({ entryHtml: manyComments() });
		await showComments(page);

		await expect.poll(() => iconLoaded(page)).toBe(true);
		expect(page.gmCount(ICON_URL)).toBe(1);
		expect(await remoteUrlsInSheets(page)).toEqual([]);
		expectNoNoise(page);
	});
});
