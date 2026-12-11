/* Limit provider pixels without changing the saved original design. No paid calls. */
(() => {
  'use strict';
  const prepared = new Map();
  const OUTPUT = Object.freeze({ width: 864, height: 1152 }); // 995,328 pixels
  function fit(width, height, maxPixels) {
    if (!(width > 0 && height > 0 && maxPixels > 0)) throw new Error('Invalid image dimensions.');
    const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)), 2048 / Math.max(width, height));
    return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
  }
  async function prepare(source, maxPixels, signal, region) {
    signal?.throwIfAborted();
    const key = maxPixels + ':' + JSON.stringify(region || null) + ':' + source;
    if (prepared.has(key)) return prepared.get(key);
    const input = /^[a-z\d+/=\s]+$/i.test(source) && source.length > 128
      ? 'data:image/png;base64,' + source : source;
    const response = await fetch(input, { signal });
    if (!response.ok) throw new Error('The design or style reference could not be loaded.');
    const blob = await response.blob();
    if (!blob.type.startsWith('image/')) throw new Error('The reference must be an image.');
    signal?.throwIfAborted();
    const bitmap = await createImageBitmap(blob);
    try {
      let crop = { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
      if (region) {
        const { x, y, width, height } = region;
        if (![x, y, width, height].every(Number.isInteger) || x < 0 || y < 0 || width < 1 || height < 1 ||
            x + width > bitmap.width || y + height > bitmap.height) throw new Error('Invalid reference region.');
        crop = { x, y, width, height };
      }
      const size = fit(crop.width, crop.height, maxPixels);
      const canvas = document.createElement('canvas');
      canvas.width = size.width; canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser could not prepare the reference.');
      context.fillStyle = '#fff'; context.fillRect(0, 0, size.width, size.height);
      context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, size.width, size.height);
      const data = canvas.toDataURL('image/jpeg', 0.92);
      if (!data.startsWith('data:image/jpeg')) throw new Error('The reference could not be prepared.');
      signal?.throwIfAborted();
      // Keep a small working set, rather than holding every design for the life of the page.
      if (prepared.size >= 8) prepared.delete(prepared.keys().next().value);
      prepared.set(key, data);
      return data;
    } finally { bitmap.close(); }
  }
  window.JWLImageBudget = Object.freeze({ output: OUTPUT, designPixels: 1000000, stylePixels: 500000, fit, prepare });
})();
