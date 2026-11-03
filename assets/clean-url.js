/* Clean URLs: show /page instead of /page.html in the address bar
   (GitHub Pages serves both). Keeps ?query and #hash, no reload. */
(function () {
  try {
    var p = location.pathname, n = p;
    if (/\/index\.html$/.test(p)) n = p.replace(/index\.html$/, '');
    else if (/\.html$/.test(p)) n = p.replace(/\.html$/, '');
    if (n !== p) history.replaceState(history.state, '', n + location.search + location.hash);
  } catch (e) {}
})();
