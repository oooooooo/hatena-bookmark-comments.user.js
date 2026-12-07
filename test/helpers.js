import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, afterEach, beforeAll, expect } from "vitest";

export const fixture = (name) =>
	readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
export const userscript = readFileSync(
	new URL("../hatena-bookmark-comments.user.js", import.meta.url),
	"utf8",
);

export const BLOG_URL = "https://blog.example.test/entry/2026/11/25/120114";
export const ENTRY_URL = `https://b.hatena.ne.jp/entry/${BLOG_URL}`;
export const COMMENT = "This is a test comment";
export const POPULAR = '.bookmarks-sort-panel[data-sort="popular"]';

let browser;
let context;

// Each test file runs in its own worker, with its own browser.
export const setupBrowser = () => {
	beforeAll(async () => {
		browser = await chromium.launch();
	});

	afterAll(async () => {
		await browser.close();
	});

	afterEach(async () => {
		await context?.close();
	});
};

export const closeContext = async () => {
	await context?.close();
	context = undefined;
};

// A 1x1 PNG standing in for a profile icon.
export const ICON_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
	"base64",
);
export const ICON_URL =
	"https://cdn.profile-image.st-hatena.com/users/someuser/profile.png";
export const SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';
export const RECENT_ICON_URL =
	"https://cdn.profile-image.st-hatena.com/users/recentuser/profile.png";

// Hosts the userscript may reach with GM_xmlhttpRequest. Tampermonkey
// refuses the others unless the user allows them, so the stub refuses them.
export const CONNECT = [...userscript.matchAll(/^\/\/ @connect\s+(\S+)/gm)].map(
	(m) => m[1],
);
export const connectable = (url) => {
	const host = new URL(url).hostname;
	return CONNECT.some((c) => host === c || host.endsWith(`.${c}`));
};

export const STYLESHEETS = [
	"https://b.st-hatena.com/test/css/v4/bookmark.css",
	"https://b.st-hatena.com/test/css/v4/bookmark.star.css",
];

// Hatena's markup has inline handlers such as <div onclick> and tabs such as
// <li role="button">; the fixtures leave them out only to pass biome's lint.
export const withInlineHandlers = (html) =>
	html
		.replaceAll(
			'class="ui-contextMenu entry-comment-menu-more"',
			'class="ui-contextMenu entry-comment-menu-more" onclick="window.__inlineRan = true"',
		)
		.replaceAll(
			'<li class="js-bookmarks-sort-tab',
			'<li role="button" class="js-bookmarks-sort-tab',
		);

// Opens the blog article with the userscript installed, the way a userscript
// manager would: the script runs regardless of the page's CSP, and
// GM_xmlhttpRequest, the manager's API, is the only thing replaced. Like the
// real API it ignores the page's CSP, reports HTTP errors through onload,
// and answers from the same saved Hatena files the browser gets.
//
// gm maps a URL to how GM_xmlhttpRequest answers it instead:
// { status }, "error", "hang", or { delay }.
export const openBlog = async ({
	colorScheme = "light",
	width = 1400,
	height = 900,
	hostCss = "",
	csp,
	entry = "entry.html",
	entryHtml = withInlineHandlers(fixture(entry)),
	gm = {},
	browserBlocked = [],
} = {}) => {
	context = await browser.newContext({
		viewport: { width, height },
		colorScheme,
	});
	const page = await context.newPage();
	page.errors = [];
	page.on("pageerror", (error) => page.errors.push(error.message));
	page.warnings = [];
	page.consoleErrors = [];
	page.on("console", (message) => {
		if (message.type() === "warning") page.warnings.push(message.text());
		if (message.type() === "error") page.consoleErrors.push(message.text());
	});
	page.gmRequests = [];
	page.gmCount = (url) => page.gmRequests.filter((u) => u === url).length;
	const routes = {
		[BLOG_URL]: ["text/html", fixture("blog.html")],
		"https://blog.example.test/blog.css": [
			"text/css",
			fixture("blog.css") + hostCss,
		],
		[STYLESHEETS[0]]: ["text/css", fixture("bookmark.css")],
		[STYLESHEETS[1]]: ["text/css", fixture("bookmark.star.css")],
		[ICON_URL]: ["image/png", ICON_PNG],
		[RECENT_ICON_URL]: ["image/png", ICON_PNG],
		// Images Hatena's markup and stylesheet refer to.
		"https://b.hatena.ne.jp/images/icon-private.svg": ["image/svg+xml", SVG],
		"https://b.st-hatena.com/test/images/comment.svg": ["image/svg+xml", SVG],
		"https://b.st-hatena.com/test/css/images/count.svg": ["image/svg+xml", SVG],
	};
	page.browserRequests = [];
	await context.route("**/*", (route) => {
		const url = route.request().url();
		page.browserRequests.push(url);
		const found = routes[url];
		if (!found || browserBlocked.includes(url)) {
			return route.fulfill({ status: 404, body: "" });
		}
		const headers =
			url === BLOG_URL && csp ? { "content-security-policy": csp } : {};
		return route.fulfill({ contentType: found[0], body: found[1], headers });
	});
	await page.exposeFunction("__gmRequest", async (url) => {
		page.gmRequests.push(url);
		if (!connectable(url)) return "error";
		const override = gm[url];
		if (override === "error" || override === "hang") return override;
		if (override?.delay) {
			await new Promise((resolve) => setTimeout(resolve, override.delay));
		}
		if (override?.status) {
			return {
				status: override.status,
				type: "text/html",
				text: "<h1>Error</h1>",
			};
		}
		if (override?.type) {
			return { status: 200, type: override.type, text: override.body };
		}
		const body =
			url === ENTRY_URL ? ["text/html", entryHtml] : (routes[url] ?? null);
		if (!body) {
			return { status: 404, type: "text/html", text: "<h1>Not Found</h1>" };
		}
		return {
			status: 200,
			type: body[0],
			text: Buffer.isBuffer(body[1]) ? "" : body[1],
			base64: Buffer.from(body[1]).toString("base64"),
		};
	});
	await page.addInitScript(() => {
		window.GM_xmlhttpRequest = (details) => {
			const { url, responseType, timeout } = details;
			let settled = false;
			if (timeout) {
				setTimeout(() => {
					if (settled) return;
					settled = true;
					details.ontimeout?.({ status: 0, finalUrl: url });
				}, timeout);
			}
			window.__gmRequest(url).then((found) => {
				if (settled || found === "hang") return;
				settled = true;
				if (found === "error") {
					return details.onerror?.({ status: 0, finalUrl: url });
				}
				const text = found.text ?? "";
				const bytes = found.base64
					? Uint8Array.from(atob(found.base64), (c) => c.charCodeAt(0))
					: new TextEncoder().encode(text);
				const blob = responseType === "blob";
				details.onload?.({
					status: found.status,
					finalUrl: url,
					responseText: blob ? undefined : text,
					response: blob ? new Blob([bytes], { type: found.type }) : text,
				});
			});
		};
	});
	page.cspViolations = [];
	await page.exposeFunction("__cspViolation", (v) =>
		page.cspViolations.push(v),
	);
	await page.addInitScript(() => {
		document.addEventListener("securitypolicyviolation", (e) =>
			window.__cspViolation(`${e.effectiveDirective} ${e.blockedURI}`),
		);
	});
	await page.goto(BLOG_URL);
	await page.evaluate(userscript);
	return page;
};

export const showComments = async (page, text = COMMENT) => {
	await page.keyboard.press("Control+q");
	await page.getByText(text).first().waitFor();
	await page.waitForLoadState("networkidle");
};

export const popoverCount = (page) =>
	page.evaluate(
		() => document.querySelectorAll("#hatena-comments-popover").length,
	);

// Everything about the article that Hatena Bookmark's global rules
// (body, html, #container, li/ul) could change if they reached the page.
export const articleState = (page) =>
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
export const backgroundBehind = (locator) =>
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
export const DIV_CSS =
	"div{color:#fff;background:#000;font-size:10px;line-height:3;font-family:serif;word-wrap:normal}";

export const style = (locator, property) =>
	locator.evaluate((el, p) => getComputedStyle(el)[p], property);

export const manyComments = () => {
	const html = withInlineHandlers(fixture("entry.html"));
	const start = html.indexOf("<!-- popular:start -->");
	const end = html.indexOf("<!-- popular:end -->");
	const comment = html.slice(start, end);
	return html.slice(0, start) + comment.repeat(30) + html.slice(end);
};

export const popoverBox = (page) =>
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
export const expectPlacedForEyes = (box) => {
	const width = Math.min(800, box.viewport.width - 32);
	expect(box.top).toBeCloseTo(box.viewport.height * 0.1, 0);
	expect(box.width).toBeCloseTo(width, 0);
	expect(box.left).toBeCloseTo((box.viewport.width - width) / 2, 0);
	expect(box.top + box.height).toBeLessThanOrEqual(box.viewport.height);
};

export const GITHUB_CSP = fixture("github-csp.txt").trim();
// GitHub's real policy allows inline <style>; the second one does not.
export const CSPS = {
	"GitHub's CSP": GITHUB_CSP,
	"a CSP without inline styles": "default-src 'none'; img-src 'self' data:",
};
export const STRICT_CSP = CSPS["a CSP without inline styles"];

export const expectHatenaStyles = async (page) => {
	expect(
		await style(
			page.locator(POPULAR).locator(".entry-comment-username a"),
			"color",
		),
	).toBe("rgb(0, 154, 208)");
	expect(await page.locator(POPULAR).getByAltText("非公開").isVisible()).toBe(
		false,
	);
	expect(
		await page.locator(POPULAR).getByText("お気に入りに追加").isVisible(),
	).toBe(false);
	expect(
		await style(
			page.locator(POPULAR).locator(".list-star-container"),
			"display",
		),
	).toBe("inline-block");
};

export const expectOwnLook = async (page) => {
	const text = page.locator(POPULAR).locator(".entry-comment-text");
	expect(await backgroundBehind(text)).toBe("rgb(255, 255, 255)");
	expect(await style(text, "color")).toBe("rgb(51, 51, 51)");
	expect(await style(text, "fontSize")).toBe("16px");
	expect(await style(page.locator(".entry-comments"), "marginLeft")).toBe(
		"0px",
	);
	expect(await style(text, "textAlign")).toBe("left");
	expectPlacedForEyes(await popoverBox(page));
	const bar = page.locator("#close-hatena-popover").locator("..");
	expect(await style(bar, "position")).toBe("sticky");
};

// Every someuser icon, not just the first, shows the fetched PNG.
export const iconLoaded = (page, alt = "someuser") =>
	page
		.getByAltText(alt)
		.evaluateAll(
			(imgs) =>
				imgs.length > 0 &&
				imgs.every(
					(img) =>
						img.src.startsWith("data:image/png") &&
						img.complete &&
						img.naturalWidth === 1,
				),
		);

// What the user must never see in the console, and the browser must never
// ask Hatena for directly: the userscript manager fetches Hatena's files.
export const expectNoNoise = (page) => {
	const ours = (list) =>
		list.filter((text) => !text.includes("blog.example.test"));
	expect(ours(page.consoleErrors)).toEqual([]);
	expect(ours(page.cspViolations)).toEqual([]);
	expect(
		page.browserRequests.filter((url) =>
			/st-hatena\.com|hatena\.ne\.jp/.test(url),
		),
	).toEqual([]);
	expect(page.errors).toEqual([]);
};

// Every url() left in the popover's stylesheets is a data: URL, so the
// browser has nothing to fetch.
export const remoteUrlsInSheets = (page) =>
	page.evaluate(() =>
		document
			.querySelector("#hatena-comments-popover")
			.shadowRoot.adoptedStyleSheets.flatMap((sheet) =>
				[...sheet.cssRules].flatMap((rule) =>
					[...rule.cssText.matchAll(/url\("?([^")]+)/g)].map((m) => m[1]),
				),
			)
			.filter((url) => !url.startsWith("data:")),
	);

export const RECENT = "This is a recent comment";
export const TAB_ACTIVE = "rgb(0, 154, 208)";

// The entry page with 30 recent comments, as Hatena renders them.
export const manyRecent = () => {
	const html = withInlineHandlers(fixture("entry.html"));
	const start = html.indexOf("<!-- recent:start -->");
	const end = html.indexOf("<!-- recent:end -->");
	return (
		html.slice(0, start) + html.slice(start, end).repeat(30) + html.slice(end)
	);
};

// No popular comments yet, but recent ones: Hatena disables 注目コメント.
export const onlyRecent = () =>
	withInlineHandlers(fixture("entry.html"))
		.replace(
			'class="js-bookmarks-sort-tab is-active" data-sort="popular"',
			'class="js-bookmarks-sort-tab is-disabled" data-sort="popular"',
		)
		.replace(
			'class="js-bookmarks-sort-tab" data-sort="recent"',
			'class="js-bookmarks-sort-tab is-active" data-sort="recent"',
		)
		.replace(
			'class="is-active bookmarks-sort-panel js-bookmarks-sort-panel" data-sort="popular"',
			'class="bookmarks-sort-panel js-bookmarks-sort-panel" data-sort="popular"',
		)
		.replace(
			'class=" bookmarks-sort-panel js-bookmarks-sort-panel',
			'class="is-active bookmarks-sort-panel js-bookmarks-sort-panel',
		);

export const RECENT_PANEL = '.bookmarks-sort-panel[data-sort="recent"]';

export const expectShowing = async (page, sort) => {
	const [shown, hidden] =
		sort === "recent" ? [RECENT, COMMENT] : [COMMENT, RECENT];
	expect(await page.getByText(shown).first().isVisible()).toBe(true);
	expect(await page.getByText(hidden).first().isVisible()).toBe(false);
	const [active, inactive] =
		sort === "recent"
			? ["新着コメント", "注目コメント"]
			: ["注目コメント", "新着コメント"];
	expect(await style(page.getByText(active), "color")).toBe(TAB_ACTIVE);
	expect(await style(page.getByText(inactive), "color")).not.toBe(TAB_ACTIVE);
	expect(
		await page.locator("#hatena-comments-popover:popover-open").count(),
	).toBe(1);
};
