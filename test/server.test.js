const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { after, before, test } = require("node:test");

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
});
