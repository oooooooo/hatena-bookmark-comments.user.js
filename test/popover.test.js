import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";

const fixture = (name) =>
	readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const userscript = readFileSync(
	new URL("../hatena-bookmark-comments.user.js", import.meta.url),
	"utf8",
);

const BLOG_URL = "https://blog.example.test/entry/2026/11/25/120114";
const ENTRY_URL = `https://b.hatena.ne.jp/entry/${BLOG_URL}`;
const COMMENT = "This is a test comment";

let browser;
let context;

beforeAll(async () => {
	browser = await chromium.launch();
});

afterAll(async () => {
	await browser.close();
});

afterEach(async () => {
	await context?.close();
});

// Opens the blog article with the userscript installed, the way a userscript
// manager would: GM_xmlhttpRequest is the manager's API, so it is the only
// thing replaced, and it answers with a saved Hatena Bookmark entry page.
const openBlog = async ({
	colorScheme = "light",
	width = 1400,
	height = 900,
	hostCss = "",
	entry = "entry.html",
	entryHtml = fixture(entry),
} = {}) => {
	context = await browser.newContext({
		viewport: { width, height },
		colorScheme,
	});
	const page = await context.newPage();
	page.errors = [];
	page.on("pageerror", (error) => page.errors.push(error.message));
	const routes = {
		[BLOG_URL]: ["text/html", fixture("blog.html")],
		"https://blog.example.test/blog.css": [
			"text/css",
			fixture("blog.css") + hostCss,
		],
		"https://b.st-hatena.com/test/css/v4/bookmark.css": [
			"text/css",
			fixture("bookmark.css"),
		],
		"https://b.st-hatena.com/test/css/v4/bookmark.star.css": [
			"text/css",
			fixture("bookmark.star.css"),
		],
	};
	await page.route("**/*", (route) => {
		const found = routes[route.request().url()];
		if (!found) return route.fulfill({ status: 404, body: "" });
		return route.fulfill({ contentType: found[0], body: found[1] });
	});
	await page.exposeFunction("__gmRequest", (url) => {
		if (url !== ENTRY_URL) throw new Error(`unexpected request: ${url}`);
		return entryHtml;
	});
	await page.addInitScript(() => {
		window.GM_xmlhttpRequest = ({ url, onload }) => {
			window.__gmRequest(url).then((text) => onload({ responseText: text }));
		};
	});
	await page.goto(BLOG_URL);
	await page.addScriptTag({ content: userscript });
	return page;
};

const showComments = async (page, text = COMMENT) => {
	await page.keyboard.press("Control+q");
	await page.getByText(text).first().waitFor();
	await page.waitForLoadState("networkidle");
};

const popoverCount = (page) =>
	page.evaluate(
		() => document.querySelectorAll("#hatena-comments-popover").length,
	);

// Everything about the article that Hatena Bookmark's global rules
// (body, html, #container, li/ul) could change if they reached the page.
const articleState = (page) =>
	page.evaluate(() => {
		const container = document.querySelector("#container");
		const rect = container.getBoundingClientRect();
		const body = getComputedStyle(document.body);
		return {
			container: { left: rect.left, top: rect.top, width: rect.width },
			body: {
				display: body.display,
				margin: body.margin,
				minWidth: body.minWidth,
				color: body.color,
				fontFamily: body.fontFamily,
				fontSize: body.fontSize,
				lineHeight: body.lineHeight,
			},
			htmlFontFamily: getComputedStyle(document.documentElement).fontFamily,
			listStyle: getComputedStyle(document.querySelector("#host-list li"))
				.listStyleType,
			scrollWidth: document.documentElement.scrollWidth,
			baseURI: document.baseURI,
			hostLink: document.querySelector("#host-link").href,
		};
	});

// The color actually painted behind the comment text, looking through the
// shadow root up to the popover itself.
const backgroundBehind = (locator) =>
	locator.evaluate((el) => {
		for (
			let node = el;
			node;
			node = node.parentElement ?? node.getRootNode().host
		) {
			const color = getComputedStyle(node).backgroundColor;
			if (color !== "rgba(0, 0, 0, 0)") return color;
			if (node.id === "hatena-comments-popover") break;
		}
		return "transparent";
	});

// Page CSS that reaches the popover's own <div> unless the popover guards
// against it.
const DIV_CSS =
	"div{color:#fff;background:#000;font-size:10px;line-height:3;font-family:serif;word-wrap:normal}";

const style = (locator, property) =>
	locator.evaluate((el, p) => getComputedStyle(el)[p], property);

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
			.poll(() => style(page.locator(".entry-comment-username a"), "color"))
			.toBe("rgb(0, 154, 208)");
		expect(await page.getByAltText("非公開").isVisible()).toBe(false);
		expect(await page.getByText("お気に入りに追加").isVisible()).toBe(false);
	});

	for (const [name, hostCss] of [
		["the article's body", ""],
		["every div of the article", DIV_CSS],
	]) {
		test(`shows the comments in Hatena Bookmark's font even when the page styles ${name}`, async () => {
			const page = await openBlog({ hostCss });
			await showComments(page);

			const text = page.locator(".entry-comment-text");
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
			.locator(".entry-comments a")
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
		const srcs = await page
			.locator(".entry-comments img")
			.evaluateAll((imgs) => imgs.map((img) => img.src));
		expect(srcs).toEqual([
			"https://cdn.profile-image.st-hatena.com/users/someuser/profile.png",
			"https://b.hatena.ne.jp/images/icon-private.svg",
		]);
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

			const text = page.locator(".entry-comment-text");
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

		await page.locator(".entry-comment-text").click();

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

const manyComments = () => {
	const html = fixture("entry.html");
	const start = html.indexOf('<div class="entry-comment-contents');
	const end = html.indexOf(
		"        </div>\n      </div>\n    </div>\n  </body>",
	);
	const comment = html.slice(start, end);
	return html.slice(0, start) + comment.repeat(30) + html.slice(end);
};

const popoverBox = (page) =>
	page.evaluate(() => {
		const r = document
			.querySelector("#hatena-comments-popover")
			.getBoundingClientRect();
		return {
			top: r.top,
			left: r.left,
			width: r.width,
			height: r.height,
			viewport: { width: innerWidth, height: innerHeight },
		};
	});

// Where the comments should appear: 10% from the top of the window,
// horizontally centered, 800px wide unless the window is too narrow.
const expectPlacedForEyes = (box) => {
	const width = Math.min(800, box.viewport.width - 32);
	expect(box.top).toBeCloseTo(box.viewport.height * 0.1, 0);
	expect(box.width).toBeCloseTo(width, 0);
	expect(box.left).toBeCloseTo((box.viewport.width - width) / 2, 0);
	expect(box.top + box.height).toBeLessThanOrEqual(box.viewport.height);
};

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
				await context.close();
			}
			context = undefined;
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
