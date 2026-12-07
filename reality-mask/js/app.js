"use strict";
// מחבר הכול: מצלמה, לולאת הציור, תפריט והגדרות כלליות

(() => {
  const $ = id => document.getElementById(id);

  const GLOBAL = [
    { id: "view", name: "תצוגה", options: ["משקפת VR", "מסך אחד"], value: 0 },
    { id: "volume", name: "עוצמת שמע", min: 0, max: 1, step: 0.1, value: 0.6 },
    { id: "sep", name: "מרחק בין העיניים", min: -0.4, max: 0.4, step: 0.02, value: 0 },
    { id: "size", name: "גודל התמונה", min: 0.5, max: 1.4, step: 0.05, value: 0.95 },
    { id: "lens", name: "תיקון עדשות", min: 0, max: 0.6, step: 0.02, value: 0.2 },
    { id: "zoom", name: "זום", min: 0.6, max: 2, step: 0.05, value: 1 },
    { id: "mirror", name: "תמונת מראה", options: ["כבוי", "פועל"], value: 0 },
    { id: "camera", name: "מצלמה", options: ["אוטומטית"], value: 0 },
    { id: "gestures", name: "תנועות ראש", options: ["פועל", "כבוי"], value: 0 },
    { id: "flip", name: "כיוון הטיה", options: ["רגיל", "הפוך"], value: 0 },
    { id: "strength", name: "חדות תנועה נדרשת", min: 8, max: 35, step: 1, value: 16 }
  ];
  const global = id => App.get("global", GLOBAL.find(p => p.id === id));

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;

  let stream = null, demo = null, cameraTex, cameras = [];
  let modeIndex = 0, itemIndex = 0, menuOpen = false, hudUntil = 0, hudDirty = true;
  let last = 0, lastVideoTime = -1, lastMotion = 0, lastHud = 0, prevGray = null;
  const motion = { amount: 0, side: 0, spread: 0 };   // spread = איזה חלק מהתמונה השתנה
  const small = Object.assign(document.createElement("canvas"), { width: 64, height: 36 });
  const smallCtx = small.getContext("2d", { willReadFrequently: true });

  const mode = () => App.modes[modeIndex];
  // פריטי התפריט: קודם של המצב, אחר כך הכלליים
  const items = () => [
    ...mode().params.map(p => ({ scope: mode().id, p })),
    ...GLOBAL.map(p => ({ scope: "global", p }))
  ];

  // ---------- מצלמה ומיקרופון ----------

  async function openCamera() {
    const chosen = cameras[global("camera") - 1];
    const video16x9 = { width: { ideal: 1280 }, height: { ideal: 720 } };
    const next = await navigator.mediaDevices.getUserMedia({
      video: chosen ? { ...video16x9, deviceId: { exact: chosen.deviceId } } : { ...video16x9, facingMode: { ideal: "environment" } }
    });
    if (stream) stream.getVideoTracks().forEach(t => t.stop());
    stream = next;
    // זווית רחבה ככל האפשר, אם הטלפון מאפשר
    const track = stream.getVideoTracks()[0];
    const zoom = track.getCapabilities?.().zoom;
    if (zoom) track.applyConstraints({ advanced: [{ zoom: zoom.min }] }).catch(() => {});
    video.srcObject = stream;
    await video.play();
  }

  async function openMic() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } }
      });
    } catch (e) {
      console.warn("mic", e);
      return null;
    }
  }

  // מקור להדגמה ולבדיקות, בלי מצלמה
  function demoSource() {
    const c = Object.assign(document.createElement("canvas"), { width: 960, height: 540 });
    const g = c.getContext("2d");
    return {
      canvas: c,
      draw(t) {
        g.fillStyle = "#26303a"; g.fillRect(0, 0, 960, 540);
        g.fillStyle = "#8a7a5c"; g.fillRect(80, 300, 200, 180); g.fillRect(680, 90, 160, 220);
        g.strokeStyle = "#cfd8e0"; g.lineWidth = 6; g.strokeRect(360, 120, 200, 300);
        g.fillStyle = "#f2d14b"; g.beginPath();
        g.arc(480 + 340 * Math.sin(t * 1.3), 270 + 150 * Math.sin(t * 2.1), 55, 0, 7); g.fill();
      }
    };
  }

  // כמה זזים, ובאיזה צד
  function measureMotion(source, dt) {
    smallCtx.drawImage(source, 0, 0, 64, 36);
    const d = smallCtx.getImageData(0, 0, 64, 36).data;
    const gray = new Float32Array(64 * 36);
    for (let i = 0; i < gray.length; i++) gray[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    if (prevGray) {
      let left = 0, right = 0, changed = 0;
      for (let i = 0; i < gray.length; i++) {
        const diff = Math.abs(gray[i] - prevGray[i]);
        if (diff < 10) continue;
        changed++;
        if (i % 64 < 32) left += diff; else right += diff;
      }
      const amount = Math.min(1, (left + right) / gray.length / 8);
      let side = left + right > 0 ? (right - left) / (left + right) : 0;
      if (global("mirror")) side = -side;
      motion.spread = changed / gray.length;
      motion.amount += (amount - motion.amount) * Math.min(1, dt * 6);
      motion.side += (side - motion.side) * Math.min(1, dt * 4);
    }
    prevGray = gray;
  }

  // ---------- תפריט ופקודות ----------

  function format(scope, p) {
    const v = App.get(scope, p);
    return p.options ? p.options[v] || p.options[0] : String(v);
  }

  function showHud(seconds) {
    hudUntil = performance.now() / 1000 + seconds;
    hudDirty = true;
  }

  function drawHud() {
    if (menuOpen) {
      const rows = items().map((it, i) => ({ label: it.p.name, value: format(it.scope, it.p), selected: i === itemIndex }));
      View.drawHud(mode().name, rows, "הטיה: שינוי · הנהון: הבא · שני הנהונים: סגירה");
    } else {
      View.drawHud(mode().name, [], mode().status ? mode().status() : "");
    }
    hudDirty = false;
  }

  function applyGlobal() {
    Sound.setVolume(global("volume"));
    Input.options.gestures = global("gestures") === 0;
    Input.options.flip = global("flip") === 1;
    Input.options.strength = global("strength");
  }

  function setMode(index) {
    modeIndex = (index + App.modes.length) % App.modes.length;
    itemIndex = 0;
    try {
      mode().enter();
      Sound.use(mode());
      App.values.mode = mode().id;
      App.save();
    } catch (e) {
      console.error(e);
      $("error").textContent = e.message;
    }
    showHud(menuOpen ? 10 : 1.8);
  }

  function changeItem(dir) {
    const it = items()[itemIndex];
    App.step(it.scope, it.p, dir);
    applyGlobal();
    if (it.p.id === "camera" && !demo) openCamera().catch(e => console.warn(e));
  }

  function act(action) {
    if (action === "nextMode") setMode(modeIndex + 1);
    else if (action === "prevMode") setMode(modeIndex - 1);
    else if (action === "menu") { menuOpen = !menuOpen; showHud(menuOpen ? 10 : 0); }
    else if (action === "nextItem") { if (menuOpen) itemIndex = (itemIndex + 1) % items().length; else menuOpen = true; showHud(10); }
    else if (action === "up" || action === "down") { if (!menuOpen) menuOpen = true; else changeItem(action === "up" ? 1 : -1); showHud(10); }
    else if (action === "pulse") mode().pulse?.();
    else if (action === "view") { App.step("global", GLOBAL[0], 1); showHud(1.5); }
    else if (action === "pad") $("pad").hidden = !$("pad").hidden;
  }

  // ---------- לולאת הציור ----------

  function frame(ms) {
    requestAnimationFrame(frame);
    const t = ms / 1000;
    const dt = Math.max(0.001, Math.min(t - last, 0.1));
    last = t;

    let source, newFrame = true;
    if (demo) {
      demo.draw(t);
      source = demo.canvas;
    } else {
      if (video.readyState < 2) return;
      source = video;
      newFrame = video.currentTime !== lastVideoTime;
      lastVideoTime = video.currentTime;
    }
    const gl = GL.gl;
    if (newFrame) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cameraTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    if (t - lastMotion > 0.1) {
      measureMotion(source, t - lastMotion);
      lastMotion = t;
    }

    Input.pollGamepad();
    const env = { camera: cameraTex, dt, newFrame, motion, level: Sound.level(), rotation: Input.rotation };
    const params = App.params(mode().id, mode().params);
    let image;
    try {
      image = mode().render(env, params);
    } catch (e) {
      console.error(e);
      $("error").textContent = e.message;
      image = cameraTex;
    }
    Sound.current?.update(env, params);

    const now = performance.now() / 1000;
    if (menuOpen && now > hudUntil) menuOpen = false;
    View.hudAlpha = now < hudUntil ? 1 : 0;
    if (View.hudAlpha && (hudDirty || now - lastHud > 0.25)) {
      drawHud();
      lastHud = now;
    }
    View.show(image, {
      vr: global("view") === 0 ? 1 : 0,
      sep: global("sep"), size: global("size"), lens: global("lens"), zoom: global("zoom"),
      mirror: global("mirror"),
      aspect: demo ? 16 / 9 : video.videoWidth / video.videoHeight
    });
  }

  // ---------- התחלה ----------

  let wakeLock = null;
  async function keepAwake() {
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch (e) { /* לא נתמך */ }
  }

  async function start(useDemo) {
    $("error").textContent = "";
    try {
      // מסך מלא לרוחב, כמו שצריך במשקפת (חייב לקרות מיד אחרי הלחיצה)
      if (matchMedia("(pointer: coarse)").matches) {
        document.documentElement.requestFullscreen?.()
          .then(() => screen.orientation?.lock?.("landscape"))
          .catch(() => {});
      }
      GL.init($("screen"));
      View.init($("screen"));
      cameraTex = GL.texture();
      let micStream = null;
      if (useDemo) {
        demo = demoSource();
        App.values["global.view"] = App.values["global.view"] ?? 1;
      } else {
        await openCamera();
        cameras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
        GLOBAL.find(p => p.id === "camera").options = ["אוטומטית", ...cameras.map((c, i) => c.label || "מצלמה " + (i + 1))];
        micStream = await openMic();
      }
      try { await Sound.init(micStream); } catch (e) { console.warn("audio", e); }
      await Input.startMotion();
      applyGlobal();
      keepAwake();
      $("start").hidden = true;
      $("pad").hidden = false;
      const saved = App.modes.findIndex(m => m.id === App.values.mode);
      setMode(Math.max(0, saved));
      last = performance.now() / 1000;
      requestAnimationFrame(frame);
    } catch (e) {
      console.error(e);
      $("error").textContent = "לא הצלחתי להתחיל: " + e.message;
    }
  }

  App.load();
  Input.init(act, () => menuOpen);
  $("startBtn").onclick = () => start(false);
  $("demoBtn").onclick = () => start(true);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && wakeLock) keepAwake(); });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
