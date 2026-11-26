// ==UserScript==
// @name         はてなブックマークのコメントを表示
// @namespace    https://github.com/oooooooo/hatena-bookmark-comments.user.js
// @version      1.2.5
// @description  Show styled Hatena comments on Ctrl+Q
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @connect      b.hatena.ne.jp
// @updateURL    https://github.com/oooooooo/hatena-bookmark-comments.user.js/raw/refs/heads/main/hatena-bookmark-comments.user.js
// @downloadURL  https://github.com/oooooooo/hatena-bookmark-comments.user.js/raw/refs/heads/main/hatena-bookmark-comments.user.js
// @author       oooooooo
// ==/UserScript==

(() => {
	const HATENA_BOOKMARK = "https://b.hatena.ne.jp/";

	document.addEventListener("keydown", (e) => {
		if (e.ctrlKey && e.key.toLowerCase() === "q") {
			e.preventDefault();

			const entryUrl = `https://b.hatena.ne.jp/entry/${location.href}`;

			GM_xmlhttpRequest({
				method: "GET",
				url: entryUrl,
				onload: (response) => {
					const parser = new DOMParser();
					const doc = parser.parseFromString(
						response.responseText,
						"text/html",
					);
					const comments = doc.querySelector(".entry-comments");

					if (!comments) {
						console.log("コメントが見つかりませんでした");
						return;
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

					const styles = [...doc.querySelectorAll('link[rel="stylesheet"]')];
					const styleLinks = styles.map((link) => link.outerHTML).join("\n");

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
					});
					popover.style.overflow = "auto";
					popover.style.boxShadow = "0 4px 8px rgba(0,0,0,0.2)";
					popover.style.zIndex = 9999;
					popover.style.borderRadius = "8px";

					// Hatena Bookmark's stylesheet has global rules for body and
					// #container, which Hatena Blog also uses; outside a shadow root
					// they move the article.
					const root = popover.attachShadow({ mode: "open" });
					root.innerHTML = `
            ${styleLinks}
            <style>
              :host {
                border: 1px solid #ccc;
              }
              /* Page CSS such as div { color: ... } beats :host, but cannot
                 reach this wrapper. Hatena's body rules cannot reach inside
                 the shadow root, so they are repeated here. */
              .hatena-comments {
                /* Keeps the last comment's margin inside the wrapper's
                   background. */
                display: flow-root;
                font-family: Helvetica, Arial, Roboto, "Hiragino Fixed",
                  "Hiragino Sans", sans-serif;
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
            </style>
            <div class="hatena-comments">
              <form method="dialog">
                <button type="button" id="close-hatena-popover">×</button>
              </form>
              ${comments.outerHTML}
            </div>
          `;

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
				},
			});
		}
	});
})();
