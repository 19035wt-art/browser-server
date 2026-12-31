
const express = require("express");
const dns = require("node:dns").promises;
const ipaddr = require("ipaddr.js");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const cheerio = require("cheerio");
const { dynamicImageProxyScript } = require("./dynamic-image-proxy");
const { imageMimeType } = require("./image-types");
const { IMAGE_VIEWER_CSP, imageViewerHtml } = require("./image-viewer");
const { readStreamPrefix } = require("./read-stream-prefix");

const app = express();
const PORT = process.env.PORT || 3000;

// ビューアー画面（旧 chromebook.html）
const VIEWER_HTML = String.raw`<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Webビューア</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: #202124;
      background: #f1f3f4;
      font: 16px Arial, sans-serif;
    }
    header {
      display: grid;
      gap: 10px;
      padding: 16px;
      background: #fff;
      border-bottom: 1px solid #dadce0;
    }
    .row {
      display: flex;
      gap: 8px;
      width: min(100%, 1100px);
      margin: 0 auto;
    }
    input {
      min-width: 0;
      flex: 1;
      padding: 12px;
      border: 1px solid #c4c7c5;
      border-radius: 6px;
      font-size: 16px;
    }
    #address { flex: 3; }
    button {
      padding: 10px 16px;
      border: 0;
      border-radius: 6px;
      color: white;
      background: #1a73e8;
      font-size: 15px;
    }
    button:disabled { opacity: .5; }
    #status {
      width: min(100%, 1100px);
      margin: 0 auto;
      color: #5f6368;
      font-size: 13px;
    }
    main { padding: 12px; }
    iframe {
      display: block;
      width: min(100%, 1200px);
      height: calc(100vh - 150px);
      min-height: 360px;
      margin: 0 auto;
      border: 1px solid #dadce0;
      border-radius: 8px;
      background: white;
    }
    @media (max-width: 640px) {
      .row { flex-wrap: wrap; }
      #address { flex-basis: 100%; }
      iframe { height: calc(100vh - 205px); }
    }
  </style>
</head>
<body>
  <header>
    <form class="row" id="browseForm">
      <input id="address" type="text" aria-label="URLまたは検索語"
        placeholder="URL または検索語" required>
      <select id="searchEngine" aria-label="検索サービス">
        <option value="firecrawl">Firecrawl</option>
        <option value="freeserp">FreeSerp</option>
      </select>
      <button type="submit">開く</button>
      <button id="back" type="button" disabled>戻る</button>
      <button id="forward" type="button" disabled>進む</button>
      <button id="openDirect" type="button">直接開く</button>
    </form>
    <p id="status" role="status">URLまたは検索語を入力してください。</p>
  </header>
  <main>
    <iframe id="viewer" title="Webページ"
      sandbox="allow-scripts allow-forms allow-same-origin"></iframe>
  </main>
  <script>
    const addressInput = document.getElementById("address");
        const searchEngine = document.getElementById("searchEngine");
    const form = document.getElementById("browseForm");
    const viewer = document.getElementById("viewer");
    const status = document.getElementById("status");
    const back = document.getElementById("back");
    const forward = document.getElementById("forward");
    const openDirect = document.getElementById("openDirect");

    let history = [];
    let historyIndex = -1;

    function updateHistoryButtons() {
      back.disabled = historyIndex <= 0;
      forward.disabled = historyIndex >= history.length - 1;
    }

    function navigate(item, save = true) {
      if (save) {
        history = history.slice(0, historyIndex + 1);
        history.push(item);
        historyIndex = history.length - 1;
      }

      updateHistoryButtons();

            if (item.startsWith("search:")) {
        const markerEnd = item.indexOf(":", 7);
        const provider = markerEnd >= 0
          ? item.slice(7, markerEnd)
          : "firecrawl";
        const query = markerEnd >= 0
          ? item.slice(markerEnd + 1)
          : item.slice(7);

        addressInput.value = query;

        searchEngine.value = ["firecrawl", "freeserp"].includes(provider)
          ? provider
          : "firecrawl";

        viewer.src = "/search?provider=" +
          encodeURIComponent(searchEngine.value) +
          "&q=" + encodeURIComponent(query);

        status.textContent =
          searchEngine.options[searchEngine.selectedIndex].text +
          "で検索中…";
      } else {
        addressInput.value = item;
        viewer.src = "/view?url=" + encodeURIComponent(item);
        status.textContent = "ページを読み込み中…";
      }
    }

    form.addEventListener("submit", event => {
      event.preventDefault();

      const value = addressInput.value.trim();
      if (!value) return;

      const looksLikeUrl =
        /^https?:\/\//i.test(value) ||
        /^(?:localhost|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?(?:[/?#]|$)/i.test(value) ||
        /^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(value);

      // node.js などのファイル名風の語は検索する
      const looksLikeFile = /^[\w.-]+\.(?:js|json|html|css)$/i.test(value);

      if (!looksLikeUrl || looksLikeFile) {
           navigate("search:" + searchEngine.value + ":" + value);
        return;
      }

      try {
        const url = new URL(
          /^https?:\/\//i.test(value) ? value : "https://" + value
        );

        if (!["http:", "https:"].includes(url.protocol)) throw new Error();

        navigate(url.href);
      } catch {
        status.textContent = "URLを確認してください。";
      }
    });

    viewer.addEventListener("load", () => {
      if (viewer.src && viewer.src !== "about:blank") {
        status.textContent = "表示しました。";
      }
    });

    back.addEventListener("click", () => {
      if (historyIndex > 0) {
        navigate(history[--historyIndex], false);
      }
    });

    forward.addEventListener("click", () => {
      if (historyIndex < history.length - 1) {
        navigate(history[++historyIndex], false);
      }
    });

    openDirect.addEventListener("click", () => {
      const value = addressInput.value.trim();

      try {
        const url = new URL(
          /^https?:\/\//i.test(value) ? value : "https://" + value
        );

        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password
        ) {
          throw new Error();
        }

        window.open(url.href, "_blank", "noopener,noreferrer");

        status.textContent =
          "Chromebookから直接開きました。ポップアップがブロックされた場合は許可してください。";
      } catch {
        status.textContent =
          "直接開くには、認証情報を含まない有効なWebサイトURLを入力してください。";
      }
    });

    updateHistoryButtons();
  </script>
</body>
</html>
`;

app.get(["/", "/chromebook.html"], (req, res) => {
  res.type("html").send(VIEWER_HTML);
});

app.use(express.static(path.join(__dirname, "public")));

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 20;
const MEDIA_EXTENSIONS = /\.(mp4|m4v|webm|ogg|ogv|mov|avi|mkv|mp3|m4a|aac|wav|flac|opus|jpg|jpeg|jpe|jfif|png|apng|gif|webp|avif|bmp|svg|heic|heif|ico|tif|tiff|jxl)$/i;
const AUDIO_EXTENSIONS = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;

function mediaUrl(value, baseUrl) {
  try {
    const target = new URL(value, baseUrl);
    if (!["http:", "https:"].includes(target.protocol)) return "";
    return "/media?url=" + encodeURIComponent(target.href);
  } catch {
    return "";
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

// 公開IPアドレスか確認する
function isPublicIp(address) {
  try {
    return ipaddr.parse(address).range() === "unicast";
  } catch {
    return false;
  }
}

// ホスト名を検査し、接続に使うIPを取得する
async function resolvePublicHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");

  if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("この接続先にはアクセスできません");
  }

  let records;

  if (ipaddr.isValid(host)) {
    records = [{ address: host }];
  } else {
    records = await dns.lookup(host, {
      all: true,
      verbatim: true
    });
  }

  if (
    !records.length ||
    records.some(record => !isPublicIp(record.address))
  ) {
    throw new Error("公開インターネット上の接続先ではありません");
  }

  return records.map(record => record.address);
}

// URLの形式と接続先を検査する
async function validateUrl(value) {
  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error("URLが正しくありません");
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("HTTPとHTTPSのみ対応しています");
  }

  if (url.username || url.password) {
    throw new Error("認証情報付きURLには対応していません");
  }

  if (url.port && !["80", "443"].includes(url.port)) {
    throw new Error("このポート番号には対応していません");
  }

  const addresses = await resolvePublicHost(url.hostname);

  return { url, addresses, address: addresses[0] };
}

// 確認済みIPアドレスへ接続する
function requestOnce(url, address, requestHeaders = {}, maxBytes = MAX_BYTES) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const family = ipaddr.parse(address).kind() === "ipv4" ? 4 : 6;

    const options = {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
        "Accept-Encoding": "identity",
        ...requestHeaders
      },
      lookup: (hostname, lookupOptions, callback) => {
        if (lookupOptions && lookupOptions.all) {
          callback(null, [{ address, family }]);
        } else {
          callback(null, address, family);
        }
      },
      timeout: TIMEOUT_MS
    };

    const request = transport.request(url, options, response => {
      const chunks = [];
      let total = 0;

      response.on("data", chunk => {
        total += chunk.length;

        if (total > maxBytes) {
          request.destroy(new Error("ファイルが大きすぎます"));
          return;
        }

        chunks.push(chunk);
      });

      response.on("end", () => {
        resolve({
          status: response.statusCode,
          headers: response.headers,
          data: Buffer.concat(chunks)
        });
      });

      response.on("error", reject);
    });

    request.on("timeout", () => {
      request.destroy(new Error("接続がタイムアウトしました"));
    });

    request.on("error", reject);
    request.end();
  });
}

// リダイレクト先も毎回検査する
async function fetchPublic(value, requestHeaders = {}, maxBytes = MAX_BYTES) {
  let current = new URL(value);
  const visited = new Set();

  for (let count = 0; count <= MAX_REDIRECTS; count++) {
    const redirectKey = new URL(current.href);
    redirectKey.hash = "";

    if (visited.has(redirectKey.href)) {
      throw new Error("リダイレクト先が循環しています");
    }

    visited.add(redirectKey.href);

    const { url, addresses } = await validateUrl(current.href);
    let response;
    let lastError;

    for (const address of addresses) {
      try {
        response = await requestOnce(url, address, requestHeaders, maxBytes);
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!response) {
      throw lastError || new Error("接続先から応答がありません");
    }

    if (
      [301, 302, 303, 307, 308].includes(response.status) &&
      response.headers.location
    ) {
      current = new URL(response.headers.location, url);

      if (count === MAX_REDIRECTS) {
        throw new Error("リダイレクト先を確認できませんでした");
      }

      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`サイトから正常な応答がありません（HTTP ${response.status}）`);
    }

    return {
      data: response.data,
      type: response.headers["content-type"] || "",
      status: response.status,
      headers: response.headers,
      url
    };
  }

  throw new Error("ページを取得できませんでした");
}

// 外部URLをプロキシ用URLに変換
function resourceUrl(value, baseUrl) {
  if (!value) return "";

  const text = value.trim();

  if (
    !text ||
    text.startsWith("#") ||
    /^(data:|blob:|javascript:|mailto:|tel:)/i.test(text)
  ) {
    return value;
  }

  try {
    const target = new URL(text, baseUrl);

    if (!["http:", "https:"].includes(target.protocol)) {
      return "";
    }

    return "/resource?url=" + encodeURIComponent(target.href);
  } catch {
    return "";
  }
}

// ページ移動用URL
function pageUrl(value, baseUrl) {
  try {
    const target = new URL(value, baseUrl);

    if (!["http:", "https:"].includes(target.protocol)) {
      return "#";
    }

    return "/view?url=" + encodeURIComponent(target.href);
  } catch {
    return "#";
  }
}

// CSSのURLを書き換える
function rewriteCss(css, baseUrl) {
  const imports = [];

  css = css.replace(
    /@import\s+(?:url\(\s*)?(['"]?)([^'")\s;]+)\1\s*\)?/gi,
    (whole, quote, value) => {
      const rewritten = resourceUrl(value, baseUrl);
      if (!rewritten) return "";

      const marker = `___CSS_IMPORT_${imports.length}___`;
      imports.push(`@import url("${rewritten}");`);
      return marker;
    }
  );

  css = css.replace(
    /url\(\s*(['"]?)(.*?)\1\s*\)/gi,
    (whole, quote, value) => {
      const rewritten = resourceUrl(value, baseUrl);
      return rewritten ? `url("${rewritten}")` : "url()";
    }
  );

  imports.forEach((value, index) => {
    css = css.replace(`___CSS_IMPORT_${index}___`, value);
  });

  return css;
}

// srcset内のURLも変換
function rewriteSrcset(value, baseUrl) {
  return value
    .split(",")
    .map(part => {
      const pieces = part.trim().split(/\s+/);
      const rewritten = resourceUrl(pieces[0], baseUrl);

      if (!rewritten) return "";

      return [rewritten, ...pieces.slice(1)].join(" ");
    })
    .filter(Boolean)
    .join(", ");
}

// HTML内のURLを書き換える
function rewriteHtml(html, baseUrl, viewerAddress) {
  const $ = cheerio.load(html);

  if (viewerAddress) {
    $("head").prepend(
      `<meta name="viewer-address" content="${viewerAddress.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}">`
    );
  }

  $("head").prepend(
    `<script>${dynamicImageProxyScript(baseUrl)}</script>`
  );

  $("iframe, frame, object, embed, base").remove();
  $('meta[http-equiv="refresh" i]').remove();
  $("[formaction]").removeAttr("formaction");
  $("[formmethod]").removeAttr("formmethod");

  $("form").each((_, element) => {
    const form = $(element);
    const action = form.attr("action") || baseUrl;
    const destination = new URL(action, baseUrl).href;

    form.attr("action", "/form/" + Buffer.from(destination).toString("base64url"));
    form.attr("method", "get");
    form.removeAttr("target");
    form.removeAttr("enctype");
  });

  $("*").each((_, element) => {
    const el = $(element);

    if (el.attr("src")) {
      const source = el.attr("src");

      if (el.is("img, video, audio, source") || MEDIA_EXTENSIONS.test(source)) {
        el.attr("src", mediaUrl(source, baseUrl));
      } else {
        el.attr("src", resourceUrl(source, baseUrl));
      }
    }

    if (el.is("script") && el.attr("src") === "") {
      el.removeAttr("src");
    }

    if (el.attr("poster")) {
      el.attr("poster", resourceUrl(el.attr("poster"), baseUrl));
    }

    if (el.attr("srcset")) {
      el.attr("srcset", rewriteSrcset(el.attr("srcset"), baseUrl));
    }

    if (el.attr("style")) {
      el.attr("style", rewriteCss(el.attr("style"), baseUrl));
    }

    if (el.attr("href")) {
      const href = el.attr("href");
      const rel = (el.attr("rel") || "").toLowerCase();

      if (href.startsWith("#")) return;

      if (
        el.is("link") &&
        (rel.includes("stylesheet") ||
         rel.includes("icon") ||
         rel.includes("preload"))
      ) {
        el.attr("href", resourceUrl(href, baseUrl));
      } else if (el.is("a")) {
        el.attr("href", pageUrl(href, baseUrl));
        el.removeAttr("target");
      } else {
        el.removeAttr("href");
      }
    }

    el.removeAttr("target");
  });

  $("style").each((_, element) => {
    $(element).text(rewriteCss($(element).text(), baseUrl));
  });

  return $.html();
}
// FreeSerp APIを使った検索
// Firecrawl / FreeSerp を使った検索
app.get("/search", async (req, res) => {
  try {
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const provider = typeof req.query.provider === "string"
      ? req.query.provider
      : "firecrawl";

    if (!query) throw new Error("検索語を入力してください");
    if (query.length > 200) throw new Error("検索語が長すぎます");
    if (!["firecrawl", "freeserp"].includes(provider)) {
      throw new Error("検索サービスの指定が正しくありません");
    }

    // 日本語（かな・漢字）の検索語だけ日本向けにする
    const isJapanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(query);

    let rawResults = [];

    if (provider === "firecrawl") {
      const apiKey = process.env.FIRECRAWL_API_KEY;

      if (!apiKey) {
        throw new Error("Renderの環境変数 FIRECRAWL_API_KEY が設定されていません");
      }

      const response = await fetch("https://api.firecrawl.dev/v2/search", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + apiKey,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          query,
          limit: 10,
          sources: ["web"],
          ...(isJapanese ? { country: "JP", location: "Japan" } : {}),
          safe: true
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });

      const responseText = await response.text();

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error("FirecrawlのAPIキーを確認してください");
        }
        if (response.status === 429) {
          throw new Error("Firecrawlの利用制限に達しました。少し待ってから試してください");
        }
        throw new Error("Firecrawlのエラー（HTTP " + response.status + "）");
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        throw new Error("Firecrawlの応答を読み取れませんでした");
      }

      if (data?.success !== true || !Array.isArray(data?.data?.web)) {
        throw new Error(data?.error || "Firecrawlから検索結果が返されませんでした");
      }

      rawResults = data.data.web;
    } else {
      const apiUrl = new URL("https://freeserp.ai/api.php");
      apiUrl.searchParams.set("index", "web");
      apiUrl.searchParams.set("q", query);
      if (isJapanese) apiUrl.searchParams.set("lang", "ja");
      apiUrl.searchParams.set("size", "10");

      const response = await fetchPublic(apiUrl.href, {
        "Accept": "application/json"
      });

      if (!String(response.type || "").toLowerCase().includes("application/json")) {
        throw new Error("FreeSerpからJSON形式以外の応答がありました");
      }

      let data;
      try {
        data = JSON.parse(response.data.toString("utf8"));
      } catch {
        throw new Error("FreeSerpの応答を読み取れませんでした");
      }

      if (!data || data.ok !== true || !Array.isArray(data.results)) {
        throw new Error(data?.detail || data?.error || "FreeSerpから検索結果が返されませんでした");
      }

      rawResults = data.results;
    }

    const seen = new Set();
    const results = [];

    for (const item of rawResults) {
      if (!item || typeof item.url !== "string") continue;

      let destination;
      try {
        destination = new URL(item.url);
      } catch {
        continue;
      }

      if (
        !["http:", "https:"].includes(destination.protocol) ||
        destination.username ||
        destination.password ||
        seen.has(destination.href)
      ) {
        continue;
      }

      seen.add(destination.href);

      const title =
        typeof item.title === "string" && item.title.trim()
          ? item.title.trim()
          : destination.hostname;

      const description =
        typeof item.description === "string"
          ? item.description.trim().slice(0, 500)
          : typeof item.snippet === "string"
            ? item.snippet.trim().slice(0, 500)
            : "";

      results.push({
        title,
        url: destination.href,
        description
      });

      if (results.length >= 10) break;
    }

    const items = results.map(item => {
      const href = "/view?url=" + encodeURIComponent(item.url);

      return (
        "<li><h2><a href=\"" + escapeHtml(href) + "\">" +
        escapeHtml(item.title) + "</a></h2>" +
        (item.description
          ? "<p>" + escapeHtml(item.description) + "</p>"
          : "") +
        "<small>" + escapeHtml(item.url) + "</small></li>"
      );
    }).join("");

    const providerName = provider === "firecrawl" ? "Firecrawl" : "FreeSerp";

    const status = results.length
      ? "<p>検索元: " + providerName + "（" + results.length + "件）</p>"
      : "<p class=\"error\">検索結果が見つかりませんでした。</p>";

    const page =
      "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
      "<meta name=\"viewer-address\" content=\"search:" + escapeHtml(query) + "\">" +
      "<title>" + escapeHtml(query) + " - 検索</title><style>" +
      "body{margin:0;background:#fff;color:#202124;font:16px/1.6 Arial,sans-serif}" +
      "main{max-width:850px;margin:24px auto;padding:0 20px}" +
      "h1{font-size:22px;font-weight:400}ol{padding-left:24px}li{margin:24px 0}" +
      "h2{font-size:19px;font-weight:400;margin:0}" +
      "a{color:#1a0dab;text-decoration:none}" +
      "a:hover{text-decoration:underline}p{margin:6px 0;color:#4d5156}" +
      "small{color:#5f6368;overflow-wrap:anywhere}.error{color:#b3261e}" +
      "</style></head><body><main><h1>「" + escapeHtml(query) +
      "」の検索結果</h1>" + status +
      (items ? "<ol>" + items + "</ol>" : "") +
      "</main></body></html>";

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; form-action 'self'; base-uri 'none'"
    );

    res.send(page);
  } catch (error) {
    const message = String(error.message || "検索に失敗しました");

    res.status(200).setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(
      "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
      "<title>検索エラー</title></head><body><h2>検索できませんでした</h2><p>" +
      escapeHtml(message) + "</p></body></html>"
    );
  }
});app.get("/view", async (req, res) => {
  try {
    if (typeof req.query.url !== "string") {
      throw new Error("URLを入力してください");
    }

    const requestedUrl = new URL(req.query.url);

    if (MEDIA_EXTENSIONS.test(requestedUrl.pathname)) {
      res.redirect("/media?url=" + encodeURIComponent(requestedUrl.href));
      return;
    }

    const result = await fetchPublic(req.query.url);
    const type = result.type.toLowerCase();
    const imageType = imageMimeType(result.url.href, type, result.data);

    const isVideo =
      type.startsWith("video/") ||
      /\.(mp4|m4v|webm|ogv|ogg|mov|avi|mkv)(?:[?#]|$)/i.test(result.url.href);

    const isAudio =
      type.startsWith("audio/") ||
      AUDIO_EXTENSIONS.test(result.url.href);

    const isImage = Boolean(imageType);

    if (isVideo) {
      const source = "/media?url=" + encodeURIComponent(result.url.href);

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self'; connect-src 'self'; object-src 'none'; frame-src 'none'; form-action 'self'; base-uri 'none'"
      );

      res.send(
        "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\">" +
        "<meta name=\"viewer-address\" content=\"" +
        result.url.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;") +
        "\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
        "<title>動画ビューア</title><style>html,body{margin:0;background:#111;height:100%;}" +
        "body{display:grid;place-items:center}.video{width:100%;height:100%;max-height:100vh}</style></head>" +
        "<body><video class=\"video\" controls autoplay playsinline preload=\"metadata\">" +
        "<source src=\"" + source.replace(/&/g, "&amp;").replace(/"/g, "&quot;") +
        "\" type=\"" + (type.split(";")[0] || "video/mp4").replace(/"/g, "") +
        "\">このブラウザは動画再生に対応していません。</video></body></html>"
      );

      return;
    }

    if (isAudio) {
      const source = "/media?url=" + encodeURIComponent(result.url.href);

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; media-src 'self'; object-src 'none'");

      res.send(
        "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\">" +
        "<meta name=\"viewer-address\" content=\"" + result.url.href.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;") +
        "\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
        "<title>音声ビューア</title><style>html,body{margin:0;background:#111;height:100%}body{display:grid;place-items:center}.audio{width:min(700px,90vw)}</style></head>" +
        "<body><audio class=\"audio\" controls autoplay preload=\"metadata\" src=\"" + source.replace(/&/g, "&amp;").replace(/"/g, "&quot;") +
        "\">このブラウザは音声再生に対応していません。</audio></body></html>"
      );

      return;
    }

    if (isImage) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", IMAGE_VIEWER_CSP);
      res.send(imageViewerHtml(result.url.href));
      return;
    }

    if (!type.includes("text/html")) {
      throw new Error("HTMLページではありません");
    }

    const html = rewriteHtml(
      result.data.toString("utf8"),
      result.url.href,
      result.url.href
    );

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");

    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self'; connect-src 'self'; object-src 'none'; frame-src 'none'; form-action 'self'; base-uri 'none'"
    );

    res.send(html);
  } catch (error) {
    res.status(400).send(
      "<!doctype html><meta charset='utf-8'><h2>ページを開けませんでした</h2><p>" +
      String(error.message).replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
      }[c])) +
      "</p>"
    );
  }
});

// 動画をRangeリクエスト付きでストリーミング再生
app.get("/media", async (req, res) => {
  if (typeof req.query.url !== "string") {
    res.status(400).type("text/plain").send("動画URLがありません");
    return;
  }

  let current;

  try {
    current = new URL(req.query.url);
  } catch {
    res.status(400).type("text/plain").send("動画URLが正しくありません");
    return;
  }

  try {
    for (let count = 0; count <= MAX_REDIRECTS; count++) {
      const { url, address } = await validateUrl(current.href);
      const transport = url.protocol === "https:" ? https : http;
      const family = ipaddr.parse(address).kind() === "ipv4" ? 4 : 6;

      const upstream = await new Promise((resolve, reject) => {
        const headers = {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept": "*/*",
          "Accept-Language": "ja,en-US;q=0.9,en;q=0.8",
          "Accept-Encoding": "identity"
        };

        if (req.headers.range) headers.Range = req.headers.range;

        const request = transport.request(url, {
          method: "GET",
          headers,
          lookup: (hostname, lookupOptions, callback) => {
            if (lookupOptions && lookupOptions.all) {
              callback(null, [{ address, family }]);
            } else {
              callback(null, address, family);
            }
          },
          timeout: TIMEOUT_MS
        }, resolve);

        request.on("timeout", () => request.destroy(new Error("接続がタイムアウトしました")));
        request.on("error", reject);
        request.end();
      });

      if ([301, 302, 303, 307, 308].includes(upstream.statusCode) && upstream.headers.location) {
        upstream.resume();
        current = new URL(upstream.headers.location, url);
        continue;
      }

      if (upstream.statusCode < 200 || upstream.statusCode >= 300) {
        upstream.resume();
        throw new Error("動画を取得できませんでした");
      }

      const type = String(upstream.headers["content-type"] || "").toLowerCase();
      const { prefix, ended } = await readStreamPrefix(upstream);
      const imageType = imageMimeType(url.href, type, prefix);

      if (
        !type.startsWith("video/") &&
        !type.startsWith("audio/") &&
        !imageType &&
        !type.startsWith("application/octet-stream")
      ) {
        upstream.resume();
        throw new Error("メディアファイルではありません");
      }

      res.status(upstream.statusCode || 200);

      res.setHeader(
        "Content-Type",
        imageType || type.split(";")[0] || "application/octet-stream"
      );

      if (imageType === "image/svg+xml") {
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; style-src 'unsafe-inline'; sandbox"
        );
      }

      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Cache-Control", "public, max-age=300");

      if (upstream.headers["content-length"]) {
        res.setHeader("Content-Length", upstream.headers["content-length"]);
      }

      if (upstream.headers["content-range"]) {
        res.setHeader("Content-Range", upstream.headers["content-range"]);
      }

      upstream.on("error", error => res.destroy(error));

      if (ended) {
        res.end(prefix);
      } else {
        res.write(prefix);
        upstream.pipe(res);
      }

      return;
    }

    throw new Error("リダイレクト先を確認できませんでした");
  } catch (error) {
    if (!res.headersSent) {
      res.status(400).type("text/plain").send(error.message || "動画を取得できませんでした");
    } else {
      res.destroy(error);
    }
  }
});

// 画像・CSS・フォントなど
app.get("/resource", async (req, res) => {
  try {
    if (typeof req.query.url !== "string") {
      throw new Error("リソースURLがありません");
    }

    const range = req.headers.range;
    const rangeHeaders = range ? { Range: range } : {};

    const result = await fetchPublic(
      req.query.url,
      rangeHeaders,
      range ? 50 * 1024 * 1024 : MAX_BYTES
    );

    const type = result.type.toLowerCase();
    const imageType = imageMimeType(result.url.href, type, result.data);

    const allowed =
      Boolean(imageType) ||
      type.startsWith("video/") ||
      type.startsWith("audio/") ||
      type.includes("text/css") ||
      type.startsWith("font/") ||
      type.includes("application/font") ||
      type.includes("application/x-font") ||
      type.includes("javascript") ||
      type.includes("application/ecmascript") ||
      type.includes("text/ecmascript");

    if (!allowed) {
      throw new Error("このファイル形式には対応していません");
    }

    let output = result.data;

    if (type.includes("text/css")) {
      output = Buffer.from(
        rewriteCss(output.toString("utf8"), result.url.href)
      );
    }

    res.setHeader(
      "Content-Type",
      imageType || type.split(";")[0] || "application/octet-stream"
    );

    if (result.status === 206) {
      res.status(206);

      if (result.headers["content-range"]) {
        res.setHeader("Content-Range", result.headers["content-range"]);
      }

      if (result.headers["accept-ranges"]) {
        res.setHeader("Accept-Ranges", result.headers["accept-ranges"]);
      }

      if (result.headers["content-length"]) {
        res.setHeader("Content-Length", result.headers["content-length"]);
      }
    } else {
      res.setHeader("Accept-Ranges", "bytes");
    }

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.send(output);
  } catch (error) {
    res.status(400).send(error.message || "取得できませんでした");
  }
});

app.get(["/form", "/form/:destination"], async (req, res) => {
  try {
    const hasPathDestination = typeof req.params.destination === "string";
    const submittedUrls = req.query.url;

    const destinationUrl = hasPathDestination
      ? Buffer.from(req.params.destination, "base64url").toString("utf8")
      : Array.isArray(submittedUrls)
        ? submittedUrls[0]
        : submittedUrls;

    if (typeof destinationUrl !== "string") {
      throw new Error("送信先URLがありません");
    }

    const target = new URL(destinationUrl);

    // フォームの入力値を送信先URLに追加
    for (const [key, value] of Object.entries(req.query)) {
      if (value == null) continue;

      if (Array.isArray(value)) {
        const values = key === "url" && !hasPathDestination
          ? value.slice(1)
          : value;

        values.forEach(item => target.searchParams.append(key, String(item)));
      } else {
        if (key === "url" && !hasPathDestination) continue;
        target.searchParams.append(key, String(value));
      }
    }

    const result = await fetchPublic(target.href);

    if (!result.type.toLowerCase().includes("text/html")) {
      throw new Error("送信先がHTMLページではありません");
    }

    const html = rewriteHtml(
      result.data.toString("utf8"),
      result.url.href,
      target.href
    );

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("X-Content-Type-Options", "nosniff");

    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-src 'none'"
    );

    res.send(html);
  } catch (error) {
    res.status(400).send(
      "フォーム送信エラー: " + String(error.message)
    );
  }
});

app.get("/healthz", (req, res) => {
  res.status(200).type("text/plain").send("ok");
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("Browser server listening on port " + PORT);
});
