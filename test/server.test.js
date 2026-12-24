const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { Readable } = require("node:stream");
const vm = require("node:vm");
const { after, before, test } = require("node:test");
const { dynamicImageProxyScript } = require("../dynamic-image-proxy");
const { imageMimeType } = require("../image-types");
const { IMAGE_VIEWER_CSP, imageViewerHtml } = require("../image-viewer");
const { readStreamPrefix } = require("../read-stream-prefix");

let server;
let origin;

async function unusedPort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

before(async () => {
  const port = await unusedPort();
  origin = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: { ...process.env, PORT: String(port) },
    stdio: "ignore"
  });

  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw new Error("Web viewer server exited during startup");
    try {
      const response = await fetch(`${origin}/healthz`);
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Web viewer server did not start");
});

after(() => {
  server?.kill();
});

test("serves the health check and local viewer UI", async () => {
  const health = await fetch(`${origin}/healthz`);
  assert.equal(health.status, 200);
  assert.equal(await health.text(), "ok");

  const homepage = await fetch(origin);
  assert.equal(homepage.status, 200);
  assert.match(await homepage.text(), /Web Viewer/);
});

test("rejects requests to private network addresses", async () => {
  const response = await fetch(
    `${origin}/view?url=${encodeURIComponent("http://127.0.0.1/")}`
  );
  assert.equal(response.status, 400);
  assert.match(await response.text(), /公開インターネット上の接続先ではありません/);
});

test("Chromebook local HTML contains valid client-side JavaScript", async () => {
  const html = await readFile(path.join(__dirname, "..", "chromebook.html"), "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "expected an inline browser script");
  assert.doesNotThrow(() => new Function(script));
  assert.match(html, /id="openDirect"/);
});

test("recognizes common image formats from their URL extension", () => {
  assert.equal(imageMimeType("https://images.example/photo.JPEG"), "image/jpeg");
  assert.equal(imageMimeType("https://images.example/animation.apng"), "image/apng");
  assert.equal(imageMimeType("https://images.example/photo.avif"), "image/avif");
  assert.equal(imageMimeType("https://images.example/photo.svg"), "image/svg+xml");
  assert.equal(imageMimeType("https://images.example/photo.heic"), "image/heic");
  assert.equal(imageMimeType("https://images.example/photo.jxl"), "image/jxl");
});

test("detects image types when the server omits or mislabels Content-Type", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webp = Buffer.from("RIFF0000WEBP", "ascii");
  assert.equal(imageMimeType("https://images.example/file", "application/octet-stream", png), "image/png");
  assert.equal(imageMimeType("https://images.example/file", "", webp), "image/webp");
  assert.equal(imageMimeType("https://images.example/file", "text/plain", Buffer.from("not an image")), null);
});

test("image viewer allows its same-origin image without sandboxing its origin", () => {
  const html = imageViewerHtml("https://images.example/photo.png?size=large&x=1");

  assert.match(html, /<img class="image" src="\/media\?url=/);
  assert.match(html, /viewer-address/);
  assert.match(IMAGE_VIEWER_CSP, /img-src 'self'/);
  assert.doesNotMatch(IMAGE_VIEWER_CSP, /\bsandbox\b/);
});

test("dynamic image proxy rewrites image URLs added by page scripts", () => {
  const script = dynamicImageProxyScript("https://images.example/gallery/page.html");
  let onMutations;

  class Element {
    constructor(name, attributes = {}) {
      this.nodeType = 1;
      this.name = name;
      this.attributes = new Map(Object.entries(attributes));
      this.children = [];
    }

    matches(selector) {
      return selector.split(",").includes(this.name);
    }

    querySelectorAll(selector) {
      return this.children.flatMap(child => [
        ...(child.matches(selector) ? [child] : []),
        ...child.querySelectorAll(selector)
      ]);
    }

    getAttribute(name) {
      return this.attributes.get(name) || null;
    }

    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }
  }

  assert.doesNotThrow(() => new Function(script));

  const image = new Element("img");
  const root = new Element("html");
  root.children.push(image);
  vm.runInNewContext(script, {
    URL,
    document: { documentElement: root },
    encodeURIComponent,
    location: { href: "https://viewer.example/" },
    MutationObserver: class {
      constructor(callback) {
        onMutations = callback;
      }

      observe() {}
    }
  });

  image.setAttribute("src", "https://images.example/gallery/large.jpg");
  onMutations([{ type: "attributes", target: image }]);
  assert.equal(
    image.getAttribute("src"),
    "/media?url=https%3A%2F%2Fimages.example%2Fgallery%2Flarge.jpg"
  );

  const addedImage = new Element("img", {
    src: "https://images.example/gallery/added.jpg"
  });
  root.children.push(addedImage);
  onMutations([{ type: "childList", addedNodes: [addedImage] }]);
  assert.equal(
    addedImage.getAttribute("src"),
    "/media?url=https%3A%2F%2Fimages.example%2Fgallery%2Fadded.jpg"
  );

  image.setAttribute(
    "srcset",
    "https://images.example/gallery/small.jpg 1x, https://images.example/gallery/large.jpg 2x"
  );
  onMutations([{ type: "attributes", target: image }]);
  assert.match(image.getAttribute("srcset"), /\/media\?url=/);
});

test("sniffs the prefix of a streaming response without losing its body", async () => {
  const stream = Readable.from([Buffer.from("first"), Buffer.from("second")]);
  const { prefix, ended } = await readStreamPrefix(stream, 8);

  assert.equal(ended, false);
  const chunks = [prefix];
  for await (const chunk of stream) chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(), "firstsecond");
});

test("returns small streams that end before the sniffing limit", async () => {
  const { prefix, ended } = await readStreamPrefix(
    Readable.from([Buffer.from("small image")]),
    1024
  );
  assert.equal(ended, true);
  assert.equal(prefix.toString(), "small image");
});
