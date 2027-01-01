// Runs before the app: start screen, data that stays, start without internet.
(function () {
  window.addEventListener('flutter-first-frame', function () {
    var splash = document.getElementById('splash');
    if (splash) splash.remove();
  });

  // The user's data lives in the browser. Ask not to have it cleared when the
  // device runs out of space.
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(function () {});
  }

  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('flutter-first-frame', function () {
    navigator.serviceWorker.register('tsepi_sw.js').then(function () {
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      var files = performance.getEntriesByType('resource').map(function (e) {
        return e.name;
      });
      files.push(document.baseURI, new URL('manifest.json', document.baseURI).href);
      reg.active.postMessage({ format: 2, files: files });
    }).catch(function () {});
  });
})();
