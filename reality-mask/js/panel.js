"use strict";
// לוח הגדרות למגע. נפתח בלחיצה על המסך. הכול נבנה מרשימת סעיפים שהאפליקציה מספקת.
// סעיף: { title, items }. פריט: range / options / buttons / info
const Panel = {
  el: null, builder: null,

  init(el, builder) {
    this.el = el;
    this.builder = builder;
  },

  show(visible) {
    this.el.hidden = !visible;
    if (visible) this.render();
  },

  get visible() { return !this.el.hidden; },

  make(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  },

  render() {
    const scroll = this.el.scrollTop;
    this.el.replaceChildren();
    const close = this.make("button", "close", "✕ סגור");
    close.onclick = () => this.show(false);
    this.el.append(close);

    for (const section of this.builder()) {
      const box = this.make("section");
      box.append(this.make("h3", "", section.title));
      for (const item of section.items) box.append(this.item(item));
      this.el.append(box);
    }
    this.el.scrollTop = scroll;
  },

  item(it) {
    const row = this.make("div", "row");
    if (it.kind === "info") {
      row.append(this.make("p", "info", it.text));
    } else if (it.kind === "buttons") {
      const group = this.make("div", "opts");
      for (const b of it.buttons) {
        const btn = this.make("button", b.active ? "opt on" : "opt", b.label);
        btn.onclick = () => { b.onClick(); if (!b.keepOpen) this.render(); };
        group.append(btn);
      }
      row.append(group);
    } else if (it.kind === "options") {
      row.append(this.make("label", "", it.label));
      const group = this.make("div", "opts");
      it.options.forEach((name, i) => {
        const btn = this.make("button", i === it.get() ? "opt on" : "opt", name);
        btn.onclick = () => { it.set(i); this.render(); };
        group.append(btn);
      });
      row.append(group);
    } else {
      const label = this.make("label", "", it.label + ": ");
      const value = this.make("b", "", String(it.get()));
      label.append(value);
      const input = this.make("input");
      Object.assign(input, { type: "range", min: it.min, max: it.max, step: it.step, value: it.get() });
      input.oninput = () => { value.textContent = input.value; it.set(+input.value); };
      row.append(label, input);
    }
    return row;
  }
};
