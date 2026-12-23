import {openStore} from './storage.js';
import assert from 'node:assert/strict';
import test from 'node:test';

test('confirmed writes survive reload, failures keep the last snapshot', async () => {
  let raw = null, busy = false, fail = false;
  const api = {
    storageGet: async ({key}) => key.includes("migrated") ? "1" : raw,
    async storageSet({value}) {
      assert.equal(busy, false);
      busy = true;
      await new Promise(resolve => setTimeout(resolve, 5));
      busy = false;
      if (fail) throw Error('offline');
      raw = value;
    },
    async storageDelete() {raw = null;}
  };
  const warnings = [];
  const load = () => openStore(api, msg => warnings.push(msg));
  const store = await load();
  const settings = 'voxweb.settings.v1';
  const worlds = await (await store.getDirectory()).getDirectoryHandle('voxweb');
  const world = await worlds.getDirectoryHandle('test');
  const file = await world.getFileHandle('world.json', {create:true});
  const writer = await file.createWritable();
  await writer.write(new Uint8Array([0,128,255]));
  const setting = store.setItem(settings, 'first');
  assert.equal(store.getItem(settings), null);
  await Promise.all([setting, writer.close()]);
  const restored = await load();
  const root = await restored.getDirectory();
  const saved = await root.getFileHandle('voxweb/test/world.json', {});
  assert.deepEqual([...new Uint8Array(await (await saved.getFile()).arrayBuffer())],[0,128,255]);
  fail = true;
  await assert.rejects(store.setItem(settings, 'lost'));
  assert.equal(store.getItem(settings), 'first');
  assert.equal((await load()).getItem(settings), 'first');
  assert.equal(warnings.length, 1);
  fail = false;
  await worlds.removeEntry('test');
  assert.equal(Object.keys(JSON.parse(raw)).length, 1);
  await store.setItem(settings, 'retry');
  assert.equal((await load()).getItem(settings), 'retry');
});

test('legacy preferences migrate once and cannot return after clearing', async () => {
  const values = new Map();
  const api = {
    async storageGet({key}) {return values.get(key) ?? null;},
    async storageSet({key,value}) {values.set(key,value);}
  };
  const old = JSON.stringify({schema:1, settings:{show_stats:true}});
  const legacy = {getItem: () => old, removeItem() {throw Error('unavailable');}};
  const migrated = await openStore(api, assert.fail, legacy);
  assert.equal(migrated.getItem('voxweb.settings.v1'), old);
  values.delete('voxweb.snapshot.v1');
  const cleared = await openStore(api, assert.fail, legacy);
  assert.equal(cleared.getItem('voxweb.settings.v1'), null);
});

test('read failures and invalid snapshots do not overwrite progress', async () => {
  for (const raw of ['null', '[]', '{"bad":0}', '{']) {
    let writes = 0;
    await assert.rejects(openStore({
      async storageGet() {return raw;},
      async storageSet() {writes++;}
    }, assert.fail));
    assert.equal(writes, 0);
  }
});

test('over-quota writes are rejected before calling the host', async () => {
  let calls = 0;
  const warnings = [];
  const store = await openStore({
    async storageGet({key}) {return key.includes('migrated') ? '1' : null;},
    async storageSet() {calls++;}
  }, message => warnings.push(message));
  await assert.rejects(store.setItem('voxweb.settings.v1', 'x'.repeat(5242880)),
    {name:'QuotaExceededError'});
  assert.equal(calls, 0);
  assert.match(warnings[0], /5 MiB/);
  assert.equal(store.getItem('voxweb.settings.v1'), null);
});
