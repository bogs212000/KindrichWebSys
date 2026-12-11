/* Low-risk navigation performance layer for the existing renderers. */
(function () {
  'use strict';
  if (typeof render !== 'function' || typeof page === 'undefined') return;

  const content = document.getElementById('content');
  const nav = document.getElementById('nav');
  if (!content || !nav) return;

  let revision = 0;
  let currentRoute = '';
  let renderDepth = 0;
  let cacheUser = '';
  const totalsCache = new Map();
  const routeKey = () => [
    page,
    projectId == null ? '' : String(projectId),
    tab || '',
    company || '',
    tableExpanded ? 'expanded' : 'compact'
  ].join('|');

  const invalidate = reason => {
    revision += 1;
    totalsCache.clear();
    if (reason && performance.mark) {
      performance.mark('kindrich-data-invalidated');
    }
  };
  window.kindrichInvalidateRenderCache = invalidate;

  // Summary calculations are pure for a confirmed workspace revision. Reuse
  // them across the many cards, wrappers, and table decorators that inspect
  // the same project during one render pass. Any save or Firebase snapshot
  // invalidates this cache above.
  if (typeof totals === 'function') {
    const baseTotals = totals;
    totals = function (projectRecord) {
      const id = String(projectRecord?.id ?? '');
      const key = revision + ':' + id;
      if (totalsCache.has(key)) return totalsCache.get(key);
      const value = baseTotals.apply(this, arguments);
      totalsCache.set(key, value);
      return value;
    };
  }

  // A local save changes the visible confirmed/local state. Invalidate before
  // the existing save pipeline so its acknowledgement render cannot restore
  // a view from before the edit.
  if (typeof save === 'function') {
    const baseSave = save;
    save = function () {
      invalidate('local-save');
      return baseSave.apply(this, arguments);
    };
  }

  if (typeof applyFirebaseWorkspace === 'function') {
    const baseApply = applyFirebaseWorkspace;
    applyFirebaseWorkspace = function () {
      invalidate('firebase-snapshot');
      return baseApply.apply(this, arguments);
    };
  }

  function measure(route, started) {
    const duration = performance.now() - started;
    if (performance.measure) {
      const name = 'kindrich-render-' + Math.round(started * 1000);
      try { performance.measure(name, {start: started, duration}); } catch (_) {}
    }
    window.kindrichPerformance = window.kindrichPerformance || {};
    window.kindrichPerformance.lastRender = {route, durationMs: Number(duration.toFixed(2)), cached: false};
  }

  const baseRender = render;
  render = function () {
    const activeUser = String(db?.activeUser || '');
    if (activeUser !== cacheUser) {
      cacheUser = activeUser;
    }
    const nextRoute = routeKey();
    const started = performance.now();
    renderDepth += 1;
    try {
      const result = baseRender.apply(this, arguments);
      currentRoute = nextRoute;
      measure(nextRoute, started);
      return result;
    } finally {
      renderDepth -= 1;
    }
  };

  document.addEventListener('click', event => {
    const button = event.target.closest?.('#nav [data-nav]');
    if (!button || !performance.mark) return;
    performance.mark('kindrich-navigation-click');
    requestAnimationFrame(() => {
      try { performance.measure('kindrich-navigation-feedback', 'kindrich-navigation-click'); } catch (_) {}
    });
  }, true);

  window.kindrichPerformanceReport = () => ({
    currentRoute,
    revision,
    cachedRoutes: undefined,
    lastRender: window.kindrichPerformance?.lastRender || null,
    renderMeasures: performance.getEntriesByType('measure')
      .filter(entry => entry.name.startsWith('kindrich-'))
      .slice(-40)
      .map(entry => ({name: entry.name, durationMs: Number(entry.duration.toFixed(2))}))
  });
})();
