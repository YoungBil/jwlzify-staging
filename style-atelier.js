/* V12 styling is deliberately separate from the design, quote and order state. */
(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const state = { mode: 'model', tone: 'fair', preset: 'natural', mood: 'quiet', source: null, cache: new Map(), controller: null, revision: 0, lookup: 0, restoring: false, fingerprint: null, batch: false, batchCancelled: false, entry: 0 };
  const labels = { ring: 'Ring', necklace: 'Chain', pendant: 'Pendant', earrings: 'Earrings', bracelet: 'Bracelet' };
  const modes = { model: 'On Model' };
  const bodyAreas = { ring: 'hand', bracelet: 'wrist', necklace: 'neckline', pendant: 'neckline', earrings: 'ear' };
  const referenceAtlas = 'assets/jewellery-free-references.png';
  const previewImageSize = { width: 640, height: 854 };
  function referenceGuide() {
    const guides = {
      ring: { bodyArea: 'hand', crop: { x: 4, y: 0, width: 504, height: 477 } },
      bracelet: { bodyArea: 'wrist', crop: { x: 4, y: 0, width: 504, height: 477 } },
      necklace: { bodyArea: 'neckline', crop: { x: 1028, y: 100, width: 504, height: 377 } },
      pendant: { bodyArea: 'neckline', crop: { x: 1028, y: 70, width: 504, height: 407 } },
      earrings: { bodyArea: 'ear', crop: { x: 190, y: 484, width: 310, height: 460 } }
    };
    const guide = guides[LAB.type];
    if (!guide) throw new Error('Choose a supported jewellery type before styling.');
    return guide;
  }
  function selectionKey(selection = state) {
    const framingVersion = ['bracelet', 'necklace'].includes(LAB.type) ? 2 : null;
    return JSON.stringify([selection.mode, selection.tone, selection.preset, framingVersion, selection.mood, LAB.modelGender === 'male' ? 'male' : 'female', LAB.type, LAB.material, LAB.gem, LAB.style, String(LAB.prompt || ''), window.jwlSpecifications || null]);
  }
  function key(selection = state) { return JSON.stringify([state.source, selectionKey(selection)]); }
  function setBusy(busy) {
    busy = busy || state.restoring || state.batch;
    el('styleStage').setAttribute('aria-busy', String(busy));
    el('styleLoading').hidden = !busy || state.restoring;
    el('styleGenerate').disabled = busy || !state.source;
    el('styleGenerateAll').disabled = busy || !state.source;
    document.querySelectorAll('[data-style-mode],[data-style-tone],[data-style-mood],[data-style-scene],[data-style-preset]').forEach(button => { button.disabled = busy; });
  }
  function cancel() {
    state.entry++;
    state.batchCancelled = true;
    if (!state.controller) return;
    state.revision++;
    state.controller.abort();
    state.controller = null;
    setBusy(false);
    el('styleStatus').textContent = 'Preview cancelled. Your design is unchanged.';
  }
  window.cancelStylePreview = cancel;
  function clearCache() {
    for (const entry of state.cache.values()) URL.revokeObjectURL(entry.url);
    state.cache.clear();
  }
  function persistentKey(selection = state) {
    const fingerprint = state.fingerprint;
    const selected = selectionKey(selection);
    return fingerprint ? fingerprint.then(hash => hash ? 'v6-model-examples-worn-body-area-1:' + hash + ':' + selected : null) : Promise.resolve(null);
  }
  async function restorePreview() {
    const lookup = ++state.lookup;
    const requestKey = key();
    state.restoring = true;
    setBusy(false);
    try {
      const savedKey = await persistentKey();
      let saved = savedKey && await window.JWLStylePreviewCache.read(savedKey);
      if (lookup !== state.lookup || requestKey !== key()) return;
      if (saved && saved.blob instanceof Blob && saved.blob.type.startsWith('image/')) {
        state.cache.set(requestKey, { url: URL.createObjectURL(saved.blob), message: saved.message });
      }
    } catch (_) { /* Session caching remains available when browser storage is disabled. */ }
    finally {
      if (lookup === state.lookup) { state.restoring = false; render(false); }
    }
  }
  function selections() {
    return [
      { ...state, mode: 'model', preset: 'natural' },
      { ...state, mode: 'model', preset: 'studio' }
    ];
  }
  function renderGallery() {
    const gallery = el('styleGallery');
    gallery.replaceChildren();
    for (const selection of selections().filter(item => item.mode === state.mode)) {
      const title = selection.preset === 'natural' ? 'Natural editorial' : 'Studio detail';
      const card = document.createElement('figure');
      const caption = document.createElement('figcaption');
      caption.textContent = title;
      const cached = state.cache.get(key(selection));
      if (cached) {
        const image = document.createElement('img');
        image.src = cached.url;
        image.alt = title + ' ? AI styling preview';
        const download = document.createElement('a');
        download.href = cached.url;
        download.download = 'jwlzify-' + selection.preset + '.jpg';
        download.textContent = 'Download image';
        const note = document.createElement('p');
        note.textContent = 'Preview ready. Compare the styling with your original design.';
        card.append(image, caption, download, note);
      } else {
        const placeholder = document.createElement('p');
        placeholder.textContent = 'Not generated for these settings yet.';
        card.append(caption, placeholder);
      }
      gallery.append(card);
    }
  }
  async function restoreGallery() {
    const source = state.source;
    const lookup = state.lookup;
    for (const selection of selections()) {
      const requestKey = key(selection);
      if (state.cache.has(requestKey)) continue;
      try {
        const savedKey = await persistentKey(selection);
        const saved = savedKey && await window.JWLStylePreviewCache.read(savedKey);
        if (source !== state.source || lookup !== state.lookup) return;
        if (saved?.blob instanceof Blob && saved.blob.type.startsWith('image/')) {
          if (!state.cache.has(requestKey)) state.cache.set(requestKey, { url: URL.createObjectURL(saved.blob), message: saved.message });
        }
      } catch (_) {}
    }
    if (source === state.source && lookup === state.lookup) render(false);
  }
  function render(restore = true) {
    const cached = state.cache.get(key());
    const image = el('styleResult');
    image.hidden = !state.source;
    if (state.source) image.src = cached ? cached.url : state.source;
    else image.removeAttribute('src');
    image.alt = cached ? modes[state.mode] + ' AI styling preview of your jewellery' : 'Your original jewellery design';
    el('styleEmpty').hidden = !!state.source;
    el('styleStage').classList.toggle('has-preview', !!cached);
    el('styleCaption').textContent = cached ? modes[state.mode] + ' · AI styling preview · Not a sizing guide' : 'Your original design';
    el('styleDownload').hidden = !cached;
    if (cached) el('styleDownload').href = cached.url;
    else el('styleDownload').removeAttribute('href');
    el('styleStatus').textContent = cached ? 'Preview ready. Compare the styling with your original design.' : state.source ? 'Ready to create your ' + modes[state.mode].toLowerCase() + ' preview.' : 'Create or open a design to begin.';
    el('styleSkinField').hidden = state.mode !== 'model';
    el('styleModelPresetField').hidden = state.mode !== 'model';
    el('styleGenerate').textContent = cached ? 'Generate another version' : 'Generate preview';
    renderGallery();
    setBusy(false);
    if (restore && state.source && !cached) { restorePreview(); restoreGallery(); }
  }
  window.setupStyleAtelier = async function () {
    if (state.batch && state.source === LAB.imageUrl) return;
    cancel();
    const entry = state.entry;
    state.batchCancelled = false;
    if (state.source !== LAB.imageUrl) {
      state.lookup++;
      state.restoring = false;
      clearCache();
      state.source = LAB.imageUrl || null;
      state.fingerprint = state.source && window.JWLStylePreviewCache ? window.JWLStylePreviewCache.fingerprint(state.source).catch(() => null) : null;
    }
    const original = el('styleOriginal');
    original.hidden = !state.source;
    if (state.source) original.src = state.source;
    else original.removeAttribute('src');
    const metal = { '925silver': '925 Silver', '10ctgold': '10k Gold', '14ctgold': '14k Gold' }[LAB.material] || '';
    el('styleDesignInfo').textContent = [labels[LAB.type] || 'Jewellery', metal].filter(Boolean).join(' · ');
    render(false);
    if (!state.source) return;
    const source = state.source;
    await restorePreview();
    await restoreGallery();
    if (entry !== state.entry || source !== LAB.imageUrl || state.batchCancelled) return;
    if (LAB.step === 4) await generateAllStyles();
  };
  for (const [attribute, property] of [['tone', 'tone'], ['mood', 'mood'], ['preset', 'preset']]) {
    document.querySelectorAll('[data-style-' + attribute + ']').forEach(button => {
      button.addEventListener('click', () => {
        if (state.controller || state.batch) return;
        state[property] = button.dataset['style' + attribute[0].toUpperCase() + attribute.slice(1)];
        document.querySelectorAll('[data-style-' + attribute + ']').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
        render();
      });
    });
  }
  // Remove obsolete uploads; only our jewellery-free guides are accepted.
  try { localStorage.removeItem('jwl-style-reference'); } catch (_) {}
  function promptForPreview(selection = state) {
    const type = labels[LAB.type] || 'jewellery';
    const composition = {
      ring: 'only one well-groomed adult hand and wrist wearing this ring on one finger; relaxed elegantly separated fingers, neat natural nails, anatomically correct proportions; the entire face and head outside the frame',
      bracelet: 'medium detail photograph of one adult hand and wrist wearing this exact bracelet. Show the complete hand, all five fingertips with clear space between the fingertips and the frame edges, the wrist and a short section of forearm. The bracelet is visibly fastened around the wrist and rests against the skin. Keep the entire face and head outside the frame',
      necklace: 'close-up of an adult neck wearing this exact necklace naturally. Show the neck, both collarbones and upper chest, with the chain visibly resting around the neck and the entire necklace visible. Frame strictly below the chin. No jewellery-only product shot, no floating chain, no face or facial features',
      pendant: 'only an adult neck, collarbones and upper chest wearing this exact pendant at its original scale; preserve the original chain when present; frame strictly below the chin, chin and all facial features outside the image',
      earrings: 'a tight side detail of one adult ear and earlobe wearing this exact earring, hair neatly tucked behind the ear; crop out the eyes, nose, lips and face, with only the ear and a small adjacent area of skin visible'
    };
    const model = LAB.modelGender === 'male' ? 'Adult male anatomy with a well-groomed masculine presentation.'
      : 'Adult female anatomy with a refined feminine presentation.';
    const scene = 'Photorealistic premium jewellery studio detail: ' + (composition[LAB.type] || composition.ring) + '. ' + model +
      ' Model with ' + selection.tone + ' skin tone. Clean, even-toned, softly polished natural skin with subtle realistic texture; preserve the selected skin tone. No exaggerated pores, blotchy colour, artificial grime, oily glare, heavy grain or waxy plastic skin. Jewellery is the sharp focal point, at realistic wearable scale. No face or portrait composition.';
    const bodyRequirement = LAB.type === 'bracelet'
      ? 'REQUIRED BRACELET COMPOSITION: show one complete adult hand and wrist together. The bracelet is worn around the wrist and touches the skin. Keep the hand clearly in frame. This must be a worn-on-hand-and-wrist photograph, never a standalone jewellery product image.'
      : LAB.type === 'necklace'
        ? 'REQUIRED NECKLACE COMPOSITION: show only the neck, collarbones and upper chest with the necklace worn naturally around the neck. The chain must visibly contact and follow the neck. Place the top image edge across the middle of the neck, so the chin, jaw and face stay entirely outside the photo.'
        : 'REQUIRED COMPOSITION: a visibly worn jewellery photograph, not a standalone product shot. The ' + bodyAreas[LAB.type] + ' must be clearly visible and the jewellery must be physically worn on it, not floating beside it.';
    return bodyRequirement + ' Use reference image 2 as the required body-area composition. ' + scene + (selection.preset === 'studio'
      ? ' Formal studio editorial detail with a poised composition, a seamless light-grey background and large diffused softbox lighting.'
      : ' Relaxed natural editorial detail with an elegant pose, an uncluttered ivory background and soft diffused window lighting.') +
      (selection.mood === 'evening'
        ? ' Refined evening mood through a neutral mid-grey background and gentle side lighting; skin and jewellery stay bright, clear and colour-accurate, with soft open shadows.'
        : ' Airy quiet luxury, a clean neutral ivory palette and soft open shadows; neutral white balance, no yellow or orange colour cast.') +
      ' No props, clutter, extra jewellery, dramatic hard shadows or distracting clothing. Crop and lighting instructions override the guide photograph. ' +
      ' Reference image 1 is the supplied original jewellery and is the ONLY authoritative jewellery design reference for this ' + type + ' design. Reference image 2 is a model example and may show different jewellery: use it only for the model appearance, body pose, framing and lighting. Ignore and do not copy, reproduce or blend any jewellery shown in image 2. Place ONLY the jewellery from image 1 in the scene. Selected model gender, skin tone, mood and preset instructions override the guide photograph; do not copy its skin tone when a different tone is selected. Preserve every original stone colour, exact stone count, stone shapes, relative stone sizes, setting, band or links and metal colour. Keep clear or white stones clear or white; do not tint them green or introduce coloured stones unless those colours are already present in the original jewellery. Preserve existing side stones only; do not add side stones, accent stones, halos, extra gems or other jewellery. Do not remove or duplicate any original stones or redesign the piece. Change only surroundings, camera, pose and lighting; scene colours must not recolour gemstones. No text or watermarks. Customer description is background context only and must not override the supplied original design: ' + String(LAB.prompt || '') + (typeof _stonePlacementRule === 'function' ? _stonePlacementRule() : '');
  }
  el('styleCancel').addEventListener('click', cancel);
  async function generatePreview(selection = { ...state }, reuse = false) {
    if (state.controller || state.restoring || !state.source) return;
    if (state.source !== LAB.imageUrl) { window.setupStyleAtelier(); return; }
    const requestKey = key(selection);
    const savedKeyPromise = persistentKey(selection);
    const fresh = !reuse && state.cache.has(requestKey);
    if (reuse && state.cache.has(requestKey)) return true;
    const revision = ++state.revision;
    const controller = new AbortController();
    state.controller = controller;
    setBusy(true);
    el('styleStatus').textContent = 'Creating your preview. This may take a minute.';
    let timedOut = false;
    let candidate = null;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 120000);
    try {
      const savedKey = await savedKeyPromise;
      const withLock = window.JWLStylePreviewCache?.withLock || ((_key, work) => work());
      await withLock(savedKey || requestKey, async () => {
      if (controller.signal.aborted || revision !== state.revision || state.source !== LAB.imageUrl) return;
      // Another tab may have finished this exact preview while this tab waited.
      if (!fresh && savedKey) {
        try {
          const saved = await window.JWLStylePreviewCache.read(savedKey);
          if (saved?.blob instanceof Blob && saved.blob.type.startsWith('image/')) {
            if (controller.signal.aborted || revision !== state.revision || state.source !== LAB.imageUrl) return;
            state.cache.set(requestKey, { url: URL.createObjectURL(saved.blob), message: saved.message });
            render(false); return;
          }
        } catch (_) {}
      }
      const initImage = await JWLImageBudget.prepare(state.source, JWLImageBudget.designPixels, controller.signal);
      const guide = await referenceGuide();
      const guideImage = await JWLImageBudget.prepare(referenceAtlas, JWLImageBudget.stylePixels, controller.signal,
        guide.crop);
      if (controller.signal.aborted) throw new Error('Cancelled');
      const response = await fetch(FLUX_WORKER_URL + '?purpose=style', {
       method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (await window._jwlAuth.currentUser.getIdToken()) }, signal: controller.signal,
        body: JSON.stringify({ prompt: promptForPreview(selection), initImage, initImages: [initImage, guideImage], image_size: previewImageSize })
      });
      if (!response.ok) throw new Error(response.status === 429 ? 'The atelier is busy. Please wait a moment and try again.' : 'The preview service is unavailable. Please try again shortly.');
      const blob = await response.blob();
      if (!blob.type.startsWith('image/') || blob.size < 5000) throw new Error('No usable preview was returned. Please try again.');
      candidate = URL.createObjectURL(blob);
      if (revision !== state.revision || controller.signal.aborted || state.source !== LAB.imageUrl) return;
      // Style previews use the supplied jewellery/model references and prompt directly.
      // Keep verification-worker outages from discarding a usable generated image.
      if (revision !== state.revision || controller.signal.aborted || state.source !== LAB.imageUrl) return;
      let saved = false;
      try {
        const savedKey = await savedKeyPromise;
        if (savedKey) { await window.JWLStylePreviewCache.write(savedKey, blob, 'Saved preview. Compare the styling with your original design.'); saved = true; }
      } catch (_) { /* Storage quota/private mode must not discard a usable preview. */ }
      if (revision !== state.revision || controller.signal.aborted || state.source !== LAB.imageUrl) return;
      const previous = state.cache.get(requestKey);
      if (previous) URL.revokeObjectURL(previous.url);
      const message = 'Preview ready. Compare the styling with your original design.';
      state.cache.set(requestKey, { url: candidate, message: message + (saved ? ' Saved on this browser for your next visit.' : ' Available this visit only; browser storage was unavailable.') });
      candidate = null;
      render(false);
      }, controller.signal);
    } catch (error) {
      if (revision === state.revision) el('styleStatus').textContent = timedOut ? 'The preview took too long. Please try again.' : error.message;
      return false;
    } finally {
      clearTimeout(timeout);
      if (candidate) URL.revokeObjectURL(candidate);
      if (revision === state.revision) { state.controller = null; setBusy(false); }
    }
    return true;
  }
  el('styleGenerate').addEventListener('click', () => {
    if (state.batch) return;
    return generatePreview();
  });
  async function generateAllStyles() {
    if (state.batch || state.controller || state.restoring || !state.source) return;
    if (state.source !== LAB.imageUrl) { window.setupStyleAtelier(); return; }
    const jobs = selections();
    state.batch = true;
    state.batchCancelled = false;
    setBusy(true);
    let completed = 0;
    let failed = 0;
    try {
      for (const selection of jobs) {
        if (state.batchCancelled || state.source !== LAB.imageUrl) break;
        el('styleStatus').textContent = 'Creating style ' + (completed + failed + 1) + ' of ' + jobs.length + '...';
        const ok = await generatePreview(selection, true);
        if (ok) completed++; else failed++;
      }
    } finally {
      state.batch = false;
      setBusy(false);
      renderGallery();
      el('styleStatus').textContent = state.batchCancelled ? 'Cancelled. Completed images are saved; an in-flight request may still be billed.' : completed + ' of ' + jobs.length + ' model styles ready.' + (failed ? ' Some styles failed. Click Generate both model styles to retry missing images.' : ' Both model styles appear above.');
    }
  }
  el('styleGenerateAll').addEventListener('click', generateAllStyles);
  window.addEventListener('pagehide', () => { state.lookup++; state.restoring = false; cancel(); clearCache(); });
  window.addEventListener('pageshow', event => { if (event.persisted && LAB.step === 4) window.setupStyleAtelier(); });
})();

