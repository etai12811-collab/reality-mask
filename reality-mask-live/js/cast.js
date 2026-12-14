"use strict";
// שידור לאתר הצופה (viewer.html): תמונת המצלמה וכיוון הראש, בחיבור ישיר בין הדפדפנים.
// שירות התיווך (PeerJS) רק מפגיש ביניהם. כבוי כברירת מחדל.
const PEER_LIB = "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js";

const Cast = {
  on: false, peer: null, state: "כבוי", viewers: new Map(), source: null, pose: null, timers: [],

  // קוד קבוע למכשיר, כדי שלא צריך להקליד מחדש בכל הפעלה
  get code() {
    let code = localStorage.getItem("reality-mask-cast");
    if (!code) {
      const letters = "abcdefghjkmnpqrstuvwxyz23456789";
      code = [...crypto.getRandomValues(new Uint8Array(6))].map(n => letters[n % letters.length]).join("");
      localStorage.setItem("reality-mask-cast", code);
    }
    return code;
  },

  // כיוון המצלמה האחורית בעולם, לפי חיישני הטלפון: h ימינה/שמאלה, p למעלה/למטה (מעלות)
  heading(e) {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const rad = Math.PI / 180, a = e.alpha * rad, b = e.beta * rad, g = e.gamma * rad;
    const x = -Math.sin(g) * Math.cos(a) - Math.cos(g) * Math.sin(b) * Math.sin(a);
    const y = -Math.sin(g) * Math.sin(a) + Math.cos(g) * Math.sin(b) * Math.cos(a);
    const z = -Math.cos(g) * Math.cos(b);
    const p = Math.asin(Math.max(-1, Math.min(1, z))) / rad;
    // כשמסתכלים כמעט ישר למטה או למעלה אין כיוון אופקי ברור, ולכן שומרים את האחרון
    const h = Math.abs(p) > 75 && this.pose ? this.pose.h : Math.atan2(x, y) / rad;
    this.pose = { h: +h.toFixed(1), p: +p.toFixed(1) };
  },

  set(on, source) {
    if (source) this.source = source;          // () => ({ stream, wide })
    if (on === this.on) return;
    this.on = on;
    if (on) this.start(); else this.stop();
  },

  async start() {
    this.state = "מתחבר…";
    this.listener ??= e => this.heading(e);
    addEventListener("deviceorientation", this.listener);
    try {
      if (!window.Peer) await new Promise((ok, fail) => {
        const s = Object.assign(document.createElement("script"), { src: PEER_LIB, onload: ok, onerror: () => { s.remove(); fail(new Error("אין אינטרנט")); } });
        document.head.append(s);
      });
    } catch (e) {
      this.state = "השידור לא זמין: " + e.message;
      this.timers.push(setTimeout(() => this.on && this.restart(), 5000));
      return;
    }
    if (!this.on || this.peer) return;
    const peer = this.peer = new Peer("rm7-cast-" + this.code);
    peer.on("open", () => this.state = "ממתין לצופה");
    peer.on("connection", conn => {
      conn.on("open", () => { this.viewers.set(conn, { call: null, track: null }); this.state = "צופה מחובר"; });
      conn.on("close", () => this.drop(conn));
      conn.on("error", () => this.drop(conn));
    });
    peer.on("disconnected", () => { if (this.peer === peer && !peer.destroyed) peer.reconnect(); });
    peer.on("error", e => {
      this.state = "שגיאת שידור: " + e.type;
      // אחרי רענון השרת עוד מחזיק את הקוד לכמה שניות, ולכן מנסים שוב
      if (["unavailable-id", "network", "server-error", "socket-error", "socket-closed"].includes(e.type)) {
        this.timers.push(setTimeout(() => this.on && this.restart(), 5000));
      }
    });
    this.timers.push(setInterval(() => this.tick(), 66));
  },

  tick() {
    const { stream, wide } = this.source?.() || {};
    const track = stream?.getVideoTracks()[0];
    for (const [conn, v] of this.viewers) {
      if (!conn.open) { this.drop(conn); continue; }
      // שיחת וידאו חדשה בחיבור ראשון, וכשהמצלמה מתחלפת
      if (track && v.track !== track) {
        v.call?.close();
        v.track = track;
        v.call = this.peer.call(conn.peer, stream);
        this.shrink(v.call, track);
      }
      conn.send({ pose: this.pose, wide });
    }
  },

  // תמונה קטנה לצופה, כדי שהקידוד לא יאט את הטלפון
  shrink(call, track) {
    const sender = call?.peerConnection?.getSenders().find(s => s.track?.kind === "video");
    if (!sender) return;
    const p = sender.getParameters();
    if (!p.encodings?.length) p.encodings = [{}];
    p.encodings[0].scaleResolutionDownBy = Math.max(1, (track.getSettings().width || 640) / 640);
    p.encodings[0].maxFramerate = 20;
    sender.setParameters(p).catch(() => {});
  },

  drop(conn) {
    this.viewers.get(conn)?.call?.close();
    this.viewers.delete(conn);
    if (this.on && !this.viewers.size) this.state = "ממתין לצופה";
  },

  restart() {
    this.stop();
    if (this.on) this.start();
  },

  stop() {
    this.timers.forEach(t => { clearTimeout(t); clearInterval(t); });
    this.timers = [];
    removeEventListener("deviceorientation", this.listener);
    this.viewers.clear();
    this.peer?.destroy();
    this.peer = null;
    if (!this.on) this.state = "כבוי";
  }
};
