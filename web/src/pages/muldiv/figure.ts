// The refined multiplier / divider hardware (Lecture 14, slides 13 and the divide version):
//   Multiplicand (or Divisor) register -> ALU <- left half of the 64-bit Product (Remainder) register
//   ALU result -> left half; Control test reads Product[0] (or the sign of the ALU result)
//   and tells the ALU to add / subtract and the register to shift.

import { fmt, type Row, type Run } from "./model";

const SVG_NS = "http://www.w3.org/2000/svg";
function s<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  ...children: (Node | string)[]
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, val] of Object.entries(attrs)) node.setAttribute(k, String(val));
  node.append(...children);
  return node;
}

type Pt = readonly [number, number];
const pathOf = (pts: readonly Pt[]) => pts.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");

function arrow(pts: readonly Pt[]): { line: string; head: string } {
  const HEAD = 12;
  const tip = pts[pts.length - 1]!;
  const from = pts[pts.length - 2]!;
  const dx = Math.sign(tip[0] - from[0]);
  const dy = Math.sign(tip[1] - from[1]);
  const base: Pt = [tip[0] - dx * HEAD, tip[1] - dy * HEAD];
  const w = 6.5;
  return {
    line: pathOf([...pts.slice(0, -1), base]),
    head: `M ${base[0] + dy * w} ${base[1] - dx * w} L ${tip[0]} ${tip[1]} L ${base[0] - dy * w} ${base[1] + dx * w} Z`,
  };
}

function text(x: number, y: number, str: string, cls: string, anchor = "middle", key?: string): SVGTextElement {
  const t = s("text", { x, y, class: cls, "text-anchor": anchor }, str);
  if (key) t.dataset.v = key;
  return t;
}

interface Wire {
  id: string;
  pts: readonly Pt[];
  control?: boolean;
  dots?: readonly Pt[];
  label?: { at: Pt; anchor?: string };
  name: string;
}

const WIRES: Wire[] = [
  { id: "side-alu", name: "Multiplicand", pts: [[540, 110], [540, 170]] },
  { id: "left-alu", name: "Left half", pts: [[150, 380], [110, 380], [110, 140], [360, 140], [360, 170]] },
  { id: "alu-out", name: "ALU result", pts: [[450, 260], [450, 300], [300, 300], [300, 340]], dots: [[450, 280]] },
  { id: "test-mul", name: "Product[0]", pts: [[750, 400], [930, 400], [930, 250]], label: { at: [840, 418] } },
  { id: "test-div", name: "Sign of result", pts: [[450, 280], [780, 280], [780, 225], [800, 225]], label: { at: [620, 266] } },
  { id: "ctl-alu", name: "add", pts: [[800, 195], [598, 195]], control: true, label: { at: [700, 181] } },
  { id: "ctl-reg", name: "shift", pts: [[880, 250], [880, 360], [750, 360]], control: true, label: { at: [870, 300], anchor: "end" } },
];

export const VIEW_W = 1000;
export const VIEW_H = 480;

export interface Figure {
  svg: SVGSVGElement;
  update(run: Run, row: Row): void;
}

export function createFigure(): Figure {
  const svg = s("svg", { viewBox: `0 0 ${VIEW_W} ${VIEW_H}`, class: "muldiv-fig", role: "img" });

  const wires = s("g");
  for (const w of WIRES) {
    const g = s("g", { class: `bus${w.control ? " ctl" : ""}`, "data-id": w.id });
    g.append(s("title", {}, w.name));
    const h = arrow(w.pts);
    g.append(s("path", { d: h.line, class: "b-line", pathLength: 1 }), s("path", { d: h.head, class: "b-head" }));
    for (const [x, y] of w.dots ?? []) g.append(s("circle", { cx: x, cy: y, r: 5, class: "b-dot" }));
    if (w.label) g.append(text(w.label.at[0], w.label.at[1], w.name, "b-label", w.label.anchor ?? "middle", `lbl-${w.id}`));
    wires.append(g);
  }
  // Value tag on the ALU output
  const tag = s("g", { class: "tag", transform: "translate(375 300)" });
  tag.append(s("rect", { x: -30, y: -12, width: 60, height: 24, rx: 3, class: "tag-box" }), text(0, 1, "", "tag-text"));
  wires.append(tag);
  svg.append(wires);

  const units = s("g");
  const unit = (id: string, ...kids: SVGElement[]) => {
    const g = s("g", { class: "unit", id }, ...kids);
    units.append(g);
    return g;
  };

  // Multiplicand / Divisor register
  unit(
    "u-side",
    s("rect", { x: 380, y: 20, width: 320, height: 90, class: "box k-reg" }),
    text(396, 42, "Multiplicand", "u-title", "start", "side-title"),
    text(684, 42, "", "u-small", "end", "side-bits"),
    text(540, 80, "", "u-big", "middle", "side-val"),
  );

  // ALU (inputs on top, result at the bottom)
  unit(
    "u-alu",
    s("path", { d: "M 290 170 L 430 170 L 450 195 L 470 170 L 610 170 L 560 260 L 340 260 Z", class: "box k-alu" }),
    text(450, 222, "ALU", "u-title"),
    text(450, 246, "", "u-small", "middle", "alu-op"),
  );

  // Control test
  unit(
    "u-ctl",
    s("rect", { x: 800, y: 150, width: 170, height: 100, class: "box k-ctl" }),
    text(885, 174, "Control test", "u-title"),
    text(885, 206, "", "u-small", "middle", "ctl-test"),
    text(885, 232, "", "u-small", "middle", "ctl-do"),
  );

  // 64-bit Product / Remainder register, split into left and right halves
  unit(
    "u-reg",
    s("rect", { x: 150, y: 340, width: 600, height: 90, class: "box k-reg" }),
    s("line", { x1: 450, y1: 340, x2: 450, y2: 430, class: "half-rule" }),
    text(300, 362, "left half", "u-small"),
    text(600, 362, "right half", "u-small"),
    text(300, 402, "", "u-mid", "middle", "reg-left"),
    text(600, 402, "", "u-mid", "middle", "reg-right"),
    text(150, 452, "Product", "u-title", "start", "reg-title"),
    text(750, 452, "", "u-small", "end", "reg-shift"),
  );
  svg.append(units);

  const field = (key: string) => svg.querySelector<SVGTextElement>(`[data-v="${key}"]`)!;
  const wireEl = (id: string) => svg.querySelector<SVGGElement>(`[data-id="${id}"]`)!;

  function update(run: Run, row: Row): void {
    const { n, isMul } = run;
    const N = BigInt(n);
    const maskN = (1n << N) - 1n;
    const step = row.kind === "step";
    const f = (v: bigint | number) => fmt(v, n, n);

    field("side-title").textContent = isMul ? "Multiplicand" : "Divisor";
    field("side-bits").textContent = `${n} bits`;
    field("side-val").textContent = f(row.side);
    field("reg-title").textContent = isMul ? "Product (64-bit register)" : "Remainder (64-bit register)";
    if (n < 32) field("reg-title").textContent = `${isMul ? "Product" : "Remainder"} (${2 * n} bits)`;
    field("reg-left").textContent = f((row.reg >> N) & maskN);
    field("reg-right").textContent = f(row.reg & maskN);
    field("reg-shift").textContent = step ? (isMul ? "shifted right →" : "← shifted left") : "";

    // ALU: adds for multiply (only when Product[0] = 1), always subtracts for divide.
    const aluOn = step && (isMul ? row.aluUsed : true);
    field("alu-op").textContent = step ? (isMul ? (row.aluUsed ? "add" : "idle") : "subtract") : "";
    svg.querySelector("#u-alu")!.classList.toggle("idle", !aluOn);
    svg.querySelector("#u-ctl")!.classList.toggle("idle", !step);

    for (const id of ["side-alu", "left-alu", "alu-out"]) wireEl(id).classList.toggle("on", aluOn);
    wireEl("test-mul").classList.toggle("on", step && isMul);
    wireEl("test-div").classList.toggle("on", step && !isMul);
    wireEl("test-mul").style.display = isMul ? "" : "none";
    wireEl("test-div").style.display = isMul ? "none" : "";
    wireEl("ctl-alu").classList.toggle("on", aluOn);
    wireEl("ctl-reg").classList.toggle("on", step);
    field("lbl-ctl-alu").textContent = isMul ? "add" : "subtract";
    field("lbl-ctl-reg").textContent = isMul ? "shift right" : "shift left";

    const tagEl = tag.querySelector("text")!;
    const val = aluOn ? (row.aluOut < 0n ? String(row.aluOut) : f(row.aluOut)) : "";
    tag.style.display = val ? "" : "none";
    tagEl.textContent = val;
    const w = Math.max(40, val.length * 9.6 + 14);
    tag.querySelector("rect")!.setAttribute("x", String(-w / 2));
    tag.querySelector("rect")!.setAttribute("width", String(w));

    field("ctl-test").textContent = row.test;
    field("ctl-do").textContent = step
      ? isMul
        ? row.aluUsed
          ? "add, then shift"
          : "shift only"
        : row.aluUsed
          ? "keep, set bit 0"
          : "restore"
      : "";

    svg.setAttribute("aria-label", `${run.op}: ${row.action}`);
  }

  return { svg, update };
}
