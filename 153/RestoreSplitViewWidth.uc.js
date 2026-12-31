// ==UserScript==
// @name         RestoreSplitViewWidth.uc.js
// @namespace    http://userchrome.js/
// @description  Save and restore Firefox Split View ratio per tab using SessionStore
// @include      main
// @author         Alice0775
// @compatibility  Firefox 153
// @version        2026/12/31
// ==UserScript==

(function () {
  'use strict';

  const STORE_KEY = 'customSplitViewRatio';
  const DEBUG = false;

  function log(...args) {
    if (DEBUG) {
      Services.console.logStringMessage('[RestoreSplitView] ' + args.join(' '));
    }
  }

  const SplitViewWidthRestorer = {
    _activeSplitter: null,
    _pendingRaf: new WeakMap(),

    init() {
      window.addEventListener('mousedown', this, true);
      window.addEventListener('mouseup', this, true);
      window.addEventListener('SSTabRestored', this, true);
      window.addEventListener('TabSplitViewDeactivate', this, true);
      window.addEventListener('unload', this, { once: true });

      if (gBrowser?.tabContainer) {
        gBrowser.tabContainer.addEventListener('TabSelect', this);
      }
    },

    uninit() {
      window.removeEventListener('mousedown', this, true);
      window.removeEventListener('mouseup', this, true);
      window.removeEventListener('SSTabRestored', this, true);
      window.removeEventListener('TabSplitViewDeactivate', this, true);
      if (gBrowser?.tabContainer) {
        gBrowser.tabContainer.removeEventListener('TabSelect', this);
      }
    },

    handleEvent(event) {
      log(event.type);
      switch (event.type) {
        case 'mousedown': {
          const splitter = event.target?.closest?.('.split-view-splitter');
          if (splitter) {
            this._activeSplitter = splitter;
          }
          break;
        }
        case 'mouseup':
          this.onDragEnd();
          break;
        case 'SSTabRestored':
        case 'TabSelect':
          this.restoreWidthForTab(event.target);
          break;
        case 'TabSplitViewDeactivate':
          this.onSplitViewDeactivate(event);
          break;
        case 'unload':
          this.uninit();
          break;
      }
    },

    onSplitViewDeactivate(event) {
      const tabs = event.detail?.tabs;
      if (!tabs) return;
      log(tabs.length);
      for (const tab of tabs) {
        if (!tab || !tab.isConnected) continue;

        const prevRaf = this._pendingRaf.get(tab);
        if (prevRaf) {
          cancelAnimationFrame(prevRaf);
          this._pendingRaf.delete(tab);
        }

        if (tab.parentNode.localName != "tab-split-view-wrapper") {
          try {
            SessionStore.deleteCustomTabValue(tab, STORE_KEY);
            log('deleted ratio for tab', tab.linkedPanel ?? '');
          } catch (e) {
            console.error('[RestoreSplitView] Failed to delete custom tab value:', e);
          }
        }
      }
    },

    onDragEnd() {
      const splitter = this._activeSplitter;
      this._activeSplitter = null;
      if (!splitter || !splitter.isConnected) return;

      const leftPane = splitter.previousElementSibling;
      const rightPane = splitter.nextElementSibling;
      if (!leftPane || !rightPane) return;

      const wl = parseFloat(getComputedStyle(leftPane).width);
      const wr = parseFloat(getComputedStyle(rightPane).width);
      const total = wl + wr;
      if (!Number.isFinite(total) || total <= 0) return;

      const ratio = wl / total;
      if (!Number.isFinite(ratio) || ratio <= 0 || ratio >= 1) return;

      const ratioStr = String(ratio);
      const tab = this.getTabForLinkedPanelId(leftPane.id);
      if (tab) {
        SessionStore.setCustomTabValue(tab, STORE_KEY, ratioStr);
      }
    },

    getTabForLinkedPanelId(linkedPanelId) {
      if (!linkedPanelId) return null;
      const browser = document.getElementById(linkedPanelId)?.querySelector('browser');
      return browser ? gBrowser.getTabForBrowser(browser) : null;
    },

    restoreWidthForTab(tab) {
      if (!tab?.linkedPanel) return;

      const raw = SessionStore.getCustomTabValue(tab, STORE_KEY);
      const ratio = Number.parseFloat(raw);
      if (!Number.isFinite(ratio) || ratio <= 0 || ratio >= 1) return;

      const prevRaf = this._pendingRaf.get(tab);
      if (prevRaf) {
        cancelAnimationFrame(prevRaf);
      }

      const rafId = requestAnimationFrame(() => {
        this._pendingRaf.delete(tab);
        try {
          const browser = gBrowser.getBrowserForTab(tab);
          const splitContainer = browser?.closest('#tabbrowser-tabpanels');
          if (!splitContainer?.hasAttribute('splitview')) return;

          const leftPane = splitContainer.querySelector('.split-view-panel-active[column="0"]');
          const rightPane = splitContainer.querySelector('.split-view-panel-active[column="1"]');
          if (!leftPane || !rightPane) return;

          const wl = parseFloat(getComputedStyle(leftPane).width);
          const wr = parseFloat(getComputedStyle(rightPane).width);
          const total = wl + wr;
          if (!Number.isFinite(total) || total <= 0) return;

          const w = Math.round(total * ratio);
          leftPane.setAttribute('width', String(w));
          leftPane.style.width = `${w}px`;
        } catch (e) {
          console.error('[RestoreSplitView] Failed to restore width:', e);
        }
      });

      this._pendingRaf.set(tab, rafId);
    },
  };

  if (gBrowserInit.delayedStartupFinished) {
    SplitViewWidthRestorer.init();
  } else {
    const delayedListener = (subject, topic) => {
      if (topic === 'browser-delayed-startup-finished' && subject === window) {
        Services.obs.removeObserver(delayedListener, 'browser-delayed-startup-finished');
        SplitViewWidthRestorer.init();
      }
    };
    Services.obs.addObserver(delayedListener, 'browser-delayed-startup-finished');
  }
})();