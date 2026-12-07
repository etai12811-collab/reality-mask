"use strict";
// מנוע השמע: מיקרופון -> גרף של המצב הנוכחי -> עוצמה -> מגביל -> אוזניות

// מעבדי שמע שרצים בתהליכון נפרד
const WORKLETS = `
class Stretch extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate * 45);
    this.w = 0; this.read = 0; this.lag = 0; this.rate = 1; this.grain = false;
    this.grains = [{ start: 0, i: 0 }, { start: 0, i: 0 }];
    this.size = Math.floor(sampleRate * 0.09);
    this.grains[1].i = this.size >> 1;
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  sample(pos) {
    const n = this.buf.length;
    const p = ((pos % n) + n) % n, i = Math.floor(p), f = p - i;
    return this.buf[i] * (1 - f) + this.buf[(i + 1) % n] * f;
  }
  process(inputs, outputs) {
    const input = inputs[0][0], out = outputs[0][0];
    for (let k = 0; k < out.length; k++) {
      this.buf[this.w % this.buf.length] = input ? input[k] : 0;
      this.w++;
      const target = this.w - Math.max(this.lag * sampleRate, 256);
      if (this.grain) {                 // מתיחה בגרגירים: גובה הקול נשמר
        let v = 0;
        for (const g of this.grains) {
          if (g.i >= this.size) { g.i = 0; g.start = Math.min(target, this.w - this.size - 2); }
          v += this.sample(g.start + g.i) * Math.sin(Math.PI * g.i / this.size) ** 2;
          g.i++;
        }
        out[k] = v;
        this.read = target;
      } else {                          // כמו סרט: האטה מנמיכה את הקול
        if (Math.abs(this.read - target) > sampleRate * 0.4) this.read = target;
        this.read += this.rate + (target - this.read) * 0.00002;
        this.read = Math.min(this.read, this.w - 2);
        out[k] = this.sample(this.read);
      }
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    return true;
  }
}

class Shatter extends AudioWorkletProcessor {   // רסיסים: חתיכות קול שמתפזרות לצדדים
  constructor() {
    super();
    this.buf = new Float32Array(sampleRate * 2);
    this.w = 0; this.amount = 0; this.grains = [];
    this.port.onmessage = e => Object.assign(this, e.data);
  }
  process(inputs, outputs) {
    const input = inputs[0][0], L = outputs[0][0], R = outputs[0][1] || outputs[0][0];
    const n = this.buf.length;
    for (let k = 0; k < L.length; k++) {
      this.buf[this.w % n] = input ? input[k] : 0;
      this.w++;
      if (this.grains.length < 14 && Math.random() < this.amount * 40 / sampleRate) {
        const size = Math.floor(sampleRate * (0.03 + Math.random() * 0.09));
        const speed = [0.5, 1, 1, 1.5, 2][Math.floor(Math.random() * 5)];
        this.grains.push({ pos: this.w - size * 2 - Math.random() * sampleRate * 0.8, i: 0, size, speed, pan: Math.random() });
      }
      let l = 0, r = 0;
      for (const g of this.grains) {
        const p = Math.floor(g.pos + g.i * g.speed);
        const v = this.buf[((p % n) + n) % n] * Math.sin(Math.PI * g.i / g.size);
        l += v * (1 - g.pan); r += v * g.pan;
        g.i++;
      }
      if (this.grains.length && this.grains.some(g => g.i >= g.size)) this.grains = this.grains.filter(g => g.i < g.size);
      L[k] = l; R[k] = r;
    }
    return true;
  }
}
registerProcessor("stretch", Stretch);
registerProcessor("shatter", Shatter);
`;

const Sound = {
  ctx: null, mic: null, master: null, analyser: null, worklets: false, current: null,

  async init(stream) {
    const ctx = this.ctx = new AudioContext({ latencyHint: "interactive" });
    await ctx.resume();
    const limiter = ctx.createDynamicsCompressor();   // מגן על האוזניים מפיצוצים
    limiter.threshold.value = -12;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    this.master = ctx.createGain();
    this.master.connect(limiter).connect(ctx.destination);
    this.mic = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0;    // הצבע נקבע לפי הצליל הנוכחי, לא הקודם
    this.data = new Float32Array(this.analyser.fftSize);
    this.mic.connect(this.analyser);
    // שני מדים נפרדים לשמאל ולימין, אם המיקרופון נותן סטריאו
    this.splitter = ctx.createChannelSplitter(2);
    this.sides = [0, 1].map(i => {
      const a = ctx.createAnalyser();
      a.fftSize = 1024;
      this.splitter.connect(a, i);
      return a;
    });
    this.mic.connect(this.splitter);
    this.spectrum = new Float32Array(this.analyser.frequencyBinCount);
    if (stream && stream.getAudioTracks().length) ctx.createMediaStreamSource(stream).connect(this.mic);

    // בקובץ מקומי חלק מהדפדפנים חוסמים blob, ולכן יש גם ניסיון שני
    const urls = [
      () => URL.createObjectURL(new Blob([WORKLETS], { type: "application/javascript" })),
      () => "data:application/javascript;charset=utf-8," + encodeURIComponent(WORKLETS)
    ];
    for (const url of urls) {
      try { await ctx.audioWorklet.addModule(url()); this.worklets = true; break; }
      catch (e) { console.warn("worklet", e); }
    }
  },

  // עוצמת המיקרופון הרגעית
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const v of this.data) sum += v * v;
    return Math.sqrt(sum / this.data.length);
  },

  stereo: false,

  // אופי הצליל ברגע זה: מרכז התדרים, כמה הוא "רעשי", ומאיזה צד (-1 שמאל, 1 ימין)
  tone() {
    const result = { centroid: 800, flatness: 0, side: 0 };
    if (!this.analyser) return result;
    this.analyser.getFloatFrequencyData(this.spectrum);
    const hz = this.ctx.sampleRate / this.analyser.fftSize;
    let sum = 0, weighted = 0, logs = 0, n = 0;
    for (let i = Math.ceil(100 / hz); i < Math.min(this.spectrum.length, 8000 / hz); i++) {
      const power = Math.pow(10, Math.max(-120, this.spectrum[i]) / 10);
      sum += power;
      weighted += power * i * hz;
      logs += Math.log(power);
      n++;
    }
    if (sum > 0 && n) {
      result.centroid = weighted / sum;
      result.flatness = Math.exp(logs / n) / (sum / n);
    }
    const [left, right] = this.sides.map(a => {
      a.getFloatTimeDomainData(this.data);
      return Math.sqrt(this.data.reduce((s, v) => s + v * v, 0) / this.data.length);
    });
    // סטריאו אמיתי: שני הערוצים פעילים ולא זהים
    if (right > 0.002 && Math.abs(left - right) > (left + right) * 0.01) this.stereo = true;
    if (this.stereo && left + right > 0) result.side = Math.max(-1, Math.min(1, (right - left) / (left + right) * 3));
    return result;
  },

  setVolume(v) {
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  },

  // מחליף את גרף השמע לזה של המצב החדש
  use(mode) {
    if (!this.ctx) return;
    if (this.current) {
      this.current.dispose();
      this.current = null;
    }
    if (!mode.audio) return;
    const nodes = [], sources = [];
    const out = this.ctx.createGain();
    out.connect(this.master);
    nodes.push(out);
    const kit = {
      ctx: this.ctx, input: this.mic, out, worklets: this.worklets,
      // יוצר צומת וזוכר אותו כדי לנתק אחר כך
      node: (type, settings = {}) => {
        const n = type === "gain" ? this.ctx.createGain()
          : type === "delay" ? this.ctx.createDelay(2)
          : type === "filter" ? this.ctx.createBiquadFilter()
          : type === "pan" ? this.ctx.createStereoPanner()
          : type === "osc" ? this.ctx.createOscillator()
          : new AudioWorkletNode(this.ctx, type, { outputChannelCount: [2] });
        for (const [key, value] of Object.entries(settings)) {
          if (n[key] instanceof AudioParam) n[key].value = value; else n[key] = value;
        }
        nodes.push(n);
        if (type === "osc") { n.start(); sources.push(n); }
        return n;
      }
    };
    const graph = mode.audio(kit);
    this.current = {
      update: graph.update,
      dispose: () => {
        sources.forEach(s => s.stop());
        nodes.forEach(n => n.disconnect());
        // מנתקים את המיקרופון מהגרף הישן, ומחברים מחדש רק את המד
        this.mic.disconnect();
        this.mic.connect(this.analyser);
        this.mic.connect(this.splitter);
      }
    };
  }
};
