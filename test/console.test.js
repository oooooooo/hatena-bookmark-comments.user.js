import { describe, expect, test } from "vitest";
import {
	GITHUB_CSP,
	openBlog,
	RECENT_PANEL,
	setupBrowser,
	showComments,
} from "./helpers.js";

setupBrowser();

describe("the console", () => {
	for (const [name, csp] of [
		["a page without CSP", undefined],
		["GitHub", GITHUB_CSP],
	]) {
		test(`stays free of errors while the comments are used on ${name}`, async () => {
			const page = await openBlog({ csp });
			await showComments(page);
			await page.getByText("新着コメント").click();
			await page.locator(RECENT_PANEL).locator(".ui-contextMenu-btn").click();
			await page.getByText("注目コメント").click();
			await page.keyboard.press("Escape");
			await page.waitForTimeout(300);

			expect(
				// The test page's own blog.css is blocked by GitHub's CSP too.
				page.consoleErrors.filter(
					(text) => !text.includes("blog.example.test"),
				),
			).toEqual([]);
			expect(
				page.cspViolations.filter((v) => !v.includes("blog.example.test")),
			).toEqual([]);
			expect(
				page.browserRequests.filter((url) =>
					/st-hatena\.com|hatena\.ne\.jp/.test(url),
				),
			).toEqual([]);
			expect(
				page.cspViolations.filter((v) => v.startsWith("script-src")),
			).toEqual([]);
			expect(page.errors).toEqual([]);
			expect(await page.evaluate(() => window.__inlineRan)).toBeUndefined();
		});
	}
});
