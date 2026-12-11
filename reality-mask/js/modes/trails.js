"use strict";
// מצב: שובלים. הדומם חד לגמרי, והנע מרצד: כל פיקסל בתנועה מציג רגע אחר מהשניות האחרונות.
// אין מריחה בכלל: כל פיקסל הוא פיקסל חד מפריים אמיתי, והריצוד נוצר מערבוב רגעים
(() => {
  const LAYERS = 28;
  let W = 0, H = 0, history = null, hfb = null, out = null, bg = null;
  let copy, bgStep, show;
  let head = 0, filled = 0, bgIndex = 0, fresh = true, vanish = 0, lastStyle = -1, frameNo = 0;
  let lastRecord = 0, fps = 30;

  function setup() {
    copy = GL.program(`
      uniform sampler2D img; uniform vec2 res; out vec4 color;
      void main() { color = texture(img, gl_FragCoord.xy / res); }`);
    // רקע דומם: זז בצעדים קטנים אל מה שרואים רוב הזמן (קירוב לחציון), ולכן מי שרק עובר לא נשאר בו
    bgStep = GL.program(`
      uniform sampler2D cur, back; uniform float rate; uniform vec2 res; out vec4 color;
      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        vec3 b = texture(back, uv).rgb;
        color = vec4(b + clamp(texture(cur, uv).rgb - b, vec3(-rate), vec3(rate)), 1.0);
      }`);
    show = GL.program(`
      uniform highp sampler2DArray hist;
      uniform sampler2D bg;
      uniform vec2 res;
      uniform float head, filled, frames, th, vanish, seed, amount;
      uniform int style;
      out vec4 color;
      const float LAYERS = ${LAYERS}.0;

      float hash(vec2 p, float k) {
        return fract(sin(dot(p + k, vec2(12.9898, 78.233)) + seed) * 43758.5453);
      }
      vec3 past(vec2 uv, float lag) {
        lag = clamp(lag, 0.0, filled - 1.0);
        float layer = mod(head - floor(lag) + LAYERS * 2.0, LAYERS);
        return texture(hist, vec3(uv, layer)).rgb;
      }
      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        vec2 px = 3.0 / res;
        vec3 back = texture(bg, uv).rgb;

        // איפה יש תנועה: שינוי בין שני הפריימים האחרונים, מורחב מעט כדי לכסות את הקצוות
        float m = 0.0;
        for (int i = 0; i < 5; i++) {
          vec2 o = i == 0 ? vec2(0.0) : (i == 1 ? vec2(px.x, 0.0) : (i == 2 ? vec2(-px.x, 0.0) : (i == 3 ? vec2(0.0, px.y) : vec2(0.0, -px.y))));
          float d = length(past(uv + o, 0.0) - past(uv + o, 1.0));
          m = max(m, smoothstep(th, th * 2.2, d));
        }
        // ולפעמים גם מי שעבר כאן לאחרונה (אזור שבו הרקע שונה מהרגע הנוכחי)
        float behind = smoothstep(th * 1.5, th * 3.0, length(past(uv, 0.0) - back));
        float zone = max(m, behind * 0.6);

        vec3 c = past(uv, 0.0);
        float r1 = hash(gl_FragCoord.xy, 1.0), r2 = hash(gl_FragCoord.xy, 7.0), r3 = hash(gl_FragCoord.xy, 13.0);
        if (style == 0 || style == 3) {
          // ריצוד: כל פיקסל בתנועה בוחר רגע אקראי מתוך השובל
          if (r2 < zone * amount) c = past(uv, 1.0 + floor(r1 * r1 * frames));
        } else if (style == 1) {
          // ריצוד צבעוני: כל ערוץ צבע מרגע אחר
          float lr = r2 < zone * amount ? 1.0 + floor(r1 * r1 * frames) : 0.0;
          float lg = hash(gl_FragCoord.xy, 21.0) < zone * amount ? 1.0 + floor(hash(gl_FragCoord.xy, 5.0) * frames * 0.6) : 0.0;
          float lb = r3 < zone * amount ? 1.0 + floor(hash(gl_FragCoord.xy, 9.0) * frames) : 0.0;
          c = vec3(past(uv, lr).r, past(uv, lg).g, past(uv, lb).b);
        } else {
          // שובל חד: העתקים נפרדים של מה שזז, כמו צילום רב-חשיפה
          float stepLag = max(1.0, floor(frames / 5.0));
          float best = 0.0;
          for (int k = 0; k < 6; k++) {
            float lag = float(k) * stepLag;
            vec3 s = past(uv, lag);
            float score = length(s - back) * (1.0 - float(k) / 7.0) * (0.85 + 0.3 * hash(gl_FragCoord.xy, float(k) + 31.0));
            if (score > best && score > th * 1.6) { best = score; c = s; }
          }
        }

        // עיר נעלמת: מה שאינו חלק מהרקע נמחק בהדרגה
        float fg = smoothstep(th * 1.5, th * 3.0, length(c - back));
        c = mix(c, back, vanish * fg);
        color = vec4(c, 1.0);
      }`);
  }

  function release() {
    if (!history) return;
    const gl = GL.gl;
    gl.deleteTexture(history);
    gl.deleteFramebuffer(hfb);
    bg.forEach(t => GL.release(t));
    GL.release(out);
    history = null;
    W = H = 0;
  }

  function allocate(w, h) {
    release();
    const gl = GL.gl;
    [W, H] = [w, h];
    history = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, history);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, W, H, LAYERS);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
    hfb = gl.createFramebuffer();
    bg = [GL.target(W, H, true), GL.target(W, H, true)];
    out = GL.target(W, H);
    head = filled = 0;
    fresh = true;
  }

  function record(camera, now) {
    const gl = GL.gl;
    head = (head + 1) % LAYERS;
    filled = Math.min(LAYERS, filled + 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, hfb);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, history, 0, head);
    GL.draw(copy, { img: camera, res: [W, H] }, { fb: hfb, w: W, h: H });
    if (lastRecord) fps += (Math.min(60, 1 / Math.max(0.008, now - lastRecord)) - fps) * 0.1;
    lastRecord = now;
  }

  App.registerMode({
    id: "trails",
    name: "שובלים",
    en: "TRAILS",
    params: [
      { id: "style", name: "סגנון", options: ["ריצוד", "ריצוד צבעוני", "שובל חד (רב-חשיפה)", "עיר נעלמת"], value: 0 },
      { id: "len", name: "אורך השובל (שניות)", min: 0.1, max: 0.9, step: 0.05, value: 0.45 },
      { id: "amount", name: "כמה מרצד", min: 0.2, max: 1, step: 0.05, value: 0.85 },
      { id: "sens", name: "רגישות לתנועה", min: 0, max: 1, step: 0.05, value: 0.6 },
      { id: "fadeTime", name: "עיר נעלמת: שניות עד ריקה", min: 5, max: 90, step: 5, value: 25 },
      { id: "echo", name: "הד", min: 0, max: 1, step: 0.1, value: 0.7 },
      { id: "shatter", name: "רסיסי קול", min: 0, max: 1, step: 0.1, value: 0.5 }
    ],

    enter() {
      if (!copy) setup();
      fresh = true;
    },

    leave: release,
    pulse() { fresh = true; },       // מתחילים מחדש (לומד את הרקע מחדש)

    status: () => lastStyle === 3 ? "נעלמת: " + Math.round(vanish * 100) + "%" : "",

    render(env, p) {
      const [w, h] = GL.fit(env.w, env.h, 1280);
      if (w !== W || h !== H) allocate(w, h);
      const now = performance.now() / 1000;
      if (env.newFrame || !filled) record(env.camera, now);

      if (p.style !== lastStyle) fresh = true;
      lastStyle = p.style;
      if (p.style === 3 && (env.motion.spread > 0.4 || env.rotation > 25)) fresh = true;

      if (fresh) {
        for (const t of bg) GL.draw(copy, { img: env.camera, res: [W, H] }, t);
        bgIndex = 0;
        vanish = 0;
        fresh = false;
      } else {
        GL.draw(bgStep, { cur: env.camera, back: bg[bgIndex].tex, rate: Math.min(0.02, env.dt * 0.12), res: [W, H] }, bg[1 - bgIndex]);
        bgIndex = 1 - bgIndex;
        vanish = p.style === 3 ? Math.min(1, vanish + env.dt / p.fadeTime) : 0;
      }

      frameNo += 1;
      GL.draw(show, {
        hist: { array: history }, bg: bg[bgIndex].tex, res: [W, H],
        head, filled, frames: Math.max(1, Math.min(LAYERS - 2, p.len * fps)),
        th: 0.2 - 0.17 * p.sens, vanish, amount: p.amount,
        seed: (frameNo % 97) * 0.37, style: { int: p.style }
      }, out);
      return out.tex;
    },

    audio(kit) {
      const { ctx, input, out: dest, node, worklets } = kit;
      const dry = node("gain", { gain: 0.8 });
      input.connect(dry).connect(dest);

      // הד: ככל שיש יותר תנועה, הוא ארוך וחזק יותר, ונוטה לצד שבו זזים
      const send = node("gain", { gain: 0 });
      const delay = node("delay", { delayTime: 0.28 });
      const feedback = node("gain", { gain: 0 });
      const damp = node("filter", { type: "lowpass", frequency: 3200 });
      const pan = node("pan");
      input.connect(send).connect(delay).connect(damp);
      damp.connect(feedback).connect(delay);
      damp.connect(pan).connect(dest);
      pan.connect(kit.reverb(3)).connect(dest);

      const shatter = worklets ? node("shatter") : null;
      if (shatter) {
        const g = node("gain", { gain: 0.8 });
        input.connect(shatter).connect(g).connect(dest);
      }

      return {
        update(env, p) {
          const t = ctx.currentTime;
          const m = env.motion.amount;
          send.gain.setTargetAtTime(p.echo * Math.min(1, m * 1.5), t, 0.1);
          feedback.gain.setTargetAtTime(p.echo * Math.min(0.78, 0.25 + m), t, 0.3);
          pan.pan.setTargetAtTime(env.motion.side, t, 0.15);
          if (shatter) shatter.port.postMessage({ amount: p.shatter * Math.max(0, m - 0.25) * 1.4 });
        }
      };
    }
  });
})();
