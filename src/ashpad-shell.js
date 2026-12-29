// ashPad shell: glue for the title bar, docked menu (categories + scroll arrows),
// settings categories and small animations. Kept separate so ashpad.js stays unchanged. Loaded before ashpad.js.
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const body = document.body;

  // Explorer state -> body class (the CSS moves the menu and tabs to match).
  const ex = $('explorer');
  if (ex) {
    const sync = () => body.classList.toggle('ex-open', !ex.hidden);
    sync();
    new MutationObserver(sync).observe(ex, { attributes: true, attributeFilter: ['hidden'] });
  }

  // Settings: one category at a time. Back to General when closed, so the
  // Theme box (focused by ashpad.js on open) is always visible.
  const settings = $('settings');
  if (settings) {
    const cats = [...settings.querySelectorAll('.set-cat')];
    const pages = [...settings.querySelectorAll('.set-page')];
    const show = name => {
      cats.forEach(c => {
        const on = c.dataset.cat === name;
        c.classList.toggle('active', on);
        if (on) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
      });
      pages.forEach(p => { p.hidden = p.dataset.page !== name; });
    };
    cats.forEach(c => c.addEventListener('click', () => show(c.dataset.cat)));
    new MutationObserver(() => { if (settings.hidden) setTimeout(() => settings.hidden && show('general'), 200); })
      .observe(settings, { attributes: true, attributeFilter: ['hidden'] });
  }

  // ---------- Menu: categories with submenus + Mac-style scroll arrows ----------
  const menu = $('menu');
  if (menu) {
    const cats = [...menu.querySelectorAll('.m-cat')];
    const subs = new Map([...menu.querySelectorAll('.m-sub')].map(p => [p.dataset.panel, p]));
    const panels = [menu, ...subs.values()];
    const scrollOf = p => p.querySelector(':scope > .m-scroll');

    // Arrows appear only when a list doesn't fit; hovering one scrolls smoothly.
    const syncArrows = p => {
      const sc = scrollOf(p);
      p.classList.toggle('can-up', sc.scrollTop > 0);
      p.classList.toggle('can-down', sc.scrollTop + sc.clientHeight < sc.scrollHeight - 1);
    };
    for (const p of panels) {
      const sc = scrollOf(p);
      sc.addEventListener('scroll', () => syncArrows(p), { passive: true });
      for (const a of p.querySelectorAll(':scope > .m-arrow')) {
        const dir = a.classList.contains('up') ? -1 : 1;
        let raf = 0;
        const step = () => { sc.scrollTop += dir * 5; raf = requestAnimationFrame(step); };
        const stop = () => { cancelAnimationFrame(raf); raf = 0; };
        a.addEventListener('pointerenter', () => { if (!raf) raf = requestAnimationFrame(step); });
        a.addEventListener('pointerleave', stop);
        a.addEventListener('pointerdown', e => { e.preventDefault(); sc.scrollBy({ top: dir * 60, behavior: 'smooth' }); });
        p.addEventListener('transitionend', () => { if (p.hidden) stop(); });
      }
    }

    let openCat = null, timer = 0;
    const closeSubs = () => {
      clearTimeout(timer);
      for (const c of cats) c.setAttribute('aria-expanded', 'false');
      for (const p of subs.values()) p.hidden = true;
      openCat = null;
    };
    const openSub = (cat, focusFirst = false) => {
      clearTimeout(timer);
      if (openCat !== cat) {
        closeSubs();
        const p = subs.get(cat.dataset.sub);
        if (!p) return;
        // Line the submenu up with its row, then keep it inside the window.
        const m = 8, mr = menu.getBoundingClientRect(), cr = cat.getBoundingClientRect();
        p.style.maxHeight = (innerHeight - 2 * m) + 'px';
        let top = cr.top - 6;
        const h = Math.min(p.scrollHeight, innerHeight - 2 * m);
        if (top + h > innerHeight - m) top = innerHeight - m - h;
        p.style.top = Math.round(Math.max(m, top) - mr.top) + 'px';
        scrollOf(p).scrollTop = 0;
        p.hidden = false;
        cat.setAttribute('aria-expanded', 'true');
        openCat = cat;
        syncArrows(p);
      }
      if (focusFirst) subs.get(cat.dataset.sub)?.querySelector('[data-cmd]')?.focus();
    };

    // Hover opens a category (short delay when switching, so diagonal moves don't flicker).
    menu.addEventListener('pointerover', e => {
      const row = e.target.closest?.('.m-scroll > button');
      if (!row || row.closest('.m-sub')) { clearTimeout(timer); return; }
      clearTimeout(timer);
      const go = () => (row.classList.contains('m-cat') ? openSub(row) : closeSubs());
      if (openCat && openCat !== row) timer = setTimeout(go, 140); else go();
    });
    menu.addEventListener('click', e => {
      const cat = e.target.closest?.('.m-cat');
      if (cat) { e.stopPropagation(); openSub(cat, e.detail === 0); }
    });

    // Keyboard: arrows move, Right opens a category, Left goes back.
    menu.addEventListener('keydown', e => {
      const panel = e.target.closest?.('.m-panel');
      if (!panel) return;
      const items = [...scrollOf(panel).querySelectorAll(':scope > button:not([disabled])')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = items.length, d = e.key === 'ArrowDown' ? 1 : -1;
        const next = items[i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n];
        next?.focus(); next?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowRight' && e.target.classList.contains('m-cat')) {
        e.preventDefault(); openSub(e.target, true);
      } else if (e.key === 'ArrowLeft' && panel.classList.contains('m-sub')) {
        e.preventDefault(); const c = openCat; closeSubs(); c?.focus();
      }
    });

    // Esc with a submenu open: close just the submenu (runs before ashpad.js closes everything).
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || !openCat) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const c = openCat; closeSubs(); c.focus();
    }, true);

    // On open: reset, size to the window, focus the first item. On close: fold submenus.
    new MutationObserver(() => {
      if (menu.hidden) { closeSubs(); return; }
      menu.style.maxHeight = (innerHeight - menu.getBoundingClientRect().top - 8) + 'px';
      scrollOf(menu).scrollTop = 0;
      syncArrows(menu);
    }).observe(menu, { attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('resize', () => {
      if (menu.hidden) return;
      closeSubs();
      menu.style.maxHeight = (innerHeight - menu.getBoundingClientRect().top - 8) + 'px';
      syncArrows(menu);
    });
  }

  // Esc closes the menu / settings.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const btn = $('menuBtn');
    if (btn?.getAttribute('aria-expanded') === 'true') { e.preventDefault(); btn.click(); btn.focus(); }
  });

  // Newly opened tabs slide in (tabs are re-rendered on every change, so only
  // ids not seen before get the animation; the first render is not animated).
  const tabs = $('tabs');
  if (tabs) {
    let seen = null;
    new MutationObserver(() => {
      const els = [...tabs.querySelectorAll('.tab')];
      if (seen) for (const el of els) if (!seen.has(el.dataset.id)) el.classList.add('tab-new');
      seen = new Set(els.map(el => el.dataset.id));
    }).observe(tabs, { childList: true });
  }

  // Many tabs (the list scrolls): give the + button its own space so tabs never slide under it.
  const bar = $('titlebar');
  if (tabs && bar) {
    const sync = () => bar.classList.toggle('tabs-overflow', tabs.scrollWidth > tabs.clientWidth + 1);
    new MutationObserver(sync).observe(tabs, { childList: true, subtree: true, characterData: true });
    try { new ResizeObserver(sync).observe(tabs); } catch { window.addEventListener('resize', sync); }
    sync();
  }

  // Show the window buttons in the browser test too, so it looks like the app.
  // They only do something in the desktop app.
  const ctl = $('winCtl');
  if (ctl) ctl.hidden = false;

  // Clicking a window or title-bar button must not leave it focused: otherwise its focus ring
  // shows again when the window comes back (Alt+Tab). Keyboard focus still works as normal.
  for (const el of [ctl, $('menuBtn'), $('newBtn')]) {
    el?.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  }

  // Double-click on the empty title-bar area belongs to the window (maximize),
  // not to "new file".
  document.addEventListener('dblclick', e => {
    if (e.target.closest?.('[data-tauri-drag-region]')) e.stopPropagation();
  }, true);
})();
