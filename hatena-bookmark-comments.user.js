// ==UserScript==
// @name         はてなブックマークのコメントを表示
// @namespace    https://github.com/oooooooo/hatena-bookmark-comments.user.js
// @version      1.2.10
// @description  Show styled Hatena comments on Ctrl+Q
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @connect      b.hatena.ne.jp
// @connect      st-hatena.com
// @updateURL    https://github.com/oooooooo/hatena-bookmark-comments.user.js/raw/refs/heads/main/hatena-bookmark-comments.user.js
// @downloadURL  https://github.com/oooooooo/hatena-bookmark-comments.user.js/raw/refs/heads/main/hatena-bookmark-comments.user.js
// @author       oooooooo
// ==/UserScript==

(() => {
	const HATENA_BOOKMARK = "https://b.hatena.ne.jp/";
	const STYLESHEET_TIMEOUT_MS = 3000;

	// Resolves to { response } on a 2xx status, or to { failure } naming why
	// not. GM_xmlhttpRequest is not bound by the page's CSP.
	const request = (url, options = {}) =>
		new Promise((resolve) => {
			GM_xmlhttpRequest({
				method: "GET",
				url,
				...options,
				onload: (response) =>
					resolve(
						response.status >= 200 && response.status < 300
							? { response }
							: { failure: `HTTP ${response.status}` },
					),
				onerror: (response) =>
					resolve({
						failure: `network error ${response?.error ?? ""}`.trim(),
					}),
				ontimeout: () => resolve({ failure: "timeout" }),
			});
		});

	// RFC 9457 problem details, logged so a user can tell why the comments
	// look unstyled.
	const SCRIPT = "hatena-bookmark-comments.user.js";
	const warnProblem = ({ slug, title, instance, failure }) => {
		const line = new Error().stack
			?.split("\n")[2]
			?.match(/:(\d+):\d+\)?$/)?.[1];
		console.warn(
			JSON.stringify({
				type: `https://github.com/oooooooo/hatena-bookmark-comments.user.js#${slug}`,
				title,
				instance,
				detail: `${SCRIPT}:${line ?? "?"} ${failure}`,
			}),
		);
	};

	// Constructed stylesheets are not subject to the page's CSP, unlike
	// <style> and <link>, which sites such as GitHub block.
	const ownSheet = new CSSStyleSheet();
	ownSheet.replaceSync(`
		:host {
			border: 1px solid #ccc;
		}
		/* Page CSS such as div { color: ... } beats :host, but cannot reach
		   this wrapper. Hatena's body rules cannot reach inside the shadow
		   root, so they are repeated here. */
		.hatena-comments {
			/* Keeps the last comment's margin inside the wrapper's background. */
			display: flow-root;
			font-family: Helvetica, Arial, Roboto, "Hiragino Fixed", "Hiragino Sans",
				sans-serif;
			font-size: 16px;
			line-height: 1.5;
			text-align: left;
			word-wrap: break-word;
			background: #fff;
			color: #333;
		}
		form {
			position: sticky;
			top: 0;
			background: inherit;
			padding: 5px;
			text-align: right;
			z-index: 10;
		}
		@media (prefers-color-scheme: dark) {
			:host {
				border-color: #444;
			}
			.hatena-comments {
				background: #1c1c1c;
				color: #e8e8e8;
			}
		}
		.entry-comments {
			text-align: left !important;
			margin-left: 0 !important;
			margin-right: auto !important;
		}
	`);

	// Hatena's images are always fetched through GM_xmlhttpRequest and shown
	// as data: URLs: on pages whose CSP blocks Hatena's hosts, such as GitHub,
	// the browser would log an error for each one it tried to load.
	const PLACEHOLDER =
		"data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
	const images = new Map();
	const loadImage = (url) => {
		if (!images.has(url)) {
			images.set(
				url,
				request(url, { responseType: "blob" }).then(({ response }) =>
					response?.response?.type?.startsWith("image/")
						? new Promise((resolve) => {
								const reader = new FileReader();
								reader.onload = () => resolve(reader.result);
								reader.onerror = () => resolve(null);
								reader.readAsDataURL(response.response);
							})
						: null,
				),
			);
		}
		return images.get(url);
	};

	// Rewrites every url(...) in Hatena's stylesheet: data: URLs stay, images
	// already fetched become data: URLs, and the rest become none until they
	// arrive. The stylesheet's own relative URLs are resolved against it,
	// since a constructed stylesheet resolves them against the page.
	const URL_IN_CSS = /url\(\s*(["']?)([^"')]+)\1\s*\)/g;
	const remoteUrlsIn = (css, base) =>
		[...css.matchAll(URL_IN_CSS)]
			.map((m) => m[2])
			.filter((url) => !url.startsWith("data:") && URL.canParse(url, base))
			.map((url) => new URL(url, base).href);
	const inlineUrls = (css, base, fetched) =>
		css.replace(URL_IN_CSS, (match, _quote, url) => {
			if (url.startsWith("data:")) return match;
			if (!URL.canParse(url, base)) return "none";
			const dataUrl = fetched.get(new URL(url, base).href);
			return dataUrl ? `url("${dataUrl}")` : "none";
		});

	// Failures are not kept, so the next Ctrl+Q tries again.
	const stylesheets = new Map();
	const loadStylesheet = (href) => {
		if (!stylesheets.has(href)) {
			const sheet = request(href, { timeout: STYLESHEET_TIMEOUT_MS }).then(
				({ response, failure }) => {
					if (failure) {
						warnProblem({
							slug: "stylesheet-unavailable",
							title: "Hatena Bookmark's stylesheet could not be fetched",
							instance: href,
							failure,
						});
						stylesheets.delete(href);
						return null;
					}
					const css = response.responseText;
					const fetched = new Map();
					const sheet = new CSSStyleSheet();
					sheet.replaceSync(inlineUrls(css, href, fetched));
					// Each image updates the stylesheet as it arrives; images that
					// arrive together share one update.
					let pending = false;
					for (const url of new Set(remoteUrlsIn(css, href))) {
						loadImage(url).then((dataUrl) => {
							if (!dataUrl) return;
							fetched.set(url, dataUrl);
							if (pending) return;
							pending = true;
							setTimeout(() => {
								pending = false;
								sheet.replaceSync(inlineUrls(css, href, fetched));
							});
						});
					}
					return sheet;
				},
			);
			stylesheets.set(href, sheet);
		}
		return stylesheets.get(href);
	};

	const showImages = (root) => {
		for (const img of root.querySelectorAll("img[data-hatena-src]")) {
			loadImage(img.dataset.hatenaSrc).then((dataUrl) => {
				if (dataUrl) img.src = dataUrl;
			});
		}
	};

	const showPopover = (comments, sheets, entryUrl) => {
		// 既存の popover 削除
		const existing = document.querySelector("#hatena-comments-popover");
		if (existing) existing.remove();

		const popover = document.createElement("div");
		popover.id = "hatena-comments-popover";
		popover.setAttribute("popover", "manual");
		// Inline styles beat both the UA's [popover] { inset: 0; margin: auto },
		// which centers the box vertically so it moves with the number of
		// comments, and page CSS such as div { margin: ... }.
		Object.assign(popover.style, {
			position: "fixed",
			inset: "10% 0 auto",
			margin: "0 auto",
			transform: "none",
			translate: "none",
			scale: "none",
			rotate: "none",
			boxSizing: "border-box",
			width: "800px",
			maxWidth: "calc(100vw - 32px)",
			height: "fit-content",
			maxHeight: "80vh",
			padding: "0",
			overflow: "auto",
			boxShadow: "0 4px 8px rgba(0,0,0,0.2)",
			zIndex: 9999,
			borderRadius: "8px",
		});

		// Hatena Bookmark's stylesheet has global rules for body and
		// #container, which Hatena Blog also uses; outside a shadow root
		// they move the article.
		const root = popover.attachShadow({ mode: "open" });
		root.adoptedStyleSheets = [...sheets, ownSheet];
		root.innerHTML = `
			<div class="hatena-comments">
				<form method="dialog">
					<button type="button" id="close-hatena-popover">×</button>
				</form>
				${comments.outerHTML}
			</div>
		`;
		showImages(root);

		// Hatena switches 注目コメント and 新着コメント with its own script,
		// which does not come along with the comments.
		root.addEventListener("click", (event) => {
			// Hatena's Readmore loads more comments with its script too, so the
			// entry page, which has them all, opens instead.
			if (event.target.closest(".js-read-more-button")) {
				window.open(entryUrl, "_blank", "noopener");
				return;
			}
			const tab = event.target.closest(".js-bookmarks-sort-tab");
			if (!tab || tab.classList.contains("is-disabled")) return;
			const group = tab.closest(".js-bookmarks-sort-tabs-group") ?? root;
			for (const el of group.querySelectorAll(
				".js-bookmarks-sort-tab, .js-bookmarks-sort-panel",
			)) {
				el.classList.toggle("is-active", el.dataset.sort === tab.dataset.sort);
			}
		});

		document.body.appendChild(popover);
		popover.showPopover();

		// 閉じる処理
		root
			.querySelector("#close-hatena-popover")
			.addEventListener("click", () => {
				popover.hidePopover();
				popover.remove();
			});

		// 背景クリックで閉じたい場合（任意）
		const onClickOutside = (event) => {
			if (!popover.contains(event.target)) {
				popover.hidePopover();
				popover.remove();
				document.removeEventListener("mousedown", onClickOutside);
			}
		};
		document.addEventListener("mousedown", onClickOutside);

		// Escキーで閉じる
		const onKeyDown = (event) => {
			if (event.key === "Escape") {
				popover.hidePopover();
				popover.remove();
				document.removeEventListener("keydown", onKeyDown);
				document.removeEventListener("mousedown", onClickOutside);
			}
		};
		document.addEventListener("keydown", onKeyDown);
	};

	// Bumped by every Ctrl+Q and Escape, so comments still loading are dropped
	// once the user asked for newer ones or closed them.
	let latest = 0;

	document.addEventListener("keydown", async (e) => {
		if (e.key === "Escape") {
			latest++;
			return;
		}
		if (!(e.ctrlKey && e.key.toLowerCase() === "q")) return;
		e.preventDefault();
		const token = ++latest;

		const entryUrl = `https://b.hatena.ne.jp/entry/${location.href}`;
		const { response } = await request(entryUrl);
		if (!response) return;
		const doc = new DOMParser().parseFromString(
			response.responseText,
			"text/html",
		);
		const comments = doc.querySelector(".entry-comments");
		if (!comments) {
			console.log("コメントが見つかりませんでした");
			return;
		}

		// Inline handlers such as onclick need Hatena's script, and pages with a
		// CSP, like GitHub, log an error for each one.
		for (const el of comments.querySelectorAll("*")) {
			for (const { name } of [...el.attributes]) {
				if (name.startsWith("on")) el.removeAttribute(name);
			}
		}

		// Shadow DOM ignores <base>, so the links are resolved here.
		for (const el of comments.querySelectorAll("[href], [src]")) {
			for (const attr of ["href", "src"]) {
				const value = el.getAttribute(attr);
				if (value !== null && URL.canParse(value, HATENA_BOOKMARK)) {
					el.setAttribute(attr, new URL(value, HATENA_BOOKMARK).href);
				}
			}
		}

		// The browser gets no Hatena URL to load; showImages fills them in.
		for (const img of comments.querySelectorAll("img[src]")) {
			if (img.src.startsWith("data:")) continue;
			img.dataset.hatenaSrc = img.getAttribute("src");
			img.src = PLACEHOLDER;
		}

		const hrefs = [...doc.querySelectorAll('link[rel="stylesheet"]')]
			.map((link) => link.getAttribute("href"))
			.filter((href) => href && URL.canParse(href, HATENA_BOOKMARK))
			.map((href) => new URL(href, HATENA_BOOKMARK).href);
		const sheets = (await Promise.all(hrefs.map(loadStylesheet))).filter(
			Boolean,
		);
		if (token !== latest) return;

		showPopover(comments, sheets, entryUrl);
	});
})();
