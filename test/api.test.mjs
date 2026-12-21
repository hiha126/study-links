import test from "node:test";
import assert from "node:assert/strict";
import worker, { RESOURCES } from "../src/index.js";

const call = (path, init) => worker.fetch(new Request("http://localhost" + path, init));
const items = async (path) => (await (await call(path)).json()).items;

test("at least 6 resources in 2 categories", () => {
  assert.ok(RESOURCES.length >= 6);
  assert.ok(new Set(RESOURCES.map((r) => r.category)).size >= 2);
});
test("no parameters returns everything", async () => {
  assert.equal((await items("/api/resources")).length, RESOURCES.length);
});
test("q only, case-insensitive", async () => {
  assert.deepEqual((await items("/api/resources?q=PYTHON")).map((r) => r.id), [8]);
});
test("category only", async () => {
  assert.deepEqual((await items("/api/resources?category=web")).map((r) => r.id), [4, 5]);
});
test("q and category must both match", async () => {
  assert.deepEqual((await items("/api/resources?q=git&category=tools")).map((r) => r.id), [1, 2]);
  assert.equal((await items("/api/resources?q=git&category=web")).length, 0);
});
test("unknown keyword returns nothing", async () => {
  assert.equal((await items("/api/resources?q=zzzz")).length, 0);
});
test("unknown path is 404, POST is 405", async () => {
  assert.equal((await call("/api/nope")).status, 404);
  assert.equal((await call("/api/resources", { method: "POST" })).status, 405);
});
