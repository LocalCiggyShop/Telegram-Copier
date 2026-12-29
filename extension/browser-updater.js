import { RELEASE_PUBLIC_KEY, UPDATE_REPOSITORY } from "./update-config.js";

import {folderStore} from "./folder.js";

const filePermission = {mode: "readwrite"};
const maxReleaseBytes = 8 * 1024 * 1024;
const versionPattern = /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$/;
const pathPartPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const reservedNamePattern = /^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)(?:\.|$)/i;

export const updatesConfigured = Boolean(UPDATE_REPOSITORY && RELEASE_PUBLIC_KEY);

async function downloadRelease() {
  const releaseUrl = `https://github.com/${UPDATE_REPOSITORY}/releases/latest/download/telegram-copier-browser-update.json`;
  const response = await fetch(releaseUrl, {
    credentials: "omit",
    cache: "no-cache",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}.`);
  let size = 0;
  const body = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > maxReleaseBytes) throw new Error("The signed update exceeds its size limit.");
      controller.enqueue(chunk);
    }
  }));
  return new Response(body).json();
}

function partsForVersion(version) {
  if (typeof version !== "string" || !versionPattern.test(version)) {
    throw new Error("The update contains an invalid version.");
  }
  const parts = version.split(".").map(Number);
  if (parts.some(part => part > 65535) || !parts.some(Boolean)) {
    throw new Error("The update contains an invalid version.");
  }
  return Array.from({ length: 4 }, (_, index) => parts[index] ?? 0);
}

export function compareVersions(first, second) {
  const a = partsForVersion(first);
  const b = partsForVersion(second);
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) return Math.sign(a[index] - b[index]);
  }
  return 0;
}

function bytesFromBase64(value) {
  if (typeof value !== "string") throw new Error("Invalid signed update data.");
  const decoded = atob(value);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index);
  return bytes;
}

export async function verifyRelease(wrapped, publicKey = RELEASE_PUBLIC_KEY) {
  const bytes = bytesFromBase64(wrapped.payload);
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("spki", bytesFromBase64(publicKey), algorithm, false, ["verify"]);
  if (!await crypto.subtle.verify(algorithm, key, bytesFromBase64(wrapped.signature), bytes)) {
    throw new Error("The GitHub update signature is invalid.");
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function safePath(path) {
  const parts = typeof path === "string" ? path.split("/") : [];
  if (!parts.length || parts.some(part => !pathPartPattern.test(part) || part.endsWith(".") ||
      reservedNamePattern.test(part))) {
    throw new Error("The update contains an invalid file path.");
  }
  return parts;
}

async function writeFile(folder, path, contents) {
  const parts = safePath(path);
  const name = parts.pop();
  for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true });
  const file = await folder.getFileHandle(name, { create: true });
  const writer = await file.createWritable();
  try {
    await writer.write(contents);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
}

async function installedManifest(folder) {
  const handle = await folder.getFileHandle("manifest.json");
  return JSON.parse(await (await handle.getFile()).text());
}

export async function confirmExtensionFolder(folder) {
  const wrongFolder = "Choose the Telegram Copier extension folder that Brave is running.";
  const loaded = chrome.runtime.getManifest();
  const selected = await installedManifest(folder).catch(error => {
    if (["NotFoundError", "TypeMismatchError", "SyntaxError"].includes(error.name)) {
      throw new Error(wrongFolder, { cause: error });
    }
    throw error;
  });
  if (selected.name !== loaded.name || selected.manifest_version !== 3 ||
      selected.key !== loaded.key || compareVersions(selected.version, loaded.version) < 0) {
    throw new Error(wrongFolder);
  }

  // Prove Chrome serves files from this folder, including when two copies have the same version.
  const nonce = crypto.randomUUID();
  const name = `gold-copier-folder-check-${nonce}.txt`;
  try {
    await writeFile(folder, name, nonce);
    const response = await fetch(chrome.runtime.getURL(name), { cache: "no-store" }).catch(() => null);
    if (!response?.ok || await response.text() !== nonce) throw new Error(wrongFolder);
  } finally {
    await folder.removeEntry(name).catch(() => {});
  }
  return selected;
}

export function stagedManifest(manifest, files, folderName) {
  const loaded = chrome.runtime.getManifest();
  if (manifest?.name !== loaded.name || manifest.manifest_version !== 3 ||
      manifest.key !== loaded.key || !files || Object.hasOwn(files, "manifest.json")) {
    throw new Error("The update is not a valid Telegram Copier release.");
  }
  const normalized = new Set();
  for (const path of Object.keys(files)) {
    safePath(path);
    if (normalized.has(path.toLowerCase())) throw new Error("The update repeats a file path.");
    normalized.add(path.toLowerCase());
  }

  const relocate = path => {
    if (!Object.hasOwn(files, path)) throw new Error(`The update is missing ${path}.`);
    return `${folderName}/${path}`;
  };
  return {
    ...manifest,
    options_page: relocate(manifest.options_page),
    background: {...manifest.background, service_worker: relocate(manifest.background.service_worker)},
    content_scripts: manifest.content_scripts.map(script => ({
      ...script,
      js: script.js.map(relocate),
      ...(script.css && {css: script.css.map(relocate)})
    }))
  };
}

export async function installAvailableUpdate() {
  if (!updatesConfigured) return {status: "unconfigured"};
  const folder = await folderStore("updateFolder");
  if (!folder) return {status: "setup"};
  if (await folder.queryPermission(filePermission) !== "granted") return {status: "permission"};

  const release = await verifyRelease(await downloadRelease());
  if (release.repository !== UPDATE_REPOSITORY) throw new Error("The release belongs to a different repository.");
  return installRelease(folder, release);
}

export async function installRelease(folder, release) {
  const loaded = chrome.runtime.getManifest();
  const version = release.manifest?.version;
  if (compareVersions(version, loaded.version) <= 0) return {status: "current", version: loaded.version};

  const onDisk = await confirmExtensionFolder(folder);
  const comparison = compareVersions(onDisk.version, version);
  if (comparison > 0) return {status: "current", version: loaded.version};
  if (comparison === 0) return {status: "installed", version};

  const directoryName = `release-${version}`;
  const manifest = stagedManifest(release.manifest, release.files, directoryName);
  const releaseFolder = await folder.getDirectoryHandle(directoryName, { create: true });
  for (const [path, data] of Object.entries(release.files)) {
    await writeFile(releaseFolder, path, bytesFromBase64(data));
  }

  // Keep the existing entry points usable until every new file has closed successfully.
  await writeFile(folder, "manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  return {status: "installed", version};
}
