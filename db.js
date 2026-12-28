// Pembungkus kecil IndexedDB. songs = info lagu, files = file audionya, playlists = playlist.
const opening = new Promise((resolve, reject) => {
  const req = indexedDB.open('musik', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('songs', { keyPath: 'id' });
    req.result.createObjectStore('files');
    req.result.createObjectStore('playlists', { keyPath: 'id' });
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Menjalankan fn dalam satu transaksi; selesai setelah datanya benar-benar tersimpan.
async function tx(stores, mode, fn) {
  const db = await opening;
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => resolve(req?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

export const all = store => tx([store], 'readonly', t => t.objectStore(store).getAll());
export const get = (store, key) => tx([store], 'readonly', t => t.objectStore(store).get(key));
export const put = (store, value) => tx([store], 'readwrite', t => t.objectStore(store).put(value));
export const del = (store, key) => tx([store], 'readwrite', t => t.objectStore(store).delete(key));

export const addSong = (song, file) => tx(['songs', 'files'], 'readwrite', t => {
  t.objectStore('files').put(file, song.id);
  return t.objectStore('songs').put(song);
});
export const removeSong = id => tx(['songs', 'files'], 'readwrite', t => {
  t.objectStore('files').delete(id);
  return t.objectStore('songs').delete(id);
});
