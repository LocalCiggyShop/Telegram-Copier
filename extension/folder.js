const mode = {mode: "readwrite"};

export async function folderStore(key, value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open("gold-copier-browser", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("bridge");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("bridge", value ? "readwrite" : "readonly");
      const store = transaction.objectStore("bridge");
      const request = value ? store.put(value, key) : store.get(key);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function readText(folder, name) {
  try {
    return (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if (error.name !== "NotFoundError") throw error;
    return null;
  }
}

export async function receiver(folder) {
  const contents = await readText(folder, "receiver.tsv");
  if (contents === null) {
    throw new Error("MT5 has not written receiver.tsv here. Attach TelegramCopier to its own gold chart, then choose the Telegram Trades folder in Documents again.");
  }
  const marker = /^TGC2\t([1-9]\d{0,18})\t([^\t\r\n]+)\t([^\t\r\n]+)\t(demo|live)\r?\n?$/
    .exec(contents);
  if (!marker) throw new Error("The receiver.tsv file is invalid. Check the Experts tab in MT5, then reconnect its Telegram Trades folder.");
  return {login: marker[1], server: marker[2], symbol: marker[3], mode: marker[4]};
}

export async function writeText(folder, name, text) {
  const file = await folder.getFileHandle(name, {create: true});
  const writable = await file.createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}

export async function bridge() {
  const saved = await folderStore("receiver");
  if (!saved || await saved.folder.queryPermission(mode) !== "granted") {
    throw new Error("Connect or restore access to the MT5 folder.");
  }
  const found = await receiver(saved.folder);
  if (JSON.stringify(found) !== JSON.stringify(saved.identity)) {
    throw new Error("The MT5 receiver account or symbol changed. Reconnect the folder.");
  }
  return saved;
}
