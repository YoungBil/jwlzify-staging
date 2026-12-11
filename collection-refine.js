/* Refine catalogue photos directly, without replacing them with blank-form defaults. */
function _collectionRefineChangesSpecs(text) {
  return /\b(add|remove|delete|replace|change|increase|decrease|larger|smaller|bigger|resize|double|triple|more|less|fewer|extra|thicker|thinner|wider|narrower|make|turn|use|set|only)\b/i.test(text) &&
    /stone|diamond|gem|carat|\bct\b|size|metal|gold|silver|moissanite|band|length|width|setting|prong|halo|shank|link/i.test(text);
}

function _collectionRefineMainImageReady() {
  LAB.collectionRefineNeedsSpecs = false;
  LAB.collectionSpec = null;
  document.getElementById('collectionRefineNotice')?.remove();
}

function _collectionRefineExpectation(piece, instruction) {
  const changesSpecs = _collectionRefineChangesSpecs(instruction);
  const count = Number(piece.stoneCount);
  const perPiece = piece.type === 'earrings' ? count / 2 : count;
  const expected = { type: piece.type, metalColor: _expectedMetalColor(LAB.material) };
  if (piece.form) expected.form = piece.form;
  if (!changesSpecs && Number.isInteger(perPiece) && perPiece >= 1 && perPiece <= 7) expected.stones = perPiece;
  // Mixed centre/halo/pave collections have no single selected cut or equal-size promise.
  // Only catalogue-provided facts are verified; never use the empty form's Round/one-stone defaults.
  if (!changesSpecs && piece.stoneShape) expected.stoneShape = piece.stoneShape;
  if (piece.placement === 'stations' || /\bstation\b/i.test(piece.style || '')) {
    expected.placement = 'stations';
    if (Number.isInteger(piece.plainLinksBetweenStones)) expected.plainLinksBetweenStones = piece.plainLinksBetweenStones;
  }
  return expected;
}

function _showCollectionRefineNotice(message, needsSpecs = false) {
  let note = document.getElementById('collectionRefineNotice');
  if (!note) {
    note = document.createElement('div');
    note.id = 'collectionRefineNotice'; note.setAttribute('role', 'status');
    note.style.cssText = 'padding:12px 0;font-family:Inter,sans-serif;font-size:13px;line-height:1.6;color:#3c6474;';
    document.getElementById('post-gen-ui').append(note);
  }
  note.replaceChildren(document.createTextNode(message));
  if (needsSpecs) {
    const button = document.createElement('button');
    button.type = 'button'; button.textContent = 'Update specifications';
    button.className = 'btn-outline'; button.style.marginLeft = '8px';
    button.onclick = () => goStep(2);
    note.append(button);
  }
}

async function _refineCollectionDesign(instruction, versionOf = null) {
  const piece = versionOf?.piece || _activeCollectionSpec();
  if (!piece || !LAB.imageUrl || isGenerating || _angleBusy) return;
  const currentImage = LAB.imageUrl;
  const source = versionOf?.source || currentImage;
  isGenerating = true;
  const thisGen = ++generationId;
  window._lastIsTweak = true;
  const image = document.getElementById('refineImg');
  setGenLoading(true);
  if (image) image.style.filter = 'blur(8px) brightness(0.85)';
  _showCollectionRefineNotice('Applying your changes to this design…');
  const prompt = 'Edit the supplied original ' + piece.type + ' photograph. ' +
    'The supplied image is the authoritative reference for the jewellery design, existing stones, cuts, arrangement, proportions and setting. ' +
    'Use the selected material: ' + matLabel(LAB.material) + '. ' +
    'Apply this customer-requested edit exactly, including any requested stone additions or removals: ' + instruction + '. ' +
    'Preserve all other design details and stone colours. Keep the same jewellery type and a clean product-photography presentation. ' +
    'This is an edit of the supplied piece, not a new design from a generic preset. No text or watermarks.';
  const expected = _collectionRefineExpectation(piece, instruction);
  try {
    const url = await _enqueueGen(() => _generateVerified(prompt, source, expected, 1,
      Math.floor(Math.random() * 2147483647)));
    if (thisGen !== generationId || LAB.imageUrl !== currentImage) {
      if (url) URL.revokeObjectURL(url);
      return;
    }
    if (!url) {
      _showCollectionRefineNotice(_generationUserMessage());
      return;
    }
    const description = (piece.prompt || piece.name || '') + '. Requested edit: ' + instruction;
    LAB.imageUrl = url;
    LAB.prompt = description;
    LAB.quote = null;
    LAB.ringAngles = null;
    LAB.braceletAngles = null;
    LAB.collectionSpec = { ...piece, imageUrl: url, prompt: description };
    LAB.collectionRefineVersion = { source, piece, instruction };
    LAB.collectionRefineNeedsSpecs = !!LAB.collectionRefineNeedsSpecs || _collectionRefineChangesSpecs(instruction);
    lastGeneratedImage = null;
    bgRemovalCache.clear();
    showRefineStep();
    showPostGenUI();
    window._lastFullPrompt = description;
    _setQuoteOrderReady(false);
    _showCollectionRefineNotice(LAB.collectionRefineNeedsSpecs
      ? 'Your refined preview is ready. Update the specifications to match changes to stones, size or construction before requesting a new quote.'
      : 'Your refined preview is ready.', LAB.collectionRefineNeedsSpecs);
  } catch (error) {
    console.error('[Collections] refinement failed:', error?.message || 'request failed');
    _showCollectionRefineNotice('The design could not be refined. Please try again.');
  } finally {
    if (image) image.style.filter = 'none';
    if (thisGen === generationId) setGenLoading(false);
  }
}
