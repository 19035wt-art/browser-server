function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

const IMAGE_VIEWER_CSP =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'";

function imageViewerHtml(imageUrl) {
  const address = escapeHtml(imageUrl);
  const source = "/media?url=" + encodeURIComponent(imageUrl);
  return "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewer-address\" content=\"" + address + "\">" +
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>画像ビューア</title><style>" +
    "html,body{width:100%;height:100%;margin:0}body{display:grid;place-items:center;background:#f7f8fa}" +
    ".image{display:block;max-width:100%;max-height:100vh;width:auto;height:auto;object-fit:contain}" +
    "</style></head><body><img class=\"image\" src=\"" +
    escapeHtml(source) + "\" alt=\"表示画像\"></body></html>";
}

module.exports = { IMAGE_VIEWER_CSP, imageViewerHtml };
