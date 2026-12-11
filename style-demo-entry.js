/* Local-only styling demo. No generation, quote or order is submitted. */
(() => {
  const query = new URLSearchParams(location.search);
  if (query.get('styleDemo') !== '1' || !['localhost', '127.0.0.1'].includes(location.hostname)) return;
  document.addEventListener('DOMContentLoaded', () => {
    LAB.type = 'ring';
    LAB.material = '14ctgold';
    LAB.prompt = 'Demo jewellery design for exploring Style My Design';
    LAB.imageUrl = new URL('images/collections/ring-01.jpg', location.href).href;
    goStep(4);
    document.getElementById('styleDesignInfo').textContent = 'Demo ring ? sample image';
    document.getElementById('styleStatus').textContent = 'Demo image loaded. Choose a presentation, then create a styling preview.';
  });
})();
