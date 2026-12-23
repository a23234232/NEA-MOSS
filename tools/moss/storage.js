// One atomic, versioned snapshot for the local world files and preferences.
// Expose only the subset of file handles used by the Rust world codec.
const key = 'voxweb.snapshot.v1';
const quota = 5 * 1024 * 1024;
const marker = 'voxweb.migrated.v1';
const settings = 'voxweb.settings.v1';
const size = value => new TextEncoder().encode(key + value + marker + '1').length;

function encode(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export async function openStore(api, notify, legacy) {
  const [raw, migrated] = await Promise.all([
    api.storageGet({key}), api.storageGet({key: marker})
  ]);
  let files = raw === null ? {} : JSON.parse(raw);
  if (!files || Array.isArray(files) || typeof files !== 'object' ||
      Object.entries(files).some(([path, value]) =>
        typeof value !== 'string' ||
        (path !== 'voxweb.settings.v1' && !path.startsWith('voxweb/'))))
    throw Error('Invalid save data. Existing progress was left untouched.');
  if (migrated === null) {
    const old = raw === null ? legacy?.getItem(settings) : null;
    if (old) {
      let parsed;
      try { parsed = JSON.parse(old); } catch { /* Ignore malformed legacy data. */ }
      if (parsed?.schema === 1 && parsed.settings && typeof parsed.settings === 'object') {
        files[settings] = old;
        await api.storageSet({key, value: JSON.stringify(files)});
      }
    }
    await api.storageSet({key: marker, value: '1'});
    if (files[settings] === old) {
      try { legacy?.removeItem(settings); } catch { /* The marker prevents reimport. */ }
    }
  }
  let pending = Promise.resolve();
  let lastWrite = 0;
  function commit(change) {
    const result = pending.then(async () => {
      const next = {...files};
      change(next);
      const value = JSON.stringify(next);
      if (size(value) > quota) throw new DOMException('Save full', 'QuotaExceededError');
      // Leave headroom under the shared 30 RPC/s limit.
      const delay = lastWrite + 50 - Date.now();
      if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
      lastWrite = Date.now();
      if (Object.keys(next).length) await api.storageSet({key, value});
      else await api.storageDelete({key});
      files = next;
    });
    pending = result.catch(error => notify(error.name === 'QuotaExceededError'
      ? 'Save full (5 MiB). Free space and retry.' : 'Save failed. Please retry.'));
    return result;
  }

  function directory(prefix) {
    return {
      async getDirectoryHandle(name) { return directory(prefix + name + '/'); },
      async *keys() {
        for (const path of Object.keys(files))
          if (path.startsWith(prefix)) yield path.slice(prefix.length);
      },
      async removeEntry(name) {
        return commit(next => {
          for (const path of Object.keys(next))
            if (path.startsWith(prefix + name + '/')) delete next[path];
          const index = prefix + '_meta.json';
          if (next[index]) {
            const meta = JSON.parse(new TextDecoder().decode(decode(next[index])));
            meta.worlds = meta.worlds.filter(world => world.key !== name);
            next[index] = encode(new TextEncoder().encode(JSON.stringify(meta)));
          }
        });
      },
      async getFileHandle(name, options) {
        const path = prefix + name;
        if (!options.create && !Object.hasOwn(files, path))
          throw new DOMException('Missing file', 'NotFoundError');
        return {
          async getFile() { return new Blob([decode(files[path])]); },
          async createWritable() {
            let data;
            return {
              async write(bytes) { data = encode(bytes); },
              close() { return commit(next => { next[path] = data; }); }
            };
          }
        };
      }
    };
  }
  return {
    getItem(name) { return files[name] ?? null; },
    setItem(name, value) { return commit(next => { next[name] = value; }); },
    async getDirectory() { await pending; return directory(''); },
    async persist() { return false; },
    async estimate() { return {quota, usage: size(JSON.stringify(files))}; }
  };
}

function decode(text) {
  return Uint8Array.from(atob(text), c => c.charCodeAt(0));
}
