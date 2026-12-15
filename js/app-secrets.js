/* Mia AI — segreti nell'archivio sicuro Android: chiavi API, token GitHub,
 * chiave di ricerca e token MCP nel Keystore, fuori da localStorage.
 * Estratto da app.js: codice tale e quale, tranne settings letto con getter
 * e save/toast/updateHeader/
 * fillProviderFields passati da app.js. secureReady resta qui dentro:
 * app.js lo legge con isReady() dentro save(). */
(function (global) {
  'use strict';

  global.MiaAppSecrets = function (api) {
  // ─── Segreti nell'archivio sicuro Android (@aparajita/capacitor-secure-storage) ───
  // Su Android chiavi API, token GitHub, chiave di ricerca e token MCP stanno
  // cifrati con chiave del Keystore; in localStorage resta tutto il resto.
  // Su web (o senza plugin) nulla cambia. Migrazione automatica al primo avvio.
  let secureReady = false;
  function securePlugin() {
    const cap = window.Capacitor;
    if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return null;
    return (cap.Plugins && cap.Plugins.SecureStorage) || null;
  }
  function collectSecrets(s) {
    const keys = {};
    Object.entries((s && s.profiles) || {}).forEach(([id, pr]) => { if (pr && pr.apiKey) keys[id] = pr.apiKey; });
    const mcp = {};
    ((s && s.mcpServers) || []).forEach((srv) => { if (srv && srv.id && srv.token) mcp[srv.id] = srv.token; });
    return { keys, githubToken: (s && s.githubToken) || '', searchKey: (s && s.searchKey) || '', mcp };
  }
  function hasSecrets(sec) {
    return !!(sec && (Object.keys(sec.keys || {}).length || sec.githubToken || sec.searchKey || Object.keys(sec.mcp || {}).length));
  }
  function stripSecrets(s) {
    const c = JSON.parse(JSON.stringify(s || {}));
    Object.values(c.profiles || {}).forEach((pr) => { if (pr) delete pr.apiKey; });
    c.githubToken = '';
    c.searchKey = '';
    (c.mcpServers || []).forEach((srv) => { if (srv) srv.token = ''; });
    return c;
  }
  function applySecrets(s, sec) {
    if (!sec) return;
    Object.entries(sec.keys || {}).forEach(([id, k]) => {
      s.profiles[id] = Object.assign({}, s.profiles[id], { apiKey: k });
    });
    if (sec.githubToken) s.githubToken = sec.githubToken;
    if (sec.searchKey) s.searchKey = sec.searchKey;
    (s.mcpServers || []).forEach((srv) => { if (srv && sec.mcp && sec.mcp[srv.id]) srv.token = sec.mcp[srv.id]; });
  }
  async function secureWrite(sec) {
    const plugin = securePlugin();
    if (!plugin) return;
    try {
      await plugin.internalSetItem({ prefixedKey: 'capacitor-storage_miaai_secrets', data: JSON.stringify(sec), sync: false });
    } catch (_) {
      api.toast('Archivio sicuro non disponibile: chiavi non salvate lì');
    }
  }
  async function initSecrets() {
    const plugin = securePlugin();
    if (!plugin) return; // web: tutto come prima
    try {
      const r = await plugin.internalGetItem({ prefixedKey: 'capacitor-storage_miaai_secrets', sync: false });
      const stored = r && r.data ? JSON.parse(r.data) : null;
      secureReady = true;
      if (hasSecrets(stored)) {
        applySecrets(api.getSettings(), stored);
      }
      // in entrambi i casi riscrive in locale senza segreti (migrazione o pulizia)
      api.save(api.LS_SETTINGS, api.getSettings());
      try { api.fillProviderFields(); } catch (_) {}
      api.updateHeader();
    } catch (_) {
      secureReady = false; // plugin in errore: si resta su localStorage, niente si perde
    }
  }

    return { isReady: () => secureReady, stripSecrets, collectSecrets, secureWrite, initSecrets };
  };
})(window);
