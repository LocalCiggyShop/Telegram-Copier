const assert = require("node:assert/strict");
const {generateKeyPairSync, sign} = require("node:crypto");
const {mkdir, mkdtemp, readFile, rm, writeFile} = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const updater = import("../extension/browser-updater.js");
const loaded = {...require("../extension/manifest.json"), version: "0.3.0"};
const manifest = {...loaded, version: "0.3.1"};
const files = Object.fromEntries(
  ["worker.js", "panel.html", "signals.js", "telegram-web.js", "telegram-events.js"].map((name) =>
    [name, Buffer.from("test " + name).toString("base64")]
  )
);
const release = {manifest, files};

test("compares browser version components numerically and rejects invalid versions", async () => {
  const {compareVersions} = await updater;
  assert.equal(compareVersions("0.3.10", "0.3.2"), 1);
  assert.equal(compareVersions("0.3.1", "0.3.1.0"), 0);
  assert.throws(() => compareVersions("0.3.1-beta", "0.3.1"), /invalid version/);
});

test("validates the publisher signature and rejects altered payloads", async () => {
  const {verifyRelease} = await updater;
  const {privateKey, publicKey} = generateKeyPairSync("rsa", {modulusLength: 2048});
  const key = publicKey.export({type: "spki", format: "der"}).toString("base64");
  const payload = Buffer.from(JSON.stringify(release));
  const envelope = {payload: payload.toString("base64"), signature: sign("sha256", payload, privateKey).toString("base64")};
  assert.deepEqual(await verifyRelease(envelope, key), release);
  await assert.rejects(verifyRelease({...envelope, payload: Buffer.from("{}").toString("base64")}, key), /signature/);
});

function directory(root, writes, failOn) {
  return {
    async getDirectoryHandle(name) {
      const nested = path.join(root, name);
      await mkdir(nested, {recursive: true});
      return directory(nested, writes, failOn);
    },
    async getFileHandle(name) {
      const filename = path.join(root, name);
      return {
        async getFile() {
          return {text: () => readFile(filename, "utf8")};
        },
        async createWritable() {
          let data;
          return {
            async write(value) { data = value; },
            async close() {
              if (name === failOn) throw new Error("Test write interrupted");
              await writeFile(filename, data);
              writes.push(filename);
            },
            async abort() {},
          };
        },
      };
    },
    removeEntry: name => rm(path.join(root, name)),
  };
}

test("stages files before activation, rejects downgrade and verifies the selected folder", async t => {
  const {confirmExtensionFolder, installRelease, stagedManifest} = await updater;
  const root = await mkdtemp(path.join(os.tmpdir(), "gold-updates-"));
  const other = await mkdtemp(path.join(os.tmpdir(), "gold-other-"));
  t.after(async () => {
    await rm(root, {recursive: true, force: true});
    await rm(other, {recursive: true, force: true});
  });
  const writes = [];
  const installedPath = path.join(root, "manifest.json");
  const oldManifest = JSON.stringify(loaded);
  await writeFile(installedPath, oldManifest);
  await writeFile(path.join(other, "manifest.json"), oldManifest);
  const realFetch = globalThis.fetch;
  globalThis.chrome = {runtime: {getManifest: () => loaded, getURL: name => name}};
  globalThis.fetch = async name => {
    try { return new Response(await readFile(path.join(root, name))); }
    catch { return new Response(null, {status: 404}); }
  };
  t.after(() => { globalThis.fetch = realFetch; delete globalThis.chrome; });

  await assert.rejects(confirmExtensionFolder(directory(other, [])), /that Brave is running/);
  assert.throws(() => stagedManifest(manifest, {...files, "../unsafe.js": ""}, "release-0.3.1"), /invalid file path/);
  assert.throws(() => stagedManifest(manifest, {...files, "Worker.js": ""}, "release-0.3.1"), /repeats a file/);
  assert.throws(() => stagedManifest({...manifest, options_page: "missing.html"}, files, "release-0.3.1"), /missing/);

  await assert.rejects(installRelease(directory(root, writes, "signals.js"), release), /interrupted/);
  assert.equal(await readFile(installedPath, "utf8"), oldManifest);
  assert.equal(writes.includes(installedPath), false);

  assert.deepEqual(await installRelease(directory(root, writes), release), {status: "installed", version: "0.3.1"});
  assert.equal(writes.at(-1), installedPath);
  const installed = JSON.parse(await readFile(installedPath, "utf8"));
  assert.equal(installed.background.service_worker, "release-0.3.1/worker.js");
  assert.equal(installed.options_page, "release-0.3.1/panel.html");
  assert.deepEqual(installed.content_scripts[0].js, ["release-0.3.1/signals.js", "release-0.3.1/telegram-web.js"]);
  assert.equal((await installRelease(directory(root, writes), {...release, manifest: loaded})).status, "current");
});
