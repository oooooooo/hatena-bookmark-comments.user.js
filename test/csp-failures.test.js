import { describe, expect, test } from "vitest";
import {
	COMMENT,
	expectHatenaStyles,
	expectOwnLook,
	GITHUB_CSP,
	ICON_URL,
	iconLoaded,
	manyComments,
	openBlog,
	POPULAR,
	popoverCount,
	STRICT_CSP,
	STYLESHEETS,
	setupBrowser,
	showComments,
	style,
} from "./helpers.js";

setupBrowser();

describe("on a page whose CSP blocks Hatena's files, when things go wrong", () => {
	test("applies Hatena's stylesheets even when the browser cannot fetch them", async () => {
		const page = await openBlog({ browserBlocked: STYLESHEETS });
		await showComments(page);

		await expectHatenaStyles(page);
	});

	test("fetches each icon once through the userscript manager, even when the page allows them", async () => {
		const page = await openBlog({ entryHtml: manyComments() });
		await showComments(page);

		await expect.poll(() => iconLoaded(page)).toBe(true);
		expect(page.gmCount(ICON_URL)).toBe(1);
	});

	test("shows the comments without icons when the page allows no image hosts", async () => {
		const page = await openBlog({ csp: "default-src 'none'; img-src 'self'" });
		await showComments(page);

		await expectHatenaStyles(page);
		await page.waitForTimeout(500);
		expect(page.gmCount(ICON_URL)).toBe(1);
		expect(page.errors).toEqual([]);
	});

	test("gives up on an icon Hatena no longer has after one try", async () => {
		const page = await openBlog({
			csp: GITHUB_CSP,
			gm: { [ICON_URL]: { status: 404 } },
		});
		await showComments(page);
		await page.waitForTimeout(500);

		expect(page.gmCount(ICON_URL)).toBe(1);
		const src = await page
			.getByAltText("someuser")
			.evaluate((img) => img.getAttribute("src"));
		expect(src).not.toMatch(/^data:text\/html/);
		expect(page.errors).toEqual([]);
	});

	const failures = {
		"fails to connect": ["error", "network error"],
		"answers 404": [{ status: 404 }, "HTTP 404"],
		"does not answer": ["hang", "timeout"],
	};
	for (const [name, [answer, reason]] of Object.entries(failures)) {
		test(`shows the comments with the popover's own look when Hatena's stylesheet server ${name}`, async () => {
			const page = await openBlog({
				csp: STRICT_CSP,
				gm: Object.fromEntries(STYLESHEETS.map((url) => [url, answer])),
			});
			await page.keyboard.press("Control+q");
			await page.getByText(COMMENT).waitFor({ timeout: 5000 });

			await expectOwnLook(page);
			expect(
				await style(
					page.locator(POPULAR).locator(".entry-comment-username a"),
					"color",
				),
			).not.toBe("rgb(0, 154, 208)");
			expect(page.errors).toEqual([]);
		});

		test(`tells why in the console when Hatena's stylesheet server ${name}`, async () => {
			const page = await openBlog({
				csp: STRICT_CSP,
				gm: { [STYLESHEETS[0]]: answer },
			});
			await page.keyboard.press("Control+q");
			await page.getByText(COMMENT).waitFor({ timeout: 5000 });

			const problems = page.warnings
				.filter((text) => text.startsWith("{"))
				.map((text) => JSON.parse(text));
			expect(problems).toHaveLength(1);
			expect(problems[0]).toMatchObject({
				type: "https://github.com/oooooooo/hatena-bookmark-comments.user.js#stylesheet-unavailable",
				title: "Hatena Bookmark's stylesheet could not be fetched",
				instance: STYLESHEETS[0],
			});
			expect(problems[0].detail).toMatch(
				new RegExp(`^hatena-bookmark-comments\\.user\\.js:\\d+ ${reason}`),
			);
		});
	}

	test("applies the stylesheet it got when only the other one fails", async () => {
		const page = await openBlog({
			csp: STRICT_CSP,
			gm: { [STYLESHEETS[1]]: { status: 503 } },
		});
		await showComments(page);

		expect(
			await style(
				page.locator(POPULAR).locator(".entry-comment-username a"),
				"color",
			),
		).toBe("rgb(0, 154, 208)");
		expect(
			await style(
				page.locator(POPULAR).locator(".list-star-container"),
				"display",
			),
		).toBe("inline");
	});

	test("tries a failed stylesheet again on the next Ctrl+Q", async () => {
		const page = await openBlog({
			csp: STRICT_CSP,
			gm: { [STYLESHEETS[1]]: "error" },
		});
		await showComments(page);
		await page.keyboard.press("Escape");
		await showComments(page);

		expect(page.gmCount(STYLESHEETS[1])).toBe(2);
		expect(page.gmCount(STYLESHEETS[0])).toBe(1);
	});

	test("Escape while the stylesheets are loading cancels the comments", async () => {
		const page = await openBlog({
			gm: Object.fromEntries(STYLESHEETS.map((url) => [url, { delay: 800 }])),
		});
		await page.keyboard.press("Control+q");
		await page.waitForTimeout(200);
		await page.keyboard.press("Escape");
		await page.waitForTimeout(1500);

		expect(await popoverCount(page)).toBe(0);
	});

	test("Ctrl+Q twice while the stylesheets are loading shows one popover", async () => {
		const page = await openBlog({
			gm: Object.fromEntries(STYLESHEETS.map((url) => [url, { delay: 800 }])),
		});
		await page.keyboard.press("Control+q");
		await page.waitForTimeout(200);
		await page.keyboard.press("Control+q");
		await page.getByText(COMMENT).waitFor();
		await page.waitForTimeout(1500);

		expect(await popoverCount(page)).toBe(1);
		expect(await page.getByText(COMMENT).count()).toBe(1);
	});
});
