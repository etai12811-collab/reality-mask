"use strict";
// מצב 4: שברי מציאות. תנועה ורעש שוברים את המציאות לרסיסים מזמנים שונים,
// ושקט ויציבות מאחים אותה בחזרה. גם הקול מתפרק ומתאחה באותו חוק.
(() => {
  const LAYERS = 72, FPS = 15;
  let copy, show, history = null, fb = null, out = null;
  let W = 0, H = 0, head = 0, filled = 0, since = 0, broken = 0, seed = 1;

  function setup() {
    copy = GL.program(`
      uniform sampler2D img; uniform vec2 res; out vec4 color;
      void main() { color = texture(img, gl_FragCoord.xy / res); }`);
    show = GL.program(`
      uniform highp sampler2DArray hist;
      uniform vec2 res;
      uniform float head, filled, broken, count, seed;
      uniform int style;
      out vec4 color;
      const float LAYERS = ${LAYERS}.0;

      vec3 rnd(vec2 p) {
        vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
        return fract(sin(q + seed * 17.3) * 43758.5453);
      }
      // התמונה לפני age פריימים
      vec3 past(vec2 uv, float age) {
        float layer = mod(head - floor(min(age, filled - 1.0)) + LAYERS * 2.0, LAYERS);
        uv = 1.0 - abs(1.0 - mod(uv, 2.0));              // שוליים משתקפים
        return texture(hist, vec3(uv, layer)).rgb;
      }

      void main() {
        vec2 uv = gl_FragCoord.xy / res;
        float aspect = res.x / res.y;
        vec2 p = uv * vec2(aspect, 1.0) * count;
        vec3 c;

        if (style == 0) {                                // רסיסים (Voronoi)
          vec2 cell = floor(p), best = vec2(0.0), center = vec2(0.0);
          float d1 = 9.0, d2 = 9.0;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 n = cell + vec2(x, y);
            vec2 pos = n + rnd(n).xy;
            float d = length(p - pos);
            if (d < d1) { d2 = d1; d1 = d; best = n; center = pos; }
            else if (d < d2) d2 = d;
          }
          vec3 r = rnd(best + 3.1);
          vec2 middle = center / count / vec2(aspect, 1.0);
          float a = (r.x - 0.5) * 0.9 * broken;
          vec2 q = (uv - middle) * vec2(aspect, 1.0);
          q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q * (1.0 + (r.y - 0.5) * 0.6 * broken);
          vec2 s = middle + q / vec2(aspect, 1.0) + (r.xy - 0.5) * 0.18 * broken;
          c = past(s, r.z * r.z * LAYERS * broken);
          float seam = 1.0 - smoothstep(0.0, 0.025, d2 - d1);
          c = mix(c, vec3(0.75, 0.9, 1.0), seam * smoothstep(0.03, 0.35, broken) * 0.8);
        } else if (style == 1) {                         // פרוסות זמן
          float strip = floor(uv.x * count * 8.0);
          float wave = 0.5 + 0.5 * sin(strip * 0.23 + seed);
          vec3 r = rnd(vec2(strip, 1.0));
          vec2 s = uv + vec2(0.0, (r.y - 0.5) * 0.05 * broken);
          c = past(s, mix(uv.x, wave, 0.6) * LAYERS * broken);
        } else {                                         // שכבות: כל צבע מזמן אחר, וקווי המתאר מהעבר
          vec2 off = vec2(0.025 * broken, 0.0);
          float step_ = LAYERS * 0.28 * broken;
          c = vec3(past(uv - off, 0.0).r, past(uv, step_).g, past(uv + off, step_ * 2.0).b);
          vec2 d = 1.5 / res;
          float old = LAYERS * 0.95 * broken;
          vec3 g = abs(past(uv + vec2(d.x, 0.0), old) - past(uv - vec2(d.x, 0.0), old))
                 + abs(past(uv + vec2(0.0, d.y), old) - past(uv - vec2(0.0, d.y), old));
          c += vec3(1.0, 0.8, 0.5) * smoothstep(0.12, 0.45, dot(g, vec3(0.333))) * broken;
        }
        color = vec4(c, 1.0);
      }`);
  }

  function release() {
    if (!history) return;
    GL.gl.deleteTexture(history);
    GL.gl.deleteFramebuffer(fb);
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
    fb = gl.createFramebuffer();
    out = GL.target(W, H);
    head = filled = 0;
  }

  function record(camera) {
    const gl = GL.gl;
    head = (head + 1) % LAYERS;
    filled = Math.min(LAYERS, filled + 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, history, 0, head);
    GL.draw(copy, { img: camera, res: [W, H] }, { fb, w: W, h: H });
  }

  App.registerMode({
    id: "shards",
    name: "שברי מציאות",
    en: "SHARDS",
    params: [
      { id: "style", name: "צורת הפירוק", options: ["רסיסים", "פרוסות זמן", "שכבות"], value: 0 },
      { id: "count", name: "כמות רסיסים", min: 2, max: 12, step: 1, value: 5 },
      { id: "sens", name: "רגישות לשבירה", min: 0, max: 1, step: 0.1, value: 0.5 },
      { id: "heal", name: "זמן איחוי (שניות)", min: 1, max: 20, step: 1, value: 6 },
      { id: "base", name: "שבירה קבועה", min: 0, max: 1, step: 0.1, value: 0 },
      { id: "sound", name: "עוצמת רסיסי קול", min: 0, max: 1, step: 0.1, value: 0.7 }
    ],

    enter() {
      if (!copy) setup();
      broken = 0;
    },

    leave: release,

    pulse() {                    // כפתור ◎: שבירה מלאה בצורה חדשה
      broken = 1;
      seed = 1 + Math.random() * 20;
    },

    status: () => "שבירה: " + Math.round(broken * 100) + "%",

    render(env, p) {
      const [w, h] = GL.fit(env.w, env.h, 960);
      if (w !== W || h !== H) allocate(w, h);
      since += env.dt;
      if (!filled || since >= 1 / FPS - 0.004) {
        record(env.camera);
        since = 0;
      }

      // מה שובר: רעש, תנועה בתמונה, וסיבוב ראש
      const noise = Math.max(0, env.level - 0.04 - (1 - p.sens) * 0.12) * 8;
      const move = Math.max(0, env.motion.amount - 0.1 - (1 - p.sens) * 0.4) * 2;
      const turn = Math.max(0, env.rotation - 30 - (1 - p.sens) * 90) / 100;
      const force = Math.min(1, Math.max(noise, move, turn));
      broken = force > broken
        ? broken + (force - broken) * Math.min(1, env.dt * 5)
        : Math.max(force, broken - env.dt / p.heal);
      const total = Math.max(broken, p.base);

      GL.draw(show, {
        hist: { array: history }, res: [W, H], head, filled, broken: total,
        count: p.count, seed, style: { int: p.style }
      }, out);
      return out.tex;
    },

    audio(kit) {
      const { ctx, input, out: dest, node, worklets } = kit;
      const dry = node("gain");
      input.connect(dry).connect(dest);
      const shards = worklets ? node("shards") : null;
      const wet = node("gain", { gain: 0 });
      if (shards) {
        input.connect(shards).connect(wet);
        wet.connect(dest);
        wet.connect(kit.reverb(2.8)).connect(dest);
      }
      return {
        update(env, p) {
          const total = Math.max(broken, p.base);
          const t = ctx.currentTime;
          dry.gain.setTargetAtTime(1 - total * 0.85, t, 0.08);
          wet.gain.setTargetAtTime(p.sound * Math.min(1, total * 1.5), t, 0.08);
          shards?.port.postMessage({ broken: total });
        }
      };
    }
  });
})();
