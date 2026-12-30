package sdk

import (
	"net/http"
)

// ScriptJS is the self-hosted lightweight privacy-first browser collection script (/sdk/pa.js).
// Zero external dependencies, native sendBeacon/fetch, SPA route dedup, consent-first.
const ScriptJS = `/*! Product Analytics Self-Hosted SDK v0.1.0 | Privacy-First */
(function (win, doc) {
  if (!win || !doc || win.__paLoaded) return;
  win.__paLoaded = true;

  var STORAGE_KEY = 'pa_anon_vid_v1';
  var CONSENT_KEY = 'pa_consent_v1';
  var state = {
    siteKey: '',
    endpoint: '',
    consent: false,
    internalToken: '',
    lastTrackedPath: '',
    lastTrackedAt: 0
  };

  function uid() {
    if (win.crypto && win.crypto.randomUUID) {
      return win.crypto.randomUUID();
    }
    return 'ev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }

  function getConsent() {
    try {
      return state.consent || win.localStorage.getItem(CONSENT_KEY) === '1';
    } catch (_) {
      return state.consent;
    }
  }

  function getOrCreateVisitorToken() {
    if (!getConsent()) return '';
    try {
      var existing = win.localStorage.getItem(STORAGE_KEY);
      if (existing) return existing;
      var created = uid();
      win.localStorage.setItem(STORAGE_KEY, created);
      return created;
    } catch (_) {
      return '';
    }
  }

  function clearVisitorToken() {
    try {
      win.localStorage.removeItem(STORAGE_KEY);
    } catch (_) {}
  }

  function extractSafeUTMs() {
    var out = {};
    try {
      var sp = new URLSearchParams(win.location.search || '');
      ['utm_source', 'utm_medium', 'utm_campaign'].forEach(function (k) {
        var v = sp.get(k);
        if (v) out[k] = v.slice(0, 64);
      });
    } catch (_) {}
    return out;
  }

  function send(payload) {
    if (!state.siteKey || !state.endpoint) return;
    var body = JSON.stringify(payload);
    try {
      if (win.navigator && typeof win.navigator.sendBeacon === 'function') {
        var blob = new Blob([body], { type: 'application/json' });
        if (win.navigator.sendBeacon(state.endpoint, blob)) return;
      }
    } catch (_) {}
    try {
      win.fetch(state.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        keepalive: true,
        credentials: 'omit'
      }).catch(function () {});
    } catch (_) {}
  }

  function track(eventName, props) {
    if (!eventName || !state.siteKey) return;
    var consented = getConsent();
    var utms = extractSafeUTMs();
    var path = (win.location && win.location.pathname) || '/';
    var origin = (win.location && win.location.origin) || '';
    var payload = {
      siteKey: state.siteKey,
      eventId: uid(),
      eventName: String(eventName).slice(0, 64),
      visitorToken: consented ? getOrCreateVisitorToken() : '',
      consent: consented,
      url: origin + path,
      path: path,
      referrer: doc.referrer || '',
      utmSource: utms.utm_source || '',
      utmMedium: utms.utm_medium || '',
      utmCampaign: utms.utm_campaign || '',
      props: props && typeof props === 'object' ? props : {},
      internalToken: state.internalToken || '',
      occurredAt: new Date().toISOString()
    };
    send(payload);
  }

  function trackPageview(force) {
    var path = (win.location && win.location.pathname) || '/';
    var now = Date.now();
    if (!force && path === state.lastTrackedPath && now - state.lastTrackedAt < 1000) {
      return;
    }
    state.lastTrackedPath = path;
    state.lastTrackedAt = now;
    track('page_view', {});
  }

  function hookSPARouter() {
    if (!win.history || win.__paRouterHooked) return;
    win.__paRouterHooked = true;
    ['pushState', 'replaceState'].forEach(function (fn) {
      var orig = win.history[fn];
      if (typeof orig !== 'function') return;
      win.history[fn] = function () {
        var ret = orig.apply(this, arguments);
        trackPageview(false);
        return ret;
      };
    });
    win.addEventListener('popstate', function () {
      trackPageview(false);
    });
  }

  function api(cmd, arg1, arg2) {
    if (cmd === 'init' && arg1 && typeof arg1 === 'object') {
      state.siteKey = String(arg1.siteKey || '');
      state.endpoint = String(arg1.endpoint || '/apps/analytics/collect/v1/events');
      state.internalToken = String(arg1.internalToken || '');
      if (typeof arg1.consent === 'boolean') {
        state.consent = arg1.consent;
        try {
          win.localStorage.setItem(CONSENT_KEY, arg1.consent ? '1' : '0');
        } catch (_) {}
        if (!arg1.consent) clearVisitorToken();
      }
      hookSPARouter();
      if (arg1.autoPageview !== false) {
        trackPageview(true);
      }
      return;
    }
    if (cmd === 'consent') {
      state.consent = Boolean(arg1);
      try {
        win.localStorage.setItem(CONSENT_KEY, state.consent ? '1' : '0');
      } catch (_) {}
      if (!state.consent) {
        clearVisitorToken();
      }
      return;
    }
    if (cmd === 'track') {
      track(arg1, arg2);
      return;
    }
    if (cmd === 'pageview') {
      trackPageview(true);
      return;
    }
    if (cmd === 'reset') {
      state.consent = false;
      clearVisitorToken();
      try {
        win.localStorage.removeItem(CONSENT_KEY);
      } catch (_) {}
    }
  }

  // Auto-init from script data attributes if provided
  var curScript = doc.currentScript;
  if (curScript) {
    var sk = curScript.getAttribute('data-site-key');
    var ep = curScript.getAttribute('data-endpoint');
    var autoConsent = curScript.getAttribute('data-consent') === 'true';
    if (sk) {
      var baseEndpoint = ep || curScript.src.replace(/\/sdk\/pa\.js.*$/, '/collect/v1/events');
      api('init', { siteKey: sk, endpoint: baseEndpoint, consent: autoConsent });
    }
  }

  // Drain any queued calls
  var q = win.pa && win.pa.q;
  win.pa = api;
  if (Array.isArray(q)) {
    for (var i = 0; i < q.length; i++) {
      api.apply(null, q[i]);
    }
  }
})(window, document);
`

func ServeScript(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method Not Allowed", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=3600")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	if r.Method == http.MethodGet {
		_, _ = w.Write([]byte(ScriptJS))
	}
}
