import { describe, expect, test } from "vitest";
import {
	backgroundBehind,
	COMMENT,
	CSPS,
	DIV_CSS,
	expectHatenaStyles,
	expectOwnLook,
	ICON_URL,
	iconLoaded,
	manyComments,
	openBlog,
	POPULAR,
	STYLESHEETS,
	SVG,
	setupBrowser,
	showComments,
	style,
} from "./helpers.js";

setupBrowser();

describe("on a page whose CSP blocks Hatena's files", () => {
	for (const [name, csp] of Object.entries(CSPS)) {
		describe(`under ${name}`, () => {
			test("shows the comments already styled by Hatena Bookmark's stylesheets", async () => {
				const page = await openBlog({ csp });
				await page.keyboard.press("Control+q");
				await page.getByText(COMMENT).waitFor();

				// Checked at once: the comments must never show unstyled.
				await expectHatenaStyles(page);
				expect(
					page.cspViolations.filter(
						// The test page's own blog.css is blocked too.
						(v) =>
							v.startsWith("style-src") && !v.includes("blog.example.test"),
					),
				).toEqual([]);
			});

			test("keeps the popover's own look and place", async () => {
				const page = await openBlog({ csp });
				await showComments(page);

				await expectOwnLook(page);
			});

			test("shows the images in Hatena's stylesheet, fetched from Hatena once", async () => {
				const page = await openBlog({ csp });
				await showComments(page);

				// The fixture SVG, base64-encoded as a data: URL.
				const svg = `url("data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}")`;
				await expect
					.poll(() =>
						style(page.locator(".entry-comment-title"), "backgroundImage"),
					)
					.toBe(svg);
				await expect
					.poll(() =>
						style(page.locator(".entry-comments h3 span"), "backgroundImage"),
					)
					.toBe(svg);
				await page.keyboard.press("Escape");
				await showComments(page);
				expect(
					page.gmCount("https://b.st-hatena.com/test/images/comment.svg"),
				).toBe(1);
				expect(
					page.gmCount("https://b.st-hatena.com/test/css/images/count.svg"),
				).toBe(1);
			});

			test("shows the commenters' icons, fetching each once", async () => {
				const page = await openBlog({ csp, entryHtml: manyComments() });
				await showComments(page);

				await expect.poll(() => iconLoaded(page)).toBe(true);
				expect(page.gmCount(ICON_URL)).toBe(1);
			});

			test("keeps everything when Ctrl+Q is pressed again and after reopening", async () => {
				const page = await openBlog({ csp });
				await showComments(page);
				await showComments(page);
				await expectHatenaStyles(page);
				await page.keyboard.press("Escape");
				await showComments(page);

				await expectHatenaStyles(page);
				await expectOwnLook(page);
				await expect.poll(() => iconLoaded(page)).toBe(true);
				for (const url of STYLESHEETS) expect(page.gmCount(url)).toBe(1);
			});

			for (const theme of [
				{
					colorScheme: "dark",
					background: "rgb(28, 28, 28)",
					text: "rgb(232, 232, 232)",
				},
				{
					colorScheme: "light",
					hostCss: DIV_CSS,
					background: "rgb(255, 255, 255)",
					text: "rgb(51, 51, 51)",
				},
			]) {
				test(`keeps the colors on a ${theme.colorScheme} OS${theme.hostCss ? " with page CSS on every div" : ""}`, async () => {
					const page = await openBlog({ csp, ...theme });
					await showComments(page);

					const text = page.locator(POPULAR).locator(".entry-comment-text");
					expect(await backgroundBehind(text)).toBe(theme.background);
					expect(await style(text, "color")).toBe(theme.text);
					expect(await style(text, "fontSize")).toBe("16px");
				});
			}
		});
	}
});
