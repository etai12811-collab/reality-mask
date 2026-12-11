"use strict";
// מצב 1: הילוך איטי. המציאות מאטה, ואחרי מספר שניות שנבחר מתאפסת בבת אחת להווה
(() => {
  // איכות: כמה גדולה כל תמונה בזיכרון, וכמה תמונות נשמרות
  const QUALITY = [{ long: 1280, frames: 130 }, { long: 960, frames: 220 }];
  let copy, mix, ring = null, out = null, key = "";
  let FW = 0, FH = 0, FRAMES = 0;
  let head = 0, count = 0, clock = 0, lastStore = 0, play = 0, fade = 1, settings = "", now = false;
  const state = { lag: 0, rate: 1, left: 0 };

  function setup() {
    copy = GL.program(`
      uniform sampler2D img; uniform vec2 res; out vec4 color;
      void main() { color = texture(img, gl_FragCoord.xy / res); }`);
    mix = GL.program(`
      uniform sampler2D a, b; uniform vec2 res; uniform float f, fade, progress;
      out vec4 color;
      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        vec3 c = mix(texture(a, uv).rgb, texture(b, uv).rgb, f) * fade;
        // סרגל דק: כמה זמן נשאר עד החזרה למציאות
        if (abs(uv.y - 0.9) < 0.004 && uv.x > 0.35 && uv.x < 0.65)
          c = mix(c, vec3(1.0), (uv.x - 0.35) / 0.3 < progress ? 0.8 : 0.2);
        color = vec4(c, 1.0);
      }`);
  }

  function release() {
    ring?.forEach(s => GL.release(s.target));
    GL.release(out);
    ring = out = null;
    key = "";
  }

  function allocate(env, quality) {
    release();
    const q = QUALITY[quality];
    [FW, FH] = GL.fit(env.w, env.h, q.long);
    FRAMES = q.frames;
    ring = Array.from({ length: FRAMES }, () => ({ target: GL.target(FW, FH), time: 0 }));
    out = GL.target(FW, FH);
    key = env.w + "x" + env.h + ":" + quality;
  }

  // המשבצת ה-i אחורה (0 = החדשה ביותר)
  const back = i => ring[(head - 1 - i + FRAMES * 2) % FRAMES];

  function reset() {
    head = count = 0;
    clock = play = lastStore = 0;
    fade = 0;                // עמעום קצר, כדי שהקפיצה להווה לא תבלבל
  }

  App.registerMode({
    id: "slow",
    name: "הילוך איטי",
    en: "SLOW MOTION",
    params: [
      { id: "speed", name: "מהירות", min: 0.1, max: 0.9, step: 0.05, value: 0.4 },
      { id: "period", name: "איפוס כל (שניות)", min: 3, max: 40, step: 1, value: 12 },
      { id: "quality", name: "תמונה", options: ["חדה", "חלקה"], value: 0 },
      { id: "style", name: "סגנון קול", options: ["מתכתי", "תת-ימי", "זכוכית"], value: 0 },
      { id: "wet", name: "עוצמת אפקט", min: 0, max: 1, step: 0.1, value: 0.5 }
    ],

    enter() {
      if (!copy) setup();
      reset();
      settings = "";
    },

    leave: release,
    pulse() { now = true; },     // כפתור ◎: חזרה מיידית להווה

    render(env, p) {
      if (key !== env.w + "x" + env.h + ":" + p.quality) { allocate(env, p.quality); reset(); }
      const next = p.speed + ":" + p.period;
      if (now || (settings && next !== settings) || clock >= p.period) reset();
      now = false;
      settings = next;
      clock += env.dt;

      // ככל שהמחזור ארוך יותר שומרים פחות תמונות בשנייה, כדי שהזיכרון יספיק
      const fps = Math.min(30, (FRAMES - 10) / (p.period * (1 - p.speed) + 0.5));
      if (!count || clock - lastStore >= 1 / fps - 0.004) {
        const slot = ring[head];
        GL.draw(copy, { img: env.camera, res: [FW, FH] }, slot.target);
        slot.time = clock;
        head = (head + 1) % FRAMES;
        count = Math.min(count + 1, FRAMES);
        lastStore = clock;
      }

      play = Math.min(play + env.dt * p.speed, clock);
      state.rate = p.speed;
      state.lag = clock - play;
      state.left = Math.max(0, p.period - clock);
      fade = Math.min(1, fade + env.dt * 3);

      let i = 0;
      while (i < count - 1 && back(i).time > play) i++;
      const a = back(i), b = back(Math.max(0, i - 1));
      let f = b.time > a.time ? Math.min(1, Math.max(0, (play - a.time) / (b.time - a.time))) : 0;
      f = Math.min(1, Math.max(0, (f - 0.3) / 0.4));   // מעבר קצר בין תמונות, כדי למעט בכפילויות
      GL.draw(mix, { a: a.target.tex, b: b.target.tex, f, fade, progress: clock / p.period, res: [FW, FH] }, out);
      return out.tex;
    },

    status: () => "בעבר: " + state.lag.toFixed(1) + " · איפוס בעוד " + Math.ceil(state.left),

    audio(kit) {
      const { ctx, input, out: dest, node } = kit;
      // בלי worklet נשארים עם האפקט בלבד, בלי האטה
      const stretch = kit.worklets ? node("stretch") : node("gain");
      input.connect(stretch);
      const dry = node("gain");
      stretch.connect(dry).connect(dest);
      // חלל רחב ונעים מאחורי הכול
      const space = node("gain", { gain: 0.25 });
      stretch.connect(kit.reverb(2.8)).connect(space).connect(dest);

      // מתכתי: שני מסנני מסרק קצרים, מרוככים
      const metal = node("gain", { gain: 0 });
      const soften = node("filter", { type: "lowpass", frequency: 5200 });
      for (const time of [0.0063, 0.0097]) {
        const d = node("delay", { delayTime: time });
        const fb = node("gain", { gain: 0.66 });
        stretch.connect(d);
        d.connect(fb).connect(d);
        d.connect(soften);
      }
      soften.connect(metal).connect(dest);

      // תת-ימי: מסנן נמוך שמתנדנד
      const water = node("gain", { gain: 0 });
      const low = node("filter", { type: "lowpass", frequency: 700, Q: 5 });
      const lfo = node("osc", { frequency: 0.5 });
      const depth = node("gain", { gain: 300 });
      lfo.connect(depth).connect(low.frequency);
      stretch.connect(low).connect(water).connect(dest);
      water.connect(kit.reverb(3.5)).connect(dest);

      // זכוכית: תדרים גבוהים עם חלל ארוך
      const glass = node("gain", { gain: 0 });
      const high = node("filter", { type: "highpass", frequency: 800 });
      stretch.connect(high).connect(glass).connect(kit.reverb(4)).connect(dest);

      let last = "";
      return {
        update(env, p) {
          if (kit.worklets) stretch.port.postMessage({ lag: state.lag, rate: state.rate, grain: p.style === 2 });
          const k = p.style + ":" + p.wet;
          if (k === last) return;
          last = k;
          const t = ctx.currentTime;
          const level = [0.35, 0.9, 0.9][p.style];
          [metal, water, glass].forEach((g, i) => g.gain.setTargetAtTime(i === p.style ? p.wet * level : 0, t, 0.08));
          dry.gain.setTargetAtTime(1 - p.wet * 0.6, t, 0.08);
        }
      };
    }
  });
})();
