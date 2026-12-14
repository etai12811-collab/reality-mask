"use strict";
// אתר הצופה: מצלמה מצד אחד, ובצד השני תכנית החדר והמרפסת עם מיקום הטלפון ואלומת אור לכיוון המבט
(() => {
  const PEER_LIB = "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js";
  const $ = id => document.getElementById(id);
  const canvas = $("plan"), g = canvas.getContext("2d");
  const [bx, by, bw, bh] = PLAN.box;
  // פתח הדלת נחשב סגור, כדי שהאלומה לא תברח החוצה
  const blockers = [...PLAN.segs.filter(s => s[5]), [0, 276, 225, 328, 238, 1]];
  const COLORS = ["#ffd84d", "#4fe3ff", "#6d8dff", "#ff6a5c", "#77838a"];
  const RANGE = 700;                              // אורך האלומה ביחידות התכנית

  // מה שראו, נשמר בשכבה נפרדת
  const seen = Object.assign(document.createElement("canvas"), { width: bw, height: bh });
  const sg = seen.getContext("2d");

  // מיקום הטלפון והכיוון שאליו הלובש פונה בהתחלה (על התכנית)
  const place = Object.assign({ x: 450, y: 450, angle: -100 }, JSON.parse(localStorage.getItem("reality-mask-viewer") || "{}"));
  const save = () => localStorage.setItem("reality-mask-viewer", JSON.stringify(place));

  let pose = null, zero = null, turn = 0, pitch = 0, demo = false, wide = null;
  let peer = null, conn = null, lastData = 0, wanted = "";

  // ---------- הציור ----------

  // המרחק עד הקיר הראשון בכיוון נתון
  function cast(x, y, angle, max) {
    const dx = Math.cos(angle), dy = Math.sin(angle);
    let best = max;
    for (const s of blockers) {
      const ex = s[3] - s[1], ey = s[4] - s[2];
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = ((s[1] - x) * ey - (s[2] - y) * ex) / den;
      const u = ((s[1] - x) * dy - (s[2] - y) * dx) / den;
      if (t > 0 && t < best && u >= -0.002 && u <= 1.002) best = t;
    }
    return best;
  }

  function cone() {
    const center = (place.angle + turn) * Math.PI / 180;
    const half = +$("fov").value / 2 * Math.PI / 180;
    // כשמסתכלים למטה או למעלה האלומה מתקצרת
    const range = RANGE * (1 - 0.85 * Math.min(1, Math.max(0, Math.abs(pitch) - 10) / 55));
    const path = new Path2D();
    path.moveTo(place.x, place.y);
    for (let i = 0; i <= 220; i++) {
      const a = center - half + 2 * half * i / 220;
      const d = cast(place.x, place.y, a, range);
      path.lineTo(place.x + Math.cos(a) * d, place.y + Math.sin(a) * d);
    }
    path.closePath();
    return path;
  }

  function lines(alpha, width) {
    g.globalAlpha = alpha;
    g.lineWidth = width;
    COLORS.forEach((color, kind) => {
      g.strokeStyle = color;
      g.beginPath();
      for (const s of PLAN.segs) if (s[0] === kind) { g.moveTo(s[1], s[2]); g.lineTo(s[3], s[4]); }
      g.stroke();
    });
    g.globalAlpha = 1;
  }

  function view() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const scale = Math.min(w / bw, h / bh);
    return { dpr, scale, x: (w - bw * scale) / 2, y: (h - bh * scale) / 2 };
  }

  function draw(ms) {
    requestAnimationFrame(draw);
    if (demo) { turn = 110 * Math.sin(ms / 2600); pitch = 12 * Math.sin(ms / 1900); }
    const v = view();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(v.scale * v.dpr, 0, 0, v.scale * v.dpr, (v.x - bx * v.scale) * v.dpr, (v.y - by * v.scale) * v.dpr);

    const light = cone();
    if (demo || pose) {
      sg.setTransform(1, 0, 0, 1, -bx, -by);
      sg.fillStyle = "#ffe9a8";
      sg.fill(light);
    }
    g.globalAlpha = 0.14;
    g.drawImage(seen, bx, by);
    g.globalAlpha = 1;
    lines(0.6, 1.6);

    const glow = g.createRadialGradient(place.x, place.y, 0, place.x, place.y, 460);
    glow.addColorStop(0, "rgba(255,236,170,0.6)");
    glow.addColorStop(1, "rgba(255,220,120,0.1)");
    g.fillStyle = glow;
    g.fill(light);
    g.save();
    g.clip(light);
    lines(1, 2.4);
    g.restore();

    // הטלפון: נקודה, חץ הכיוון ההתחלתי, והכיוון הנוכחי
    const arrow = (angle, length, color, dash) => {
      const a = angle * Math.PI / 180;
      g.strokeStyle = color; g.lineWidth = 3; g.setLineDash(dash);
      g.beginPath(); g.moveTo(place.x, place.y);
      g.lineTo(place.x + Math.cos(a) * length, place.y + Math.sin(a) * length);
      g.stroke(); g.setLineDash([]);
    };
    arrow(place.angle, 55, "rgba(127,231,255,0.7)", [6, 5]);
    arrow(place.angle + turn, 30, "#ffffff", []);
    g.fillStyle = "#fff";
    g.beginPath(); g.arc(place.x, place.y, 8, 0, 7); g.fill();
  }

  // ---------- מיקום בלחיצה, כיוון בגרירה ----------

  const point = e => {
    const v = view(), r = canvas.getBoundingClientRect();
    return { x: bx + (e.clientX - r.left - v.x) / v.scale, y: by + (e.clientY - r.top - v.y) / v.scale };
  };
  let dragging = null;
  canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture(e.pointerId);
    dragging = point(e);
    Object.assign(place, dragging);
    sg.setTransform(1, 0, 0, 1, 0, 0);
    sg.clearRect(0, 0, bw, bh);
  });
  canvas.addEventListener("pointermove", e => {
    if (!dragging) return;
    const p = point(e), dx = p.x - dragging.x, dy = p.y - dragging.y;
    if (Math.hypot(dx, dy) > 15) place.angle = Math.atan2(dy, dx) * 180 / Math.PI;
  });
  canvas.addEventListener("pointerup", () => { dragging = null; save(); clear(); });

  const clear = () => { sg.setTransform(1, 0, 0, 1, 0, 0); sg.clearRect(0, 0, bw, bh); };
  $("clear").onclick = clear;
  $("calibrate").onclick = () => { if (pose) zero = pose.h; turn = 0; clear(); };
  $("demo").onclick = () => {
    demo = !demo;
    $("demo").classList.toggle("active", demo);
    if (!demo) { turn = pitch = 0; }
    clear();
  };
  addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    if (e.code === "KeyH") document.querySelector("header").classList.toggle("hidden");
    if (e.code === "KeyF") document.documentElement.requestFullscreen?.();
    if (e.code === "KeyC") $("calibrate").click();
  });

  // ---------- חיבור לטלפון ----------

  const status = text => $("status").textContent = text;

  function receive(data) {
    lastData = performance.now();
    if (typeof data.wide === "boolean" && data.wide !== wide) {
      wide = data.wide;
      $("fov").value = wide ? 105 : 70;
    }
    if (!data.pose) { status("מחובר. אין נתוני תנועה מהטלפון"); return; }
    pose = data.pose;
    zero ??= pose.h;
    if (!demo) {
      turn = ((pose.h - zero + 540) % 360) - 180;
      pitch = pose.p;
    }
    status("מחובר");
  }

  function dial() {
    if (!peer?.open || !wanted) return;
    conn?.close();
    conn = peer.connect("rm7-cast-" + wanted, { reliable: false });
    conn.on("data", receive);
    lastData = performance.now();
  }

  async function connect() {
    wanted = $("code").value.trim().toLowerCase();
    if (!wanted) return status("צריך להקליד את הקוד שמופיע בטלפון");
    localStorage.setItem("reality-mask-viewer-code", wanted);
    status("מתחבר…");
    if (!window.Peer) {
      try {
        await new Promise((ok, fail) => document.head.append(Object.assign(document.createElement("script"), { src: PEER_LIB, onload: ok, onerror: fail })));
      } catch { return status("אין אינטרנט"); }
    }
    zero = null;
    if (peer) return dial();
    peer = new Peer();
    peer.on("open", dial);
    peer.on("call", call => {
      call.answer();
      call.on("stream", stream => { $("video").srcObject = stream; $("video").play().catch(() => {}); });
    });
    peer.on("disconnected", () => { if (!peer.destroyed) peer.reconnect(); });
    peer.on("error", e => status(e.type === "peer-unavailable" ? "הטלפון לא משדר עם הקוד הזה. מנסה שוב…" : "שגיאה: " + e.type));
  }

  // אם אין נתונים כמה שניות, מתחברים מחדש
  setInterval(() => { if (wanted && performance.now() - lastData > 6000) dial(); }, 2000);

  $("connect").onclick = connect;
  $("code").addEventListener("keydown", e => { if (e.key === "Enter") connect(); });
  $("code").value = new URLSearchParams(location.search).get("code") || localStorage.getItem("reality-mask-viewer-code") || "";
  if ($("code").value) connect();
  requestAnimationFrame(draw);
})();
