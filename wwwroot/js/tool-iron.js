"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const B = window.CsBench; if (!B) return;
  const LIVE = "d85ef000-168e-4a71-aa55-33e27f9bc533", BULK = "9eae1000-9d0d-48c5-aa55-33e27f9bc533", SET = "f6d80000-5a10-4eba-aa55-33e27f9bc533";
  const setUuid = (n) => "f6d7" + n.toString(16).padStart(4, "0") + "-5a10-4eba-aa55-33e27f9bc533";
  const FIELDS = ["temp", "setpoint", "dcin", "handle", "power", "source", "tipres", "uptime", "moved", "maxtemp", "rawtip", "hall", "mode", "watts"];
  const MODES = { 0: "Idle", 1: "Soldering", 2: "Boost", 3: "Sleeping", 4: "Settings", 5: "Debug", 6: "Soldering profile", 7: "Setting temperature", 8: "USB power", 9: "Thermal runaway", 10: "Starting", 11: "Calibrating", 12: "Starting", 13: "Starting", 14: "Hibernating" };
  const graph = B.Graph($("irGraph"), { window: 120, unit: "°C", unit2: "W", color: "#f97316", color2: "#4cc9f0" });
  let dev = null, gatt = null, bulk = null, live = {}, setCh = null, saveCh = null, timer = 0, last = null, demo = 0;

  if (!(navigator.bluetooth && navigator.bluetooth.requestDevice)) { $("irNoBt").hidden = false; }

  function scale(r) {
    const t = (x) => x == null ? null : x / 10;
    return { temp: r.temp, setpoint: r.setpoint, dcin: t(r.dcin), handle: t(r.handle), watts: t(r.watts), mode: r.mode, maxtemp: r.maxtemp, power: r.power };
  }
  function show(r) {
    last = r;
    $("irTemp").textContent = r.temp != null ? Math.round(r.temp) + " °C" : "—";
    $("irSet").textContent = r.setpoint != null ? Math.round(r.setpoint) + " °C" : "—";
    $("irW").textContent = r.watts != null ? r.watts.toFixed(1) + " W" : "—";
    $("irV").textContent = r.dcin != null ? r.dcin.toFixed(1) + " V" : "—";
    $("irHandle").textContent = r.handle != null ? r.handle.toFixed(1) + " °C" : "—";
    $("irMode").textContent = r.mode != null ? (MODES[r.mode] || "Mode " + r.mode) : "—";
    if (r.maxtemp) $("irNew").max = r.maxtemp;
    graph.add(Date.now(), r.temp != null ? r.temp : NaN, r.watts != null ? r.watts : null);
    B.live("iron", { temp: r.temp, setpoint: r.setpoint, watts: r.watts, t: Date.now() });
  }
  setInterval(() => graph.draw(), 250);

  async function readAll() {
    if (bulk) {
      const v = await bulk.readValue(), r = {};
      FIELDS.forEach((f, k) => { if (v.byteLength >= (k + 1) * 4) r[f] = v.getUint32(k * 4, true); });
      return r;
    }
    const r = {};
    for (const f of ["temp", "setpoint", "dcin", "handle", "watts", "mode", "maxtemp"]) { const c = live[f]; if (c) { const v = await c.readValue(); r[f] = v.byteLength >= 4 ? v.getUint32(0, true) : v.getUint16(0, true); } }
    return r;
  }
  function status(t, on) { $("irStatus").textContent = t || ""; $("irDot").textContent = on ? "connected" : "off"; $("irDot").className = "pw-flag" + (on ? " on" : ""); $("irConnect").hidden = !!on; $("irDisc").hidden = !on; $("irCtl").hidden = !on; }

  $("irConnect").addEventListener("click", async () => {
    if (!(navigator.bluetooth && navigator.bluetooth.requestDevice)) { status($("irNoBt").textContent, false); return; }
    status("Connecting…", false);
    try {
      dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: "Pinecil" }, { services: [BULK] }, { services: [LIVE] }], optionalServices: [LIVE, BULK, SET] });
      dev.addEventListener("gattserverdisconnected", () => { if (dev) { stop(); status("The iron disconnected.", false); } });
      gatt = await dev.gatt.connect();
      bulk = null; live = {}; setCh = null; saveCh = null;
      try { const s = await gatt.getPrimaryService(BULK), cs = await s.getCharacteristics(); bulk = cs.find(c => c.uuid.startsWith("9eae1001")) || null; } catch (e) { }
      try { const s = await gatt.getPrimaryService(LIVE), cs = await s.getCharacteristics(); cs.forEach(c => { const k = parseInt(c.uuid.slice(4, 8), 16) - 0xf001; if (k >= 0 && k < FIELDS.length) live[FIELDS[k]] = c; }); } catch (e) { }
      try { const s = await gatt.getPrimaryService(SET); setCh = await s.getCharacteristic(setUuid(0)); saveCh = await s.getCharacteristic(setUuid(0xffff)); } catch (e) { }
      if (!bulk && !Object.keys(live).length) throw new Error("That iron didn't offer its readings. It needs IronOS 2.21 or newer with Bluetooth turned on.");
      status("Connected: " + (dev.name || "iron"), true);
      const tick = async () => { try { show(scale(await readAll())); } catch (e) { } if (gatt && gatt.connected) timer = setTimeout(tick, 500); };
      tick();
    } catch (e) {
      const cancelled = e && (e.name === "NotFoundError" || e.name === "AbortError");
      stop(); status(cancelled ? "" : (e && e.message) || "Couldn't connect.", false);
    }
  });
  function stop() { clearTimeout(timer); clearInterval(demo); demo = 0; try { if (gatt && gatt.connected) gatt.disconnect(); } catch (e) { } gatt = null; dev = null; }
  $("irDisc").addEventListener("click", () => { stop(); status("", false); });

  async function setTemp(c) {
    c = Math.round(c); const max = +$("irNew").max || 450;
    if (!(c >= 10 && c <= max)) { $("irMsg").textContent = "Pick between 10 and " + max + " °C."; return; }
    if (demo) { demoSet = c; $("irMsg").textContent = "Set to " + c + " °C."; return; }
    if (!setCh) { $("irMsg").textContent = "This iron doesn't let the page change its settings."; return; }
    const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, c, true);
    try {
      await (setCh.writeValueWithResponse ? setCh.writeValueWithResponse(b) : setCh.writeValue(b));
      if ($("irKeep").checked && saveCh) { const one = new Uint8Array([1, 0]); await (saveCh.writeValueWithResponse ? saveCh.writeValueWithResponse(one) : saveCh.writeValue(one)); }
      $("irMsg").textContent = "Set to " + c + " °C" + ($("irKeep").checked ? " and saved on the iron." : ".");
    } catch (e) {
      $("irMsg").textContent = e && e.name === "NotAllowedError" ? "The iron is read-only. In its settings, set Bluetooth to On (not read-only) to change it from here." : (e && e.message) || "The iron didn't accept it.";
    }
  }
  $("irSetBtn").addEventListener("click", () => setTemp(+$("irNew").value));
  document.querySelectorAll("[data-ir-t]").forEach(b => b.addEventListener("click", () => { $("irNew").value = b.getAttribute("data-ir-t"); setTemp(+b.getAttribute("data-ir-t")); }));
  document.querySelectorAll("[data-ir-d]").forEach(b => b.addEventListener("click", () => { const base = (last && last.setpoint) || +$("irNew").value || 320; $("irNew").value = base + +b.getAttribute("data-ir-d"); setTemp(base + +b.getAttribute("data-ir-d")); }));

  let demoSet = 320, demoT = 25;
  $("irDemo").addEventListener("click", () => {
    stop(); status("Connected: demo iron (pretend)", true);
    demo = setInterval(() => { demoT += (demoSet - demoT) * 0.15 + (Math.random() - 0.5); const w = Math.max(0, Math.min(65, (demoSet - demoT) * 2 + 4 + Math.random())); show({ temp: demoT, setpoint: demoSet, watts: w, dcin: 20.1, handle: 31.5, mode: 1, maxtemp: 450 }); }, 500);
  });

  $("irSnap").addEventListener("click", () => {
    if (!last) return;
    const text = "Tip " + Math.round(last.temp) + " °C (set " + Math.round(last.setpoint) + " °C), " + (last.watts != null ? last.watts.toFixed(1) + " W" : "") + (last.dcin != null ? ", " + last.dcin.toFixed(1) + " V in" : "");
    B.addToRepair({ tool: "iron", title: "Soldering iron: " + Math.round(last.temp) + " °C", summary: text })
      .then(() => { $("irMsg").textContent = "Added to your repair: " + text; })
      .catch(e => { $("irMsg").textContent = ((e && e.message) || "No repair is open.") + " " + text; });
  });
})();
