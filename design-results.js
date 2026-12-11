/* Reuse verified results by complete request, independently of random seeds. */
(() => {
  const memory = new Map(), pending = new Map();
  let forceNext = false;
  const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
  async function identity(request) {
    const bytes = new TextEncoder().encode(JSON.stringify(stable(request)));
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return 'design-v1:' + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  window.JWLDesignResults = {
    newVersion() { forceNext = true; },
    async get(request, generate) {
      const fresh = forceNext; forceNext = false;
      const key = await identity(request);
      const workKey = key;
      const reuse = async () => {
        if (!fresh && memory.has(workKey)) {
          const saved = memory.get(workKey);
          if (saved.message) _flagGenerationVerificationWarning(saved.message);
          return URL.createObjectURL(saved.blob);
        }
        if (!fresh) {
          try {
            const saved = await window.JWLStylePreviewCache.read(key);
            if (saved?.blob instanceof Blob) {
              memory.set(workKey, saved);
              if (saved.message) _flagGenerationVerificationWarning(saved.message);
              return URL.createObjectURL(saved.blob);
            }
          } catch (_) {}
        }
        const url = await generate();
        if (!url) return null;
        try {
          const blob = await (await fetch(url)).blob();
          const message = window._generationVerificationWarning || '';
          memory.set(workKey, { blob, message });
          try { await window.JWLStylePreviewCache.write(key, blob, message); } catch (_) {}
        } catch (_) {}
        return url;
      };
      // Return separate object URLs to callers so revocation cannot break another result.
      if (pending.has(workKey)) {
        await pending.get(workKey);
        const saved = memory.get(workKey);
        return saved ? URL.createObjectURL(saved.blob) : null;
      }
      const cache = window.JWLStylePreviewCache;
      const task = cache?.withLock ? cache.withLock(workKey, reuse) : reuse(); pending.set(workKey, task);
      try { return await task; } finally { pending.delete(workKey); }
    }
  };
})();
