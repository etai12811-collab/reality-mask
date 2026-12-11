"use strict";
// הליבה: רישום מצבים, הגדרות שנשמרות, ועזרים ל-WebGL
const App = {
  modes: [],
  registerMode(mode) { this.modes.push(mode); },
  values: {},

  load() {
    try { this.values = JSON.parse(localStorage.getItem("reality-mask")) || {}; } catch (e) { this.values = {}; }
  },
  save() {
    try { localStorage.setItem("reality-mask", JSON.stringify(this.values)); } catch (e) { /* אין אחסון */ }
  },
  // הערך הנוכחי של פרמטר. scope = מזהה המצב, או "global"
  get(scope, param) {
    const v = this.values[scope + "." + param.id];
    return v === undefined ? param.value : v;
  },
  set(scope, param, v) {
    this.values[scope + "." + param.id] = v;
    this.save();
  },
  // כל הפרמטרים של מצב כאובייקט {id: value}
  params(scope, list) {
    const out = {};
    for (const p of list) out[p.id] = this.get(scope, p);
    return out;
  },
  // שינוי בצעד אחד. לפרמטר עם options הערך הוא אינדקס שמסתובב
  step(scope, p, dir) {
    let v = this.get(scope, p);
    if (p.options) v = (v + dir + p.options.length) % p.options.length;
    else v = Math.min(p.max, Math.max(p.min, +(v + dir * p.step).toFixed(3)));
    this.set(scope, p, v);
  }
};

const GL = {
  init(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("הדפדפן לא תומך ב-WebGL2.");
    this.gl = gl;
    this.floatOk = !!gl.getExtension("EXT_color_buffer_float");
    return gl;
  },

  program(fragment) {
    const gl = this.gl;
    const vertex = `#version 300 es
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float;\n" + fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    return prog;
  },

  texture(w, h, float = false) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (w) gl.texImage2D(gl.TEXTURE_2D, 0, float ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  },

  // יעד ציור. count > 1 מאפשר לכתוב לכמה טקסטורות בבת אחת
  target(w, h, float = false, count = 1) {
    const gl = this.gl;
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const textures = [], buffers = [];
    for (let i = 0; i < count; i++) {
      const t = this.texture(w, h, float);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      textures.push(t);
      buffers.push(gl.COLOR_ATTACHMENT0 + i);
    }
    gl.drawBuffers(buffers);
    return { fb, tex: textures[0], textures, w, h };
  },

  // משחרר זיכרון של יעד ציור
  release(target) {
    if (!target) return;
    this.gl.deleteFramebuffer(target.fb);
    target.textures.forEach(t => this.gl.deleteTexture(t));
  },

  // מידות עם צלע ארוכה מוגבלת, באותו יחס של המצלמה
  fit(w, h, long) {
    const k = Math.min(1, long / Math.max(w, h));
    return [Math.round(w * k), Math.round(h * k)];
  },

  // מצייר מלבן מלא. מספר -> float, מערך -> וקטור, WebGLTexture -> דוגם, {int} -> שלם, {array} -> מערך טקסטורות
  draw(prog, uniforms, target, w, h) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.viewport(0, 0, target ? target.w : w, target ? target.h : h);
    gl.useProgram(prog);
    let unit = 0;
    for (const [name, v] of Object.entries(uniforms)) {
      const loc = gl.getUniformLocation(prog, name);
      if (v instanceof WebGLTexture) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v);
        gl.uniform1i(loc, unit++);
      } else if (v.array) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, v.array);
        gl.uniform1i(loc, unit++);
      } else if (typeof v === "number") gl.uniform1f(loc, v);
      else if (v.int !== undefined) gl.uniform1i(loc, v.int);
      else if (v.length === 2) gl.uniform2fv(loc, v);
      else if (v.length === 3) gl.uniform3fv(loc, v);
      else gl.uniform4fv(loc, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
};
