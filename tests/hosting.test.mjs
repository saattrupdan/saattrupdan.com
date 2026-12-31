import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const origin = process.env.HOSTING_BASE_URL ?? "http://127.0.0.1:3007";
const deck = "/talks/evolution-of-evaluation/";
const request = (path, options = {}) =>
  fetch(new URL(path, origin), {
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    ...options,
  });

test("prerendered pages resolve before similarly named asset directories", async () => {
  for (const path of [
    "/",
    "/posts",
    "/posts/",
    "/papers",
    "/talks",
    "/talks/",
  ]) {
    const response = await request(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.match(await response.text(), /Dan Saattrup Smart/);
  }
});

test("legacy and standalone-deck redirects retain query strings", async () => {
  for (const [path, target] of [
    ["/aboutme", "/"],
    ["/index.html", "/"],
    ["/posts.html", "/posts"],
    [
      "/posts/2026-12-14-agent-guardrails-for-software-factories.html",
      "/posts/2026-12-14-agent-guardrails-for-software-factories",
    ],
    ["/index", "/posts"],
    ["/podcasts", "/talks"],
    ["/talks/driving-ai", "/talks/driving-ai/"],
    ["/talks/malt-summer-school-2026", "/talks/malt-summer-school-2026/"],
    ["/talks/evolution-of-evaluation", deck],
  ]) {
    const response = await request(path + "?source=hosting-check");
    assert.equal(response.status, 308, path);
    const location = new URL(response.headers.get("location"), origin);
    assert.equal(location.pathname, target);
    assert.equal(location.search, "?source=hosting-check");
    assert.equal(location.origin, new URL(origin).origin);
  }
});

test("unknown paths render the site not-found page with HTTP 404", async () => {
  const response = await request("/no-such-page-hosting-check");
  assert.equal(response.status, 404);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(await response.text(), /Page not found/);
});

test("hosting and build metadata are not public", async () => {
  for (const path of ["/.vite/ssr-manifest.json", "/_headers", "/_redirects"]) {
    const response = await request(path, { method: "HEAD" });
    assert.equal(response.status, 404, path);
  }
});

test("the Atom feed preserves its MIME type, charset and cache policy", async () => {
  const response = await request("/atom.xml");
  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("content-type"),
    /application\/atom\+xml; charset=utf-8/,
  );
  assert.equal(
    response.headers.get("cache-control"),
    "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
  );
  const feed = await response.text();
  assert.match(feed, /<feed[ >]/);
  assert.match(feed, /<entry>/);
});

test("the PDF alias serves the PDF directly and supports byte ranges", async () => {
  const response = await request("/talks/driving-ai.pdf", {
    headers: { Range: "bytes=0-15" },
  });
  assert.equal(response.status, 206);
  assert.match(response.headers.get("content-type"), /application\/pdf/);
  assert.match(response.headers.get("content-range"), /^bytes 0-15\/\d+$/);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, 16);
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
});

test("offline presentation assets retain their integrity and seekable media", async () => {
  const response = await request(deck + "offline-manifest.json");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-cache, no-transform");
  const manifest = await response.json();
  for (const asset of manifest.assets.filter(({ url }) =>
    ["index.html", "offline-core.js"].includes(url),
  )) {
    const response = await request(deck + asset.url);
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("cache-control"),
      "no-cache, no-transform",
    );
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, asset.bytes);
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      asset.sha256,
    );
  }
  const movie = manifest.assets.find(({ url }) => url.endsWith(".mp4"));
  assert.ok(movie, "the presentation has streamed video");
  const partial = await request(deck + movie.url, {
    headers: { Range: "bytes=0-15" },
  });
  assert.equal(partial.status, 206);
  assert.equal((await partial.arrayBuffer()).byteLength, 16);
  assert.equal(partial.headers.get("cache-control"), "no-cache, no-transform");
  const invalid = await request(deck + movie.url, {
    headers: { Range: "bytes=" + movie.bytes + "-" },
  });
  assert.equal(invalid.status, 416);
});
