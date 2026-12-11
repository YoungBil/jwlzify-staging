/* Browser-local preview storage; contains no credentials or order data. */
(() => {
  'use strict';
  let database;
  function open() {
    if (!database) database = new Promise((resolve, reject) => {
      const request = indexedDB.open('jwl-style-previews', 1);
      const timeout = setTimeout(() => reject(new Error('Preview storage unavailable')), 3000);
      request.onupgradeneeded = () => request.result.createObjectStore('previews', { keyPath: 'key' });
      request.onsuccess = () => { clearTimeout(timeout); resolve(request.result); };
      request.onerror = () => { clearTimeout(timeout); reject(request.error); };
      request.onblocked = () => { clearTimeout(timeout); reject(new Error('Preview storage blocked')); };
    });
    return database;
  }
  async function transaction(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('previews', mode);
      const request = action(tx.objectStore('previews'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('Preview storage unavailable'));
    });
  }
  window.JWLStylePreviewCache = {
    withLock(key, work, signal) {
      const locks = globalThis.navigator?.locks;
      return locks ? locks.request('jwl-generation:' + key, signal ? { signal } : {}, work) : work();
    },
    async fingerprint(source) {
      const response = await fetch(source);
      if (!response.ok) throw new Error('Design reference unavailable');
      const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    },
    read(key) { return transaction('readonly', store => store.get(key)); },
    write(key, blob, message) { return transaction('readwrite', store => store.put({ key, blob, message })); }
  };
})();
