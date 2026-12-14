"use strict";
// ראש הולוגרמה, בנוי מאפס סביב הדגם head.obj (ראו headmodel.js).
// הרשת האמיתית של הדגם מוחלקת (Catmull-Clark) ומוצגת כרשת חוטים צפופה עם נקודות בקודקודים,
// קווי מתאר בוהקים וטבעת סריקה. בתוכה מוח, ובמקום עיניים יש שני כדורי אור שמהם יוצאות
// תעלות מתחת למוח, אל החלק האחורי, ואז מתפתלות בתוך המוח עם נקודות חשמל צבעוניות.

const HoloHead = {
  LEVELS: 2,               // רמות חלוקה (2 = צפוף כמו ברפרנס, 1 = קל יותר לטלפון)
  PIVOT_Y: 130,            // נקודת ההנהון (אמצע הצוואר)
  CENTER_Y: 88,            // נקודה שממופה למרכז התצוגה
  M: null,

  // ---------- חלוקה והחלקה של Catmull-Clark על מצולעים ----------
  subdivide(V, F, blend) {
    const nv = V.length, key = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
    const edges = new Map();
    F.forEach((f, fi) => {
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length], k = key(a, b);
        let e = edges.get(k);
        if (!e) { e = { a, b, faces: [] }; edges.set(k, e); }
        e.faces.push(fi);
      }
    });
    const FP = F.map(f => [0, 1, 2].map(k => f.reduce((s, i) => s + V[i][k], 0) / f.length));
    const vFaces = Array.from({ length: nv }, () => []), vEdges = Array.from({ length: nv }, () => []);
    F.forEach((f, fi) => f.forEach(i => vFaces[i].push(fi)));
    for (const e of edges.values()) { vEdges[e.a].push(e); vEdges[e.b].push(e); }

    const out = [];
    for (let i = 0; i < nv; i++) {                         // קודקודים קיימים, מוזזים
      const P = V[i], n = vFaces[i].length, bEdges = vEdges[i].filter(e => e.faces.length === 1);
      let cc;
      if (bEdges.length >= 2) {
        const nb = bEdges.slice(0, 2).map(e => V[e.a === i ? e.b : e.a]);
        cc = [0, 1, 2].map(k => (6 * P[k] + nb[0][k] + nb[1][k]) / 8);
      } else {
        const Fm = [0, 1, 2].map(k => vFaces[i].reduce((s, fi) => s + FP[fi][k], 0) / n);
        const Rm = [0, 1, 2].map(k => vEdges[i].reduce((s, e) => s + (V[e.a][k] + V[e.b][k]) / 2, 0) / vEdges[i].length);
        cc = [0, 1, 2].map(k => (Fm[k] + 2 * Rm[k] + (n - 3) * P[k]) / n);
      }
      out.push(P.map((x, k) => x + (cc[k] - x) * blend));
    }
    const ep = new Map();
    for (const [k, e] of edges) {                          // נקודות על הקצוות
      const mid = [0, 1, 2].map(c => (V[e.a][c] + V[e.b][c]) / 2);
      const cc = e.faces.length === 2 ? [0, 1, 2].map(c => (V[e.a][c] + V[e.b][c] + FP[e.faces[0]][c] + FP[e.faces[1]][c]) / 4) : mid;
      ep.set(k, out.length);
      out.push(mid.map((x, c) => x + (cc[c] - x) * blend));
    }
    const fp0 = out.length;
    FP.forEach(p => out.push(p));                          // נקודות במרכז הפאות
    const NF = [];
    F.forEach((f, fi) => {
      const n = f.length;
      for (let i = 0; i < n; i++) NF.push([f[i], ep.get(key(f[i], f[(i + 1) % n])), fp0 + fi, ep.get(key(f[(i + n - 1) % n], f[i]))]);
    });
    return { V: out, F: NF };
  },

  // קצוות ייחודיים עם הפאות הצמודות, ומאגרים לשימוש בכל פריים
  prepare(V, F) {
    const map = new Map(), a = [], b = [], f1 = [], f2 = [];
    F.forEach((f, fi) => {
      for (let i = 0; i < f.length; i++) {
        const u = f[i], w = f[(i + 1) % f.length], k = u < w ? u * 65536 + w : w * 65536 + u, e = map.get(k);
        if (e === undefined) { map.set(k, a.length); a.push(u); b.push(w); f1.push(fi); f2.push(-1); }
        else f2[e] = fi;
      }
    });
    return { V, F, a, b, f1, f2, buf: new Float32Array(V.length * 6), front: new Uint8Array(F.length), lit: new Float32Array(F.length), vf: new Uint8Array(V.length) };
  },

  // קו מתפתל (Catmull-Rom) דרך נקודות עוגן. ההתפתלות מתחילה אחרי החלק הראשון
  winding(anchors, phase, from) {
    const P = anchors, pts = [], per = 8;
    const at = i => P[Math.min(P.length - 1, Math.max(0, i))];
    for (let i = 0; i < P.length - 1; i++) {
      for (let s = 0; s < per; s++) {
        const u = s / per, p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
        pts.push([0, 1, 2].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u * u + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u * u * u)));
      }
    }
    pts.push(P[P.length - 1]);
    return pts.map((p, i) => {
      const u = i / (pts.length - 1), w = Math.min(1, Math.max(0, (u - from) / 0.3)) * 6;
      return [p[0] + w * Math.sin(u * 41 + phase), p[1] + w * Math.cos(u * 33 + phase * 1.3), p[2] + w * Math.sin(u * 27 + phase * 0.7)];
    });
  },

  along(pts, u) {
    let total = 0;
    const seg = [];
    for (let i = 1; i < pts.length; i++) {
      const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      seg.push(l); total += l;
    }
    let d = Math.min(Math.max(u, 0), 1) * total;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i]) { const k = seg[i] ? d / seg[i] : 0; return pts[i].map((v, n) => v + (pts[i + 1][n] - v) * k); }
      d -= seg[i];
    }
    return pts[pts.length - 1];
  },

  build() {
    const D = HeadModel;
    let cur = { V: D.verts, F: D.faces }, dotCount = D.verts.length;
    for (let l = 0; l < this.LEVELS; l++) {
      cur = this.subdivide(cur.V, cur.F, 0.7);
      if (l === 0) dotCount = cur.V.length;
    }
    const head = this.prepare(cur.V, cur.F);
    head.dotCount = dotCount;

    // מוח: אליפסואיד מחוספס עם חריץ בין ההמיספרות, גדול ויורד גם כלפי מטה
    const noise = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
    const K = 10, MM = 20, BV = [], BF = [];
    for (let k = 0; k <= K; k++) {
      const phi = -Math.PI / 2 + k * Math.PI / K;
      for (let j = 0; j < MM; j++) {
        const th = j / MM * Math.PI * 2;
        let n = k === 0 || k === K ? 1 : 0.88 + 0.24 * (0.6 * noise(k, j) + 0.4 * noise(k * 2.3, j * 1.7));
        if (k > 0 && k < 4 && (j === 0 || j === MM / 2)) n *= 0.84;
        const flat = Math.sin(phi) > 0.5 ? 0.85 : 1;
        BV.push([56 * Math.cos(phi) * Math.sin(th) * n, -33 + 38 * Math.sin(phi) * n * flat, -9 + 62 * Math.cos(phi) * Math.cos(th) * n]);
      }
    }
    for (let k = 0; k < K; k++) for (let j = 0; j < MM; j++) {
      const a = k * MM + j, b = k * MM + (j + 1) % MM, c = (k + 1) * MM + j, d = (k + 1) * MM + (j + 1) % MM;
      BF.push([a, b, c], [b, d, c]);
    }
    const brain = this.prepare(BV, BF);

    // תעלות: מכדורי האור, מתחת למוח, אל החלק האחורי, ושם עולות ונכנסות להתפתל בתוך המוח
    const channels = [];
    D.eyes.forEach((E, idx) => {
      const sd = idx === 0 ? -1 : 1;
      channels.push(this.winding([E, [sd * 26, 22, 56], [sd * 22, 30, 24], [sd * 18, 30, -8], [sd * 14, 24, -36], [sd * 10, 8, -56], [sd * 8, -14, -70], [sd * 6, -24, -56], [-sd * 14, -30, -36], [-sd * 30, -24, -14], [-sd * 6, -36, 12], [sd * 24, -32, 32]], idx * 2.1, 0.3));
      channels.push(this.winding([E, [sd * 32, 20, 52], [sd * 34, 28, 20], [sd * 28, 28, -12], [sd * 24, 20, -40], [sd * 22, 2, -58], [sd * 24, -20, -66], [sd * 30, -30, -44], [sd * 12, -26, -20], [sd * 38, -20, 2], [sd * 18, -34, 26]], idx * 2.1 + 1.4, 0.3));
    });
    return { head, brain, channels, eyes: D.eyes };
  },

  // ---------- ציור ----------
  // cx, cy: מרכז התצוגה. scale: גודל. alpha: שקיפות כללית
  draw(ctx, time, cx, cy, scale, alpha) {
    const M = this.M || (this.M = this.build());
    const PY = this.PIVOT_Y, CY = this.CENTER_Y;
    const cycle = time % 3.2;
    const nod = cycle < 1.8 ? Math.max(0, Math.sin(2 * Math.PI * cycle / 0.9)) : 0;
    const psi = nod * 0.3, yaw = 0.55 + 0.3 * Math.sin(time * 0.5);
    const cyw = Math.cos(yaw), syw = Math.sin(yaw);
    const L = [-0.4, -0.5, 0.77], ln = Math.hypot(...L);
    const glow = "rgba(80,230,255,0.95)", pulse = 0.7 + 0.3 * Math.sin(time * 3.1);
    const scanY = -80 + ((time * 0.45) % 1.15) * 330;
    const colors = ["#52f4ff", "#ff5ce1", "#ffe45c", "#6bff9a", "#ff9a52"];

    // הנהון סביב הצוואר (הצוואר התחתון נשאר במקום), סיבוב סביב ציר אנכי, והקרנה בפרספקטיבה
    const tf = (p, out, o, bend) => {
      const a = bend ? psi * Math.min(1, Math.max(0, 1 - (p[1] - PY) / 120)) : psi, c1 = Math.cos(a), s1 = Math.sin(a);
      const y1 = (p[1] - PY) * c1 + p[2] * s1 + PY, z1 = -(p[1] - PY) * s1 + p[2] * c1;
      const x2 = p[0] * cyw + z1 * syw, z2 = -p[0] * syw + z1 * cyw, k = 900 / (900 - z2);
      out[o] = cx + x2 * scale * k; out[o + 1] = cy + (y1 - CY) * scale * k; out[o + 2] = z2; out[o + 3] = k; out[o + 4] = x2; out[o + 5] = y1;
    };
    const tmp = new Float32Array(6);
    const project = p => { tf(p, tmp, 0, false); return [tmp[0], tmp[1], tmp[2], tmp[3]]; };

    // רשת חוטים: מחשבים פאות פונות, תאורה וקצוות לפי קטגוריה
    const wire = (S, opts) => {
      const B = S.buf, V = S.V, F = S.F;
      for (let i = 0; i < V.length; i++) tf(V[i], B, i * 6, opts.bend);
      S.vf.fill(0);
      for (let fi = 0; fi < F.length; fi++) {
        const f = F[fi], A = f[0] * 6, Bq = f[1] * 6, C = f[2] * 6;
        const ux = B[Bq + 4] - B[A + 4], uy = B[Bq + 5] - B[A + 5], uz = B[Bq + 2] - B[A + 2];
        const vx = B[C + 4] - B[A + 4], vy = B[C + 5] - B[A + 5], vz = B[C + 2] - B[A + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz) || 1;
        S.front[fi] = nz > 0 ? 1 : 0;
        S.lit[fi] = (nx * L[0] + ny * L[1] + nz * L[2]) / (len * ln);
        if (nz > 0) for (const i of f) S.vf[i] = 1;
      }
      const lines = [new Path2D(), new Path2D(), new Path2D(), new Path2D()], back = new Path2D(), band = new Path2D(), rim = new Path2D(), dots = new Path2D();
      const fills = [new Path2D(), new Path2D(), new Path2D()], fade = [new Path2D(), new Path2D(), new Path2D()];
      if (opts.fill) {
        for (let fi = 0; fi < F.length; fi++) {
          if (!S.front[fi]) continue;
          const f = F[fi], p = fills[Math.min(2, Math.floor(Math.max(0, S.lit[fi]) * 3))];
          p.moveTo(B[f[0] * 6], B[f[0] * 6 + 1]);
          for (let i = 1; i < f.length; i++) p.lineTo(B[f[i] * 6], B[f[i] * 6 + 1]);
          p.closePath();
        }
      }
      for (let e = 0; e < S.a.length; e++) {
        const a = S.a[e], b = S.b[e], f1 = S.f1[e], f2 = S.f2[e];
        const fr1 = S.front[f1] === 1, fr2 = f2 >= 0 && S.front[f2] === 1;
        const ym = (V[a][1] + V[b][1]) / 2;
        let path;
        if (opts.neck && ym > 150) {                    // הצוואר דוהה כלפי מטה
          if (!fr1 && !fr2) continue;
          const lv = Math.floor(Math.min(1, (ym - 150) / 95) * 3);
          if (lv >= 3) continue;
          path = fade[lv];
        } else if (!fr1 && !fr2) path = back;
        else if (!(fr1 && fr2)) path = rim;
        else if (Math.abs(ym - scanY) < 3.5) path = band;
        else path = lines[Math.min(3, Math.floor(Math.max(0, (S.lit[f1] + (f2 >= 0 ? S.lit[f2] : S.lit[f1])) / 2) * 4))];
        path.moveTo(B[a * 6], B[a * 6 + 1]); path.lineTo(B[b * 6], B[b * 6 + 1]);
      }
      if (opts.dots) for (let i = 0; i < S.dotCount; i++) if (S.vf[i] && V[i][1] < 150) dots.rect(B[i * 6] - 1.2, B[i * 6 + 1] - 1.2, 2.4, 2.4);
      return { lines, back, band, rim, dots, fills, fade };
    };

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineJoin = "round";

    // הראש והצוואר
    const H = wire(M.head, { fill: true, dots: true, bend: true, neck: true });
    [0.016, 0.04, 0.075].forEach((o, i) => { ctx.fillStyle = `rgba(60,200,255,${o * alpha})`; ctx.fill(H.fills[i]); });
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = `rgba(80,200,230,${0.1 * alpha})`;
    ctx.stroke(H.back);
    H.fade.forEach((p, i) => { ctx.strokeStyle = `rgba(70,230,255,${alpha * (0.7 - i * 0.25)})`; ctx.stroke(p); });
    [0.4, 0.6, 0.8, 1].forEach((o, i) => { ctx.strokeStyle = `rgba(70,235,255,${o * alpha})`; ctx.stroke(H.lines[i]); });
    ctx.shadowColor = glow;
    ctx.shadowBlur = 6;
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = `rgba(190,255,255,${0.95 * alpha})`;
    ctx.stroke(H.rim);
    ctx.shadowBlur = 8;
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = `rgba(215,255,255,${0.85 * alpha})`;
    ctx.stroke(H.band);
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(190,255,255,${0.75 * alpha})`;
    ctx.fill(H.dots);

    // המוח: הילה, משולשים מוארים עדינים וקווים ורדרדים פועמים
    const [bx, by, , bk] = project([0, -33, -9]);
    const halo = ctx.createRadialGradient(bx, by, 4, bx, by, 95 * scale * bk);
    halo.addColorStop(0, `rgba(255,110,230,${0.2 * alpha * pulse})`);
    halo.addColorStop(1, "rgba(255,110,230,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(bx - 120 * scale, by - 120 * scale, 240 * scale, 240 * scale);
    const R = wire(M.brain, { fill: true, dots: false });
    [0.04, 0.08, 0.14].forEach((o, i) => { ctx.fillStyle = `rgba(255,${110 + i * 30},230,${o * alpha * (0.6 + 0.4 * pulse)})`; ctx.fill(R.fills[i]); });
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(255,150,240,${0.12 * alpha})`;
    ctx.stroke(R.back);
    ctx.shadowColor = "rgba(255,90,230,0.9)";
    ctx.shadowBlur = 10;
    ctx.strokeStyle = `rgba(255,200,248,${alpha * (0.5 + 0.35 * pulse)})`;
    for (const p of [...R.lines, R.rim, R.band]) ctx.stroke(p);

    // תעלות ונקודות חשמל
    ctx.shadowBlur = 5;
    ctx.shadowColor = glow;
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = `rgba(140,240,255,${alpha * 0.5})`;
    for (const ch of M.channels) {
      ctx.beginPath();
      ch.forEach((p, i) => { const q = project(p); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); });
      ctx.stroke();
    }
    M.channels.forEach((ch, i) => {
      for (let k = 0; k < 5; k++) {
        const base = (time * (0.16 + (i % 3) * 0.03) + k / 5 + i * 0.13) % 1, color = colors[(i + k) % colors.length];
        for (let j = 0; j < 6; j++) {
          const u = base - j * 0.012;
          if (u < 0) continue;
          const q = project(this.along(ch, u));
          ctx.globalAlpha = alpha * (1 - j / 6) * (j ? 0.5 : 1);
          ctx.fillStyle = color;
          ctx.shadowColor = color;
          ctx.shadowBlur = j ? 4 : 12;
          ctx.beginPath(); ctx.arc(q[0], q[1], (j ? 2 : 3.4) * scale * q[3], 0, Math.PI * 2); ctx.fill();
        }
      }
    });
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;

    // במקום עיניים: כדורי אור. הילה רחבה, גוף כדור מוצל עם ברק, וטבעת דקה
    for (const eye of M.eyes) {
      const q = project(eye), r = 8 * scale * q[3], vis = q[2] > -25 ? 1 : 0.5;
      const aura = ctx.createRadialGradient(q[0], q[1], r * 0.5, q[0], q[1], r * 4.2);
      aura.addColorStop(0, `rgba(120,245,255,${0.55 * alpha * vis})`);
      aura.addColorStop(0.4, `rgba(60,200,255,${0.18 * alpha * vis})`);
      aura.addColorStop(1, "rgba(60,200,255,0)");
      ctx.fillStyle = aura;
      ctx.beginPath(); ctx.arc(q[0], q[1], r * 4.2, 0, Math.PI * 2); ctx.fill();
      const orb = ctx.createRadialGradient(q[0] - r * 0.35, q[1] - r * 0.4, r * 0.1, q[0], q[1], r);
      orb.addColorStop(0, `rgba(255,255,255,${alpha * vis})`);
      orb.addColorStop(0.35, `rgba(170,250,255,${alpha * vis})`);
      orb.addColorStop(1, `rgba(40,170,255,${0.8 * alpha * vis})`);
      ctx.fillStyle = orb;
      ctx.shadowColor = glow;
      ctx.shadowBlur = 18;
      ctx.beginPath(); ctx.arc(q[0], q[1], r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = `rgba(210,255,255,${0.7 * alpha * vis})`;
      ctx.beginPath(); ctx.arc(q[0], q[1], r * 1.35, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }
};
