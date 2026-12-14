"use strict";
// מחבר הכול. זרימת ההופעה: המצלמה נדלקת מיד ← פתיח הולוגרפי ← "הנהן פעמיים" ← המצבים.
// בהופעה: הנהון כפול = המצב הבא. הגדרות: לחיצה על המסך פותחת לוח מגע.

(() => {
  const $ = id => document.getElementById(id);
  const SHOW_ORDER = ["trails", "slow", "echo"];      // סדר המצבים בהופעה
  const SHOW_DEFAULT = { trails: true, slow: true, echo: true };
  const RES = [[1920, 1080], [2560, 1440], [3840, 2160], [1280, 720]];

  const GLOBAL = [
    { id: "cast", name: "שידור לאתר הצופה", options: ["כבוי", "פעיל"], value: 0 },
    { id: "view", name: "תצוגה", options: ["משקפת VR", "מסך אחד"], value: 0 },
    { id: "volume", name: "עוצמת שמע", min: 0, max: 1, step: 0.05, value: 0.6 },
    { id: "sharp", name: "חדות תמונה", min: 0, max: 1.5, step: 0.1, value: 0.6 },
    { id: "sep", name: "מרחק בין העיניים", min: -0.4, max: 0.4, step: 0.02, value: 0 },
    { id: "size", name: "גודל התמונה", min: 0.5, max: 1.4, step: 0.05, value: 0.95 },
    { id: "lens", name: "תיקון עדשות", min: 0, max: 0.6, step: 0.02, value: 0.2 },
    { id: "zoom", name: "זום", min: 0.6, max: 2, step: 0.05, value: 1 },
    { id: "mirror", name: "תמונת מראה", options: ["כבוי", "פועל"], value: 0 },
    { id: "resolution", name: "רזולוציית מצלמה", options: ["1080p", "1440p", "4K", "720p"], value: 0 },
    { id: "lensType", name: "עדשה", options: ["1x ראשית", "0.5x רחבה"], value: 0 },
    { id: "camera", name: "מצלמה", options: ["אוטומטית"], value: 0 },
    { id: "micDevice", name: "מיקרופון", options: ["אוטומטי"], value: 0 },
    { id: "clean", name: "ניקוי רעש", min: 0, max: 1, step: 0.1, value: 0.4 },
    { id: "gestures", name: "הנהונים", options: ["פועל", "כבוי"], value: 0 },
    { id: "nod", name: "רגישות הנהון (נמוך = רגיש יותר)", min: 5, max: 30, step: 1, value: 11 },
    { id: "tilt", name: "החלפת מצב בהטיית ראש", options: ["כבוי", "פועל"], value: 0 },
    { id: "flip", name: "כיוון הטיה", options: ["רגיל", "הפוך"], value: 0 },
    { id: "strength", name: "חדות הטיה נדרשת", min: 8, max: 35, step: 1, value: 16 },
    { id: "intro", name: "פתיח STUDIO 7 אחרי ההנהון הראשון", options: ["פועל", "כבוי"], value: 0 }
  ];
  const find = id => GLOBAL.find(p => p.id === id);
  const global = id => App.get("global", find(id));
  const showParam = id => ({ id: "in_" + id, name: id, options: ["בהופעה", "מחוץ להופעה"], value: SHOW_DEFAULT[id] === false ? 1 : 0 });
  const inShow = id => App.get("show", showParam(id)) === 0;

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;

  let stream = null, demo = null, cameraTex, cameras = [], mics = [], micStream = null, diag = "";
  let phase = "boot", phaseStart = 0, banner = null, panelOpen = false;
  let modeIndex = 0, activeMode = null;
  let last = 0, lastVideoTime = -1, lastMotion = 0, prevGray = null;
  const motion = { amount: 0, side: 0, spread: 0 };
  const small = Object.assign(document.createElement("canvas"), { width: 64, height: 36 });
  const smallCtx = small.getContext("2d", { willReadFrequently: true });
  const mode = () => App.modes[modeIndex];
  // כיסוי העדשה: בהירות ופרטים של התמונה, וכמה זמן היא מכוסה
  const lens = { mean: 0, std: 0, base: null, clear: 0, covered: 0, armed: false };

  // ---------- מצלמה ומיקרופון ----------

  async function openCamera() {
    const [w, h] = RES[global("resolution")];
    const chosen = cameras[global("camera") - 1];
    const base = { width: { ideal: w }, height: { ideal: h }, frameRate: { ideal: 30 } };
    const next = await navigator.mediaDevices.getUserMedia({
      video: chosen ? { ...base, deviceId: { exact: chosen.deviceId } } : { ...base, facingMode: { ideal: "environment" } }
    });
    stream?.getVideoTracks().forEach(t => t.stop());
    stream = next;
    video.srcObject = stream;
    await video.play();
    await applyLens();
  }

  // עדשה 1x או 0.5x: דרך הזום של המצלמה. אם אין זום מתחת ל-1, צריך לבחור מצלמה אחרת מהרשימה
  async function applyLens() {
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    const caps = track.getCapabilities?.() || {};
    const z = caps.zoom;
    if (z) {
      const wide = global("lensType") === 1;
      const want = wide ? z.min : Math.min(Math.max(1, z.min), z.max);
      await track.applyConstraints({ advanced: [{ zoom: want }] }).catch(() => {});
    }
    if (caps.focusMode?.includes("continuous")) await track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
    const s = track.getSettings?.() || {};
    diag = `${track.label || "מצלמה"} · ${video.videoWidth}×${video.videoHeight} · זום ${z ? z.min + "–" + z.max : "לא נתמך"}` +
      (global("lensType") === 1 && (!z || z.min >= 1) ? " · אין 0.5 בזום: נסה מצלמה אחרת מהרשימה" : "") +
      (s.zoom ? " · כעת " + (+s.zoom).toFixed(2) : "");
  }

  async function openMic() {
    const chosen = mics[global("micDevice") - 1];
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
          channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 },
          ...(chosen ? { deviceId: { exact: chosen.deviceId } } : {})
        }
      });
      micStream?.getTracks().forEach(t => t.stop());
      return (micStream = next);
    } catch (e) {
      console.warn("mic", e);
      return null;
    }
  }

  // מקור להדגמה ולבדיקות, בלי מצלמה
  function demoSource() {
    const c = Object.assign(document.createElement("canvas"), { width: 960, height: 540 });
    const g = c.getContext("2d");
    let covered = false;                    // לבדיקה: החזקת המקש C מדמה יד על העדשה
    addEventListener("keydown", e => { if (e.code === "KeyC") covered = true; });
    addEventListener("keyup", e => { if (e.code === "KeyC") covered = false; });
    return {
      canvas: c,
      draw(t) {
        if (covered) { g.fillStyle = "#050302"; g.fillRect(0, 0, 960, 540); return; }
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
    watchLens(gray, Math.min(dt, 0.2));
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

  // מסך הכניסה: מסתירים לרגע את העדשה ומשחררים. לפני ההסתרה צריך לראות תמונה רגילה,
  // כך שהמסך השחור של עליית המצלמה או טלפון שמונח על השולחן לא מפעילים
  function watchLens(gray, dt) {
    let sum = 0, sq = 0;
    for (const v of gray) { sum += v; sq += v * v; }
    lens.mean = sum / gray.length;
    lens.std = Math.sqrt(Math.max(0, sq / gray.length - lens.mean * lens.mean));
    if (phase !== "wait" || panelOpen) return;
    const dark = lens.mean < 35 || (lens.std < 20 && lens.base !== null && lens.mean < lens.base * 0.7);
    if (dark) {
      if (lens.armed) lens.covered += dt;
      lens.clear = 0;
      if (lens.covered > 6) { lens.armed = false; lens.covered = 0; }
      return;
    }
    if (lens.covered >= 0.5) { lens.covered = 0; lens.armed = false; beginIntro(); return; }
    lens.covered = 0;
    lens.base = lens.base === null ? lens.mean : lens.base + (lens.mean - lens.base) * 0.03;
    lens.clear += dt;
    if (lens.clear > 1.2) lens.armed = true;
  }

  // ---------- זרימת ההופעה ----------

  const showModes = () => {
    const list = SHOW_ORDER.filter(id => inShow(id)).map(id => App.modes.findIndex(m => m.id === id)).filter(i => i >= 0);
    return list.length ? list : App.modes.map((m, i) => i);
  };

  function enterMode(index, announce = true) {
    activeMode?.leave?.();
    modeIndex = index;
    activeMode = mode();
    try {
      activeMode.enter();
      Sound.use(activeMode);
    } catch (e) {
      console.error(e);
      $("gateMsg").textContent = e.message;
    }
    App.values.mode = activeMode.id;
    App.save();
    phase = "run";
    const list = showModes();
    if (announce) {
      banner = { en: activeMode.en || activeMode.name, index: Math.max(0, list.indexOf(index)) + 1, total: list.length, start: performance.now() / 1000 };
      Sound.cue("switch");
    }
  }

  function startShow() {
    Sound.cue("enter");
    enterMode(showModes()[0]);
  }

  function step(dir) {
    const list = showModes();
    const pos = list.indexOf(modeIndex);
    enterMode(list[(pos + dir + list.length * 2) % list.length]);
  }

  function act(action, source) {
    if (["nod2", "nextMode", "prevMode"].includes(action)) {
      // ראש ← פתיח ← ראש עם הסבר ← המצבים
      if (phase === "wait") { if (source !== "head") beginIntro(); }     // בכניסה: רק כיסוי עדשה (או מקש/שלט)
      else if (phase === "ready") startShow();
      else if (phase === "run") step(action === "prevMode" ? -1 : 1);
    }
    else if (action === "pulse") activeMode?.pulse?.();
    else if (action === "view") { App.step("global", find("view"), 1); refreshPanel(); }
    else if (action === "panel") togglePanel();
  }

  // ---------- לוח ההגדרות ----------

  function changed(scope, p) {
    applyGlobal();
    if (demo) return;
    if (p.id === "camera" || p.id === "resolution") openCamera().catch(e => console.warn(e)).then(refreshPanel);
    if (p.id === "lensType") applyLens().then(refreshPanel);
    if (p.id === "micDevice") openMic().then(s => s && Sound.setStream(s));
  }

  function field(scope, p) {
    if (p.options) {
      return { kind: "options", label: p.name, options: p.options, get: () => App.get(scope, p), set: i => { App.set(scope, p, i); changed(scope, p); } };
    }
    return { kind: "range", label: p.name, min: p.min, max: p.max, step: p.step, get: () => App.get(scope, p), set: v => { App.set(scope, p, v); changed(scope, p); } };
  }

  function sections() {
    const m = mode();
    return [
      {
        title: "מצבים (לחיצה מעבירה מיד)",
        items: [{
          kind: "buttons",
          buttons: App.modes.map((x, i) => ({ label: x.name, active: phase === "run" && i === modeIndex, onClick: () => { togglePanel(false); enterMode(i); } }))
        }, {
          kind: "buttons",
          buttons: [
            { label: "פתיח מחדש", onClick: () => { togglePanel(false); restartIntro(); } },
            { label: "המשך (כמו הנהון כפול)", onClick: () => { togglePanel(false); act("nod2"); } }
          ]
        }]
      },
      { title: "הגדרות של " + m.name, items: m.params.map(p => field(m.id, p)) },
      { title: "בהופעה (הנהון כפול עובר ביניהם)", items: App.modes.map(x => { const p = showParam(x.id); p.name = x.name; return field("show", p); }) },
      { title: "תמונה ומצלמה", items: ["view", "sharp", "lensType", "resolution", "camera", "zoom", "sep", "size", "lens", "mirror"].map(id => field("global", find(id))) },
      { title: "שידור לצופה", items: [field("global", find("cast")), { kind: "info", text: `קוד: ${Cast.code} · ${Cast.state}` }] },
      { title: "שמע", items: ["volume", "clean", "micDevice"].map(id => field("global", find(id))) },
      { title: "תנועות ראש", items: ["gestures", "nod", "tilt", "flip", "strength", "intro"].map(id => field("global", find(id))) },
      { title: "אבחון", items: [{ kind: "info", text: diag || "אין מצלמה (הדגמה)" }, { kind: "info", text: Sound.stereo ? `מיקרופון: סטריאו · כיוון אחרון ${Math.round(Sound.side * 100)} (מינוס=שמאל)` : "מיקרופון: מונו" }, { kind: "info", text: `בהירות ${Math.round(lens.mean)} · פרטים ${Math.round(lens.std)}` }, { kind: "info", text: "דגם הראש: head.obj (סופק על ידי יוצר הפרויקט)" }] }
    ];
  }

  function refreshPanel() { if (Panel.visible) Panel.render(); }

  function togglePanel(force) {
    panelOpen = force === undefined ? !panelOpen : force;
    Panel.show(panelOpen);
    applyGlobal();
  }

  // מה שנשלח לצופה: תמונת המצלמה (בהדגמה: הקנבס)
  let demoStream = null;
  const castSource = () => ({ stream: demo ? (demoStream ??= demo.canvas.captureStream(15)) : stream, wide: global("lensType") === 1 });

  function applyGlobal() {
    Cast.set(global("cast") === 1, castSource);
    Sound.setVolume(global("volume"));
    Sound.setClean(global("clean"));
    Input.options.enabled = global("gestures") === 0 && !panelOpen;
    Input.options.tilt = global("tilt") === 1;
    Input.options.flip = global("flip") === 1;
    Input.options.strength = global("strength");
    Input.options.nod = global("nod");
  }

  function restartIntro() {
    activeMode?.leave?.();
    activeMode = null;
    Sound.use({});
    banner = null;
    phase = "wait";                       // מצלמה רגילה לכיול, מחכה לכיסוי העדשה
    Object.assign(lens, { base: null, clear: 0, covered: 0, armed: false });
    phaseStart = performance.now() / 1000;
  }

  function beginIntro() {
    Sound.cue("tick");
    phase = global("intro") === 0 ? "intro" : "ready";
    phaseStart = performance.now() / 1000;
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
    if (phase === "intro" && t - phaseStart > Holo.INTRO) { phase = "ready"; phaseStart = t; }

    const env = {
      camera: cameraTex, dt, newFrame, motion, level: Sound.level(), rotation: Input.rotation,
      w: demo ? demo.canvas.width : video.videoWidth, h: demo ? demo.canvas.height : video.videoHeight
    };
    let image = cameraTex;                  // בפתיח ובהמתנה רואים את המציאות כמו שהיא
    if (phase === "run" && activeMode) {
      const params = App.params(activeMode.id, activeMode.params);
      try {
        image = activeMode.render(env, params);
      } catch (e) {
        console.error(e);
        $("gateMsg").textContent = e.message;
      }
      Sound.current?.update(env, params);
    }

    // כותרות הולוגרמה
    if (banner && t - banner.start > Holo.BANNER) banner = null;
    const shown = Holo.draw(View.hudCtx, {
      phase, t: t - phaseStart, time: t, banner: banner && { ...banner, t: t - banner.start },
      modes: showModes().map(i => App.modes[i]), soundLocked: Sound.ctx && Sound.ctx.state !== "running", covering: lens.covered >= 0.5
    });
    View.hudAlpha = shown ? 1 : 0;
    if (shown) View.uploadHud();

    View.show(image, {
      vr: global("view") === 0 ? 1 : 0,
      sep: global("sep"), size: global("size"), lens: global("lens"), zoom: global("zoom"),
      mirror: global("mirror"), sharp: global("sharp"),
      aspect: env.w / env.h
    });
  }

  // ---------- התחלה ----------

  let wakeLock = null;
  async function keepAwake() {
    try { wakeLock = await navigator.wakeLock?.request("screen"); } catch (e) { /* לא נתמך */ }
  }

  function gate(message) {
    $("gateMsg").textContent = message;
    $("gate").hidden = false;
  }

  async function start(useDemo) {
    $("gate").hidden = true;
    try {
      GL.init($("screen"));
      View.init($("screen"));
      cameraTex = GL.texture();
      let mic = null;
      if (useDemo) {
        demo = demoSource();
        App.values["global.view"] = App.values["global.view"] ?? 1;
      } else {
        await openCamera();
        cameras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput");
        find("camera").options = ["אוטומטית", ...cameras.map((c, i) => c.label || "מצלמה " + (i + 1))];
        await applyLens();
        mic = await openMic();
        mics = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput");
        find("micDevice").options = ["אוטומטי", ...mics.map((m, i) => m.label || "מיקרופון " + (i + 1))];
      }
      try { await Sound.init(mic); } catch (e) { console.warn("audio", e); }
      await Input.startMotion();
      applyGlobal();
      keepAwake();
      last = performance.now() / 1000;
      restartIntro();
      requestAnimationFrame(frame);
    } catch (e) {
      console.error(e);
      gate("לא הצלחתי להתחיל: " + e.message + "\nבדוק שאישרת מצלמה ומיקרופון.");
    }
  }

  // לחיצה קצרה על המסך: הפעם הראשונה פותחת את הקול, ואחר כך פותחת/סוגרת את ההגדרות
  let down = null;
  $("screen").addEventListener("pointerdown", e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  $("screen").addEventListener("pointerup", e => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12 || performance.now() - down.t > 600) return;
    down = null;
    if (!document.fullscreenElement && !matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
    if (Sound.ctx && Sound.ctx.state !== "running") { Sound.ctx.resume(); return; }
    togglePanel();
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && wakeLock) keepAwake(); });

  App.load();
  Panel.init($("panel"), sections);
  Input.init(act);
  $("gateBtn").onclick = () => start(false);
  $("demoBtn").onclick = () => start(true);
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  start(new URLSearchParams(location.search).has("demo"));     // המצלמה נדלקת מיד
})();
