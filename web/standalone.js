"use strict";
/* Vcestimate App on the phone: saving on the device, sharing files, activation keys and automatic updates.
   Loaded before everything else on the page. */
window.VC_WEB_VERSION = 1;
(function () {
  const UPDATES = "https://raw.githubusercontent.com/engrcesar/Vcestimate-Updates/main/";
  const PUBLIC_KEY = "f4/MbHss+mI0NeODVObARos62+ytditmRcyYNumP5P8=";
  const P = () => (window.Capacitor && window.Capacitor.Plugins) || {};
  const native = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }, del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage unavailable */ } } };

  /* ---------- 1. Use a downloaded update if one is newer than this page ---------- */
  // An update lives in the app's own files. If the last start on an update never finished, go back to the built-in version.
  function useUpdate() { const a = ls.get("vc.update"); if (!a) return; ls.set("vc.boot", a.v); document.documentElement.style.visibility = "hidden"; location.replace(a.url); }
  (function boot() {
    const act = ls.get("vc.update"), onFile = /_capacitor_file_/.test(location.href);
    if (!act) return;
    if (onFile ? act.v === window.VC_WEB_VERSION : act.v <= window.VC_WEB_VERSION) { if (!onFile) ls.del("vc.update"); return; }
    if (ls.get("vc.boot") === act.v) { ls.set("vc.bad", act.v); ls.del("vc.update"); ls.del("vc.boot"); return; }
    useUpdate();
  })();
  window.addEventListener("vc-ready", () => { ls.del("vc.boot"); setTimeout(checkOnline, 1500); });

  /* ---------- 2. Saving on the phone ---------- */
  const KEY = "cew.db";
  async function load() {
    try {
      if (native() && P().Preferences) { const r = await P().Preferences.get({ key: KEY }); return JSON.parse(r.value || "{}"); }
      return JSON.parse(localStorage.getItem(KEY) || "{}");
    } catch (e) { return {}; }
  }
  async function store(all) {
    const s = JSON.stringify(all);
    if (native() && P().Preferences) await P().Preferences.set({ key: KEY, value: s }); else localStorage.setItem(KEY, s);
  }
  let chain = Promise.resolve();
  const queued = fn => (chain = chain.then(fn, fn));
  const db = {
    collection(path) {
      return { get: async () => { const all = await load(); const docs = Object.keys(all).filter(k => k.startsWith(path + "/")).map(k => ({ id: k.slice(path.length + 1), exists: true, data: () => all[k] })); return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } }; } };
    },
    doc(path) {
      return {
        set: data => queued(async () => { const all = await load(); all[path] = data; await store(all); }),
        delete: () => queued(async () => { const all = await load(); delete all[path]; await store(all); }),
        get: async () => { const all = await load(); return { id: path.split("/").pop(), exists: path in all, data: () => all[path] }; }
      };
    }
  };
  function toBase64(data) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer);
    let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const downloads = {
    async save({ filename, data }) {
      if (native() && P().Filesystem && P().Share) {
        const w = await P().Filesystem.writeFile({ path: filename, data: toBase64(data), directory: "CACHE" });
        try { await P().Share.share({ title: filename, files: [w.uri] }); }
        catch (e) { if (/cancel/i.test(String(e && e.message))) throw { code: "declined", message: "cancelled" }; throw { code: "unavailable", message: String(e && e.message) }; }
        return { status: "saved" };
      }
      const type = /\.pdf$/i.test(filename) ? "application/pdf" : "text/csv";
      const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement("a");
      a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { status: "saved" };
    }
  };
  window.STANDALONE = true;
  window.claude = { use: async name => (name === "db" ? db : name === "downloads" ? downloads : null) };

  /* ---------- 3. Activation ---------- */
  const b64d = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  async function deviceCode() {
    let id = "";
    try { if (native() && P().Device) id = (await P().Device.getId()).identifier || ""; } catch (e) { /* no device id */ }
    if (!id) { id = ls.get("vc.testdevice"); if (!id) { id = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join(""); ls.set("vc.testdevice", id); } }
    id = id.replace(/[^0-9a-z]/gi, "").toUpperCase();
    return id.match(/.{1,4}/g).join("-");
  }
  // Key = VC1.<name, base64url>.<signature, base64url>; the signature covers "VC1|device code|name".
  function checkKey(key, code) {
    try {
      const k = key.replace(/\s+/g, ""), m = k.match(/^VC1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{86})$/);
      if (!m || !window.nacl) return null;
      const name = new TextDecoder().decode(b64d(m[1]));
      const ok = window.nacl.sign.detached.verify(new TextEncoder().encode("VC1|" + code + "|" + name), b64d(m[2]), b64d(PUBLIC_KEY));
      return ok ? name : null;
    } catch (e) { return null; }
  }
  async function getLicense() {
    try { if (native() && P().Preferences) { const r = await P().Preferences.get({ key: "vc.license" }); if (r.value) return JSON.parse(r.value); } } catch (e) { /* none saved */ }
    return ls.get("vc.license");
  }
  async function setLicense(v) {
    ls.set("vc.license", v);
    try { if (native() && P().Preferences) await P().Preferences.set({ key: "vc.license", value: JSON.stringify(v) }); } catch (e) { /* saved in local storage */ }
  }
  let CODE = null, LIC = null;
  async function gate() {
    CODE = await deviceCode(); LIC = await getLicense();
    const valid = LIC && LIC.key && checkKey(LIC.key, CODE);
    if (valid && !LIC.cancelled) { window.VC_LICENSEE = valid; return; }
    lockScreen(LIC && LIC.cancelled ? "cancelled" : "");
  }
  function lockScreen(reason) {
    if (document.getElementById("vc-lock")) return;
    const css = document.createElement("style");
    css.textContent = "#vc-lock{position:fixed;inset:0;z-index:9999;background:#111;color:#fff;overflow:auto;font:15px/1.45 'IBM Plex Sans','Segoe UI',system-ui,sans-serif;padding:calc(28px + env(safe-area-inset-top)) 20px calc(28px + env(safe-area-inset-bottom))}#vc-lock .w{max-width:440px;margin:0 auto;display:flex;flex-direction:column;gap:14px}#vc-lock h1{font:700 28px/1.1 'Barlow Condensed','Arial Narrow',sans-serif;margin:0}#vc-lock p{margin:0;color:#cfcfcf}#vc-lock .code{font:600 24px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.04em;background:#222;border:1px solid #444;border-radius:8px;padding:14px;text-align:center;user-select:all}#vc-lock .row{display:flex;gap:8px;flex-wrap:wrap}#vc-lock button{font:inherit;border-radius:8px;padding:10px 14px;border:1px solid #555;background:#222;color:#fff;cursor:pointer}#vc-lock button.pri{background:#fff4cc;color:#111;border-color:#fff4cc;font-weight:600}#vc-lock textarea{font:14px/1.4 ui-monospace,Menlo,monospace;width:100%;min-height:110px;border-radius:8px;border:1px solid #d9bf5c;background:#fff4cc;color:#111;padding:10px;box-sizing:border-box}#vc-lock .err{color:#ffb4a2;min-height:1.4em}#vc-lock label{font-weight:600}";
    document.head.append(css);
    const box = document.createElement("div"); box.id = "vc-lock";
    box.innerHTML = '<div class="w"><h1>Activate Vcestimate App</h1>' +
      (reason === "cancelled" ? "<p>This phone's license was cancelled by the app owner. Contact them if you think this is a mistake.</p>" : "<p>This copy of the app needs an activation key for this phone. Send the device code below to the app owner. They will send you a key.</p>") +
      '<label>Your device code</label><div class="code" id="vc-code"></div><div class="row"><button type="button" id="vc-copy">Copy code</button><button type="button" id="vc-share">Send code</button></div>' +
      '<label for="vc-key">Activation key</label><textarea id="vc-key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste the key you received, starting with VC1."></textarea><div class="err" id="vc-err"></div><button type="button" class="pri" id="vc-go">Activate</button></div>';
    document.body.append(box);
    document.getElementById("vc-code").textContent = CODE;
    const err = document.getElementById("vc-err");
    document.getElementById("vc-copy").onclick = async () => { try { await navigator.clipboard.writeText(CODE); err.textContent = "Code copied."; } catch (e) { err.textContent = "Copy did not work here. Press and hold the code to copy it."; } };
    document.getElementById("vc-share").onclick = async () => { try { if (native() && P().Share) await P().Share.share({ title: "Vcestimate App device code", text: "My Vcestimate App device code: " + CODE }); else await navigator.clipboard.writeText(CODE); } catch (e) { /* closed */ } };
    document.getElementById("vc-go").onclick = async () => {
      const key = document.getElementById("vc-key").value.trim(), name = checkKey(key, CODE);
      if (!name) { err.textContent = key ? "That key is not for this phone, or part of it is missing. Paste the whole key exactly as you received it." : "Paste the activation key first."; return; }
      if (reason === "cancelled") { err.textContent = "This phone's license is cancelled. Ask the app owner to restore it."; return; }
      await setLicense({ key, name, at: Date.now() }); window.VC_LICENSEE = name; box.remove();
    };
  }

  /* ---------- 4. When online: cancellations and updates ---------- */
  async function getJson(path) { const r = await fetch(UPDATES + path + "?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error(path); return r.json(); }
  async function getText(path) { const r = await fetch(UPDATES + path + "?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error(path); return r.text(); }
  async function checkOnline() {
    if (navigator.onLine === false) return;
    try {
      const rv = await getJson("revoked.json"), list = (rv.cancelled || []).map(x => String(x.device || x).toUpperCase());
      if (CODE && LIC && LIC.key) {
        const now = list.includes(CODE);
        if (now !== !!LIC.cancelled) { LIC.cancelled = now; await setLicense(LIC); if (now) lockScreen("cancelled"); else { const l = document.getElementById("vc-lock"); if (l && checkKey(LIC.key, CODE)) l.remove(); } }
      }
    } catch (e) { /* offline or no list yet */ }
    try {
      const v = await getJson("web/version.json");
      let build = 0; try { if (native() && P().App) build = +((await P().App.getInfo()).build) || 0; } catch (e) { /* unknown */ }
      if (v.apk && build && v.apk.build > build) apkBanner(v.apk);
      const have = Math.max(window.VC_WEB_VERSION, (ls.get("vc.update") || {}).v || 0);
      if (!native() || !P().Filesystem || !(v.web > have) || v.web === ls.get("vc.bad") || (v.minBuild && build < v.minBuild)) return;
      const dir = "web/" + v.web;
      for (const f of v.files) await P().Filesystem.writeFile({ path: dir + "/" + f, data: await getText("web/" + f), directory: "DATA", encoding: "utf8", recursive: true });
      const uri = (await P().Filesystem.getUri({ path: dir + "/index.html", directory: "DATA" })).uri;
      ls.set("vc.update", { v: v.web, url: window.Capacitor.convertFileSrc(uri) });
      note("An update was downloaded. It will be used the next time you open the app.", "Use it now", useUpdate);
    } catch (e) { /* offline or nothing new */ }
  }
  function note(text, action, fn) {
    const n = document.createElement("div");
    n.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:60;background:#111;color:#fff;border-radius:10px;padding:12px 14px;display:flex;gap:12px;align-items:center;font:14px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3)";
    const t = document.createElement("span"); t.style.flex = "1"; t.textContent = text; n.append(t);
    if (action) { const b = document.createElement("button"); b.type = "button"; b.textContent = action; b.style.cssText = "font:inherit;font-weight:600;background:#fff4cc;color:#111;border:0;border-radius:8px;padding:8px 12px"; b.onclick = () => { n.remove(); fn(); }; n.append(b); }
    const x = document.createElement("button"); x.type = "button"; x.textContent = "✕"; x.setAttribute("aria-label", "Close"); x.style.cssText = "font:inherit;background:transparent;color:#fff;border:0;padding:4px 6px"; x.onclick = () => n.remove(); n.append(x);
    document.body.append(n);
  }
  function apkBanner(apk) {
    note("A new version of Vcestimate App (" + apk.name + ") is ready to install.", "Download", () => { location.href = apk.url; });
  }

  // Workbook data: the update folder carries its own copy, so the relative fetch already finds it.
  window.addEventListener("DOMContentLoaded", gate);
})();
