// The datapath figure, kept minimal: a handful of big blocks joined by thick, named buses,
// with the values written large inside the blocks and on the buses.
// Which buses carry a signal comes from mips::control_for(); every value shown comes
// from Cpu::step()'s StepTrace (or, before a step, only from decode and register reads).

import type { Control, DecodedWord, Trace } from "../../shared/core";

// ---------- What one drawing shows ----------

export interface View {
  d: DecodedWord;
  c: Control;
  /** null before the instruction has run (preview of the word at the PC). */
  t: Trace | null;
  regName: (r: number) => string;
  /** Address of this instruction. */
  pc: number;
  /** Register values read before the step (shown in the preview). */
  rsValue: number;
  rtValue: number;
  /** HI and LO before the step. */
  hi: number;
  lo: number;
}

export const PHASES = ["Fetch", "Decode", "Execute", "Memory", "Write back"] as const;
export type Phase = 0 | 1 | 2 | 3 | 4;

const SHIFTS = new Set(["sll", "srl", "sra"]);
const ZERO_EXT = new Set(["andi", "ori", "lui"]);
const UNSIGNED_MD = new Set(["multu", "divu"]);

/** Which parts of the datapath this instruction uses. */
function usage(v: View) {
  const { d, c } = v;
  const known = d.format !== "Unknown";
  const shift = SHIFTS.has(d.mnemonic);
  const lui = d.mnemonic === "lui";
  // mult / multu / div / divu run on the multiply-divide unit, not the ALU.
  const md = known && c.hilo_write;
  // mfhi / mflo: write-back value comes from HI or LO.
  const wbHiLo = known && (c.from_hi || c.from_lo);
  const aluUsed = known && !c.jump && !md && !wbHiLo;
  return {
    known,
    shift,
    aluUsed,
    md,
    wbHiLo,
    readsRs: known && !(c.jump && !c.jump_reg) && !shift && !lui && !wbHiLo,
    readsRt: known && ((d.format === "R" && !c.jump_reg) || c.branch || c.mem_write) && !wbHiLo,
    aluA: aluUsed && !lui,
    aluBReg: aluUsed && !c.alu_src && !shift,
    aluBImm: aluUsed && (c.alu_src || shift),
    mem: c.mem_read || c.mem_write,
    wbAlu: c.reg_write && !c.mem_to_reg && !c.link && !wbHiLo,
    wbMem: c.mem_to_reg,
    nextFromCtl: c.branch || (c.jump && !c.jump_reg),
  };
}
type Usage = ReturnType<typeof usage>;

// ---------- Formatting ----------

const dec = (v: number) => String(v | 0);
const udec = (v: number) => String(v >>> 0);
const addr = (v: number) => "0x" + (v >>> 0).toString(16).toUpperCase();
const hex8 = (v: number) => "0x" + (v >>> 0).toString(16).toUpperCase().padStart(8, "0");

function immValue(v: View): number {
  return ZERO_EXT.has(v.d.mnemonic) ? v.d.imm_zext : v.d.imm_sext;
}

// ---------- SVG helpers ----------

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

const HEAD = 12;
/** Arrowhead at the last point; the line stops at its base so the tip stays sharp. */
function withHead(pts: readonly Pt[]): { line: string; head: string } {
  const tip = pts[pts.length - 1]!;
  const from = pts[pts.length - 2]!;
  const dx = Math.sign(tip[0] - from[0]);
  const dy = Math.sign(tip[1] - from[1]);
  const base: Pt = [tip[0] - dx * HEAD, tip[1] - dy * HEAD];
  const w = 6.5;
  const a: Pt = [base[0] + dy * w, base[1] - dx * w];
  const b: Pt = [base[0] - dy * w, base[1] + dx * w];
  return {
    line: pathOf([...pts.slice(0, -1), base]),
    head: `M ${a[0]} ${a[1]} L ${tip[0]} ${tip[1]} L ${b[0]} ${b[1]} Z`,
  };
}

function text(x: number, y: number, str: string, cls: string, anchor = "middle"): SVGTextElement {
  return s("text", { x, y, class: cls, "text-anchor": anchor }, str);
}

// ---------- Buses ----------

interface Bus {
  id: string;
  name: string;
  pts: readonly Pt[];
  phase: Phase;
  on: (u: Usage, v: View) => boolean;
  arrow?: boolean;
  dots?: readonly Pt[];
  /** Bus name printed beside it. */
  label?: { at: Pt; anchor?: "start" | "middle" | "end" };
  /** Value tag on the bus. */
  tag?: { at: Pt; value: (v: View, u: Usage) => string | null };
}

const BUSES: Bus[] = [
  // Fetch: PC -> instruction memory -> control, registers, extender
  { id: "pc-im", name: "PC → instruction memory", pts: [[130, 340], [165, 340]], phase: 0, on: () => true },
  {
    id: "im-ctl",
    name: "Instruction",
    pts: [[345, 300], [362, 300], [362, 100], [390, 100]],
    dots: [[362, 300]],
    phase: 0,
    on: (u) => u.known,
  },
  { id: "im-regs", name: "Register numbers", pts: [[345, 300], [390, 300]], phase: 0, on: (u) => u.known },
  {
    id: "im-imm",
    name: "Immediate field",
    pts: [[362, 300], [362, 540], [395, 540]],
    phase: 0,
    on: (u) => u.aluBImm,
  },

  // Decode
  { id: "rs", name: "Register value A", pts: [[650, 300], [750, 300]], phase: 1, on: (u) => u.aluA },
  { id: "rt", name: "Register value B (rt)", pts: [[650, 415], [700, 415]], phase: 1, on: (u) => u.aluBReg },
  {
    id: "imm",
    name: "Immediate",
    pts: [[485, 540], [685, 540], [685, 465], [700, 465]],
    phase: 1,
    on: (u) => u.aluBImm,
    label: { at: [560, 572] },
    tag: { at: [560, 540], value: (v) => (SHIFTS.has(v.d.mnemonic) ? String(v.d.shamt) : dec(immValue(v))) },
  },
  {
    id: "ctl-next",
    name: "Offset / target",
    pts: [[650, 100], [750, 100]],
    phase: 1,
    on: (u) => u.nextFromCtl,
    label: { at: [700, 84] },
  },

  // Execute
  {
    id: "md-in",
    name: "rs, rt",
    pts: [[630, 475], [630, 690], [700, 690]],
    phase: 1,
    on: (u) => u.md,
    label: { at: [645, 668], anchor: "start" },
  },
  { id: "mux-alu", name: "ALU input B", pts: [[722, 440], [750, 440]], phase: 2, on: (u) => u.aluUsed },
  {
    id: "alu-out",
    name: "ALU result",
    pts: [[890, 365], [1000, 365]],
    phase: 2,
    on: (u) => u.mem || u.wbAlu,
    label: { at: [935, 390] },
    tag: { at: [925, 365], value: (v, u) => (v.t ? (u.mem ? addr(v.t.alu_result) : dec(v.t.alu_result)) : null) },
  },
  {
    id: "zero",
    name: "Zero",
    pts: [[820, 268], [820, 160]],
    phase: 2,
    on: (_u, v) => v.c.branch,
    label: { at: [834, 240], anchor: "start" },
    tag: { at: [820, 205], value: (v) => (v.t ? (v.t.alu_zero ? "1" : "0") : null) },
  },

  // Memory
  {
    id: "wdata",
    name: "Write data",
    pts: [[665, 415], [665, 590], [980, 590], [980, 440], [1000, 440]],
    dots: [[665, 415]],
    phase: 3,
    on: (_u, v) => v.c.mem_write,
    label: { at: [760, 576] },
    tag: { at: [830, 590], value: (v) => dec(v.t ? v.t.rt_value : v.rtValue) },
  },

  // Write back: ALU result or read data -> mux -> register file
  {
    id: "alu-wb",
    name: "ALU result → write back",
    pts: [[970, 365], [970, 275], [1155, 275], [1155, 350], [1170, 350]],
    dots: [[970, 365]],
    phase: 4,
    on: (u) => u.wbAlu,
  },
  {
    id: "mem-wb",
    name: "Read data",
    pts: [[1140, 420], [1170, 420]],
    phase: 4,
    on: (u) => u.wbMem,
  },
  {
    id: "hilo-wb",
    name: "HI / LO",
    pts: [[1000, 712], [1155, 712], [1155, 480], [1170, 480]],
    phase: 4,
    on: (u) => u.wbHiLo,
    label: { at: [1080, 738] },
    tag: { at: [1080, 712], value: (v) => (v.t && v.t.reg_written ? dec(v.t.reg_value) : null) },
  },
  {
    id: "wb",
    name: "Write back",
    pts: [[1192, 415], [1222, 415], [1222, 615], [600, 615], [600, 475]],
    phase: 4,
    on: (_u, v) => v.c.reg_write,
    label: { at: [900, 631] },
    tag: { at: [900, 615], value: (v) => (v.t && v.t.reg_written ? dec(v.t.reg_value) : null) },
  },
  {
    id: "next-pc",
    name: "Next PC",
    pts: [[1030, 100], [1060, 100], [1060, 16], [12, 16], [12, 340], [30, 340]],
    phase: 4,
    on: () => true,
    label: { at: [250, 32] },
    tag: { at: [520, 16], value: (v) => (v.t ? addr(v.t.next_pc) : null) },
  },
];

const SIGNALS: [keyof Control, string][] = [
  ["reg_write", "RegWrite"],
  ["reg_dst", "RegDst"],
  ["alu_src", "ALUSrc"],
  ["mem_read", "MemRead"],
  ["mem_write", "MemWrite"],
  ["mem_to_reg", "MemtoReg"],
  ["branch", "Branch"],
  ["jump", "Jump"],
  ["jump_reg", "JumpReg"],
  ["link", "Link"],
  ["hilo_write", "HiLoWrite"],
  ["from_hi", "FromHi"],
  ["from_lo", "FromLo"],
];

// ---------- Drawing ----------

export const VIEW_W = 1240;
export const VIEW_H = 770;

export interface Diagram {
  svg: SVGSVGElement;
  /** Redraw for an instruction, lighting buses of phases ≤ upTo. */
  update(v: View, upTo: Phase): void;
}

function busNode(b: Bus): SVGGElement {
  const g = s("g", { class: "bus", "data-id": b.id, "data-phase": b.phase });
  g.append(s("title", {}, b.name));
  if (b.arrow ?? true) {
    const h = withHead(b.pts);
    g.append(s("path", { d: h.line, class: "b-line", pathLength: 1 }), s("path", { d: h.head, class: "b-head" }));
  } else {
    g.append(s("path", { d: pathOf(b.pts), class: "b-line", pathLength: 1 }));
  }
  for (const [x, y] of b.dots ?? []) g.append(s("circle", { cx: x, cy: y, r: 5, class: "b-dot" }));
  if (b.label) g.append(text(b.label.at[0], b.label.at[1], b.name, "b-label", b.label.anchor ?? "middle"));
  if (b.tag) {
    const t = s("g", { class: "tag", transform: `translate(${b.tag.at[0]} ${b.tag.at[1]})` });
    t.append(s("rect", { x: -20, y: -12, width: 40, height: 24, rx: 3, class: "tag-box" }), text(0, 1, "", "tag-text"));
    g.append(t);
  }
  return g;
}

export function createDiagram(): Diagram {
  const svg = s("svg", { viewBox: `0 0 ${VIEW_W} ${VIEW_H}`, class: "datapath", role: "group" });

  const buses = s("g", { class: "buses" });
  for (const b of BUSES) buses.append(busNode(b));
  svg.append(buses);

  const units = s("g", { class: "units" });
  const unit = (id: string, ...kids: SVGElement[]) => {
    const g = s("g", { class: "unit", id }, ...kids);
    units.append(g);
    return g;
  };
  const mux = (id: string, x: number, y: number, h: number, ins: [number, string][]) =>
    unit(
      id,
      s("rect", { x, y, width: 22, height: h, rx: 11, class: "box k-mux" }),
      ...ins.map(([iy, n]) => text(x + 11, iy, n, "mux-in")),
    );

  // PC
  unit(
    "u-pc",
    s("rect", { x: 30, y: 300, width: 100, height: 80, class: "box k-reg" }),
    text(80, 320, "PC", "u-title"),
    s("text", { x: 80, y: 354, class: "u-big", "text-anchor": "middle", "data-v": "pc" }),
  );

  // Instruction memory
  unit(
    "u-im",
    s("rect", { x: 165, y: 230, width: 180, height: 200, class: "box k-mem" }),
    text(255, 254, "Instruction memory", "u-title"),
    s("text", { x: 255, y: 330, class: "u-mid", "text-anchor": "middle", "data-v": "word" }),
    s("text", { x: 255, y: 366, class: "u-small", "text-anchor": "middle", "data-v": "asm" }),
  );

  // Control
  unit(
    "u-ctl",
    s("rect", { x: 390, y: 40, width: 260, height: 160, class: "box k-ctl" }),
    text(406, 62, "Control", "u-title", "start"),
    s("text", { x: 520, y: 100, class: "u-asm", "text-anchor": "middle", "data-v": "ctl-asm" }),
    s("g", { class: "chips", "data-v": "chips" }),
  );

  // Registers
  const regs = unit(
    "u-regs",
    s("rect", { x: 390, y: 240, width: 260, height: 235, class: "box k-reg" }),
    text(406, 262, "Registers", "u-title", "start"),
  );
  ([
    ["rs", 300, "read"],
    ["rt", 415, "read"],
    ["wr", 456, "write"],
  ] as const).forEach(([key, y, role]) => {
    regs.append(
      s(
        "g",
        { class: "reg-row", "data-row": key },
        text(406, y, role, "r-role", "start"),
        s("text", { x: 466, y, class: "r-name", "text-anchor": "start" }),
        s("text", { x: 634, y, class: "r-val", "text-anchor": "end" }),
      ),
    );
  });
  regs.append(s("line", { x1: 400, y1: 436, x2: 640, y2: 436, class: "r-rule" }));

  // Immediate extender
  unit(
    "u-ext",
    s("ellipse", { cx: 440, cy: 540, rx: 45, ry: 24, class: "box k-ctl" }),
    text(440, 541, "Extend", "u-title"),
  );

  // ALU input B select: register or immediate
  mux("u-mux", 700, 390, 100, [[415, "0"], [465, "1"]]);

  // ALU
  unit(
    "u-alu",
    s("path", {
      d: "M 750 240 L 890 300 L 890 430 L 750 490 L 750 395 L 775 365 L 750 335 Z",
      class: "box k-alu",
    }),
    text(830, 326, "ALU", "u-title"),
    s("text", { x: 830, y: 366, class: "u-asm", "text-anchor": "middle", "data-v": "alu-op" }),
    s("text", { x: 830, y: 402, class: "u-small", "text-anchor": "middle", "data-v": "alu-in" }),
  );

  // Next PC
  unit(
    "u-next",
    s("rect", { x: 750, y: 40, width: 280, height: 120, class: "box k-ctl" }),
    text(766, 62, "Next PC", "u-title", "start"),
    s("text", { x: 890, y: 100, class: "u-big", "text-anchor": "middle", "data-v": "next" }),
    s("text", { x: 890, y: 136, class: "u-small", "text-anchor": "middle", "data-v": "next-why" }),
  );

  // Data memory
  unit(
    "u-dm",
    s("rect", { x: 1000, y: 300, width: 140, height: 180, class: "box k-mem" }),
    text(1070, 324, "Data memory", "u-title"),
    s("text", { x: 1070, y: 366, class: "u-small", "text-anchor": "middle", "data-v": "dm-op" }),
    s("text", { x: 1070, y: 400, class: "u-mid", "text-anchor": "middle", "data-v": "dm-addr" }),
    s("text", { x: 1070, y: 444, class: "u-big", "text-anchor": "middle", "data-v": "dm-val" }),
  );

  // Multiply / divide unit and its two result registers, HI and LO
  const md = unit(
    "u-md",
    s("rect", { x: 700, y: 650, width: 300, height: 110, class: "box k-alu" }),
    text(716, 672, "Mult / Div", "u-title", "start"),
    s("a", { href: "./muldiv.html", class: "md-link", "data-v": "md-link" }, text(1012, 672, "look inside ↗", "md-link-text", "start")),
    s("text", { x: 984, y: 672, class: "u-small", "text-anchor": "end", "data-v": "md-op" }),
  );
  ([
    ["hi", 706, "HI"],
    ["lo", 740, "LO"],
  ] as const).forEach(([key, y, name]) => {
    md.append(
      s(
        "g",
        { class: "hl-row", "data-hl": key },
        s("rect", { x: 712, y: y - 15, width: 276, height: 30, rx: 3, class: "hl-box" }),
        text(724, y, name, "r-name", "start"),
        s("text", { x: 764, y, class: "u-small hl-role", "text-anchor": "start" }),
        s("text", { x: 978, y, class: "r-val", "text-anchor": "end" }),
      ),
    );
  });

  // Write-back select: ALU result, read data, or HI/LO
  mux("u-wbmux", 1170, 330, 170, [[350, "0"], [420, "1"], [480, "2"]]);

  svg.append(units);

  // ---------- update ----------

  const busEls = new Map<string, SVGGElement>();
  svg.querySelectorAll<SVGGElement>("g.bus").forEach((g) => busEls.set(g.dataset.id!, g));
  const field = (key: string) => svg.querySelector<SVGTextElement>(`[data-v="${key}"]`)!;

  function setRow(key: "rs" | "rt" | "wr", show: boolean, name: string, val: string, cls: string): void {
    const row = svg.querySelector<SVGGElement>(`[data-row="${key}"]`)!;
    row.classList.toggle("off", !show);
    const nameEl = row.querySelector(".r-name")!;
    nameEl.textContent = show ? name : "—";
    nameEl.setAttribute("class", `r-name ${show ? cls : ""}`);
    row.querySelector(".r-val")!.textContent = show ? val : "";
  }

  function update(v: View, upTo: Phase): void {
    const u = usage(v);
    const ran = v.t;

    for (const b of BUSES) {
      const g = busEls.get(b.id)!;
      const lit = b.on(u, v) && b.phase <= upTo;
      g.classList.toggle("on", lit);
      if (b.tag) {
        const val = lit ? b.tag.value(v, u) : null;
        const tg = g.querySelector<SVGGElement>(".tag")!;
        tg.style.display = val === null ? "none" : "";
        if (val !== null) {
          tg.querySelector("text")!.textContent = val;
          const w = Math.max(28, val.length * 9.6 + 14);
          const r = tg.querySelector("rect")!;
          r.setAttribute("x", String(-w / 2));
          r.setAttribute("width", String(w));
        }
      }
    }

    // Units the instruction doesn't touch fade back.
    const decoded = upTo >= 1;
    svg.querySelector("#u-alu")!.classList.toggle("idle", !u.aluUsed || upTo < 2);
    svg.querySelector("#u-mux")!.classList.toggle("idle", !u.aluUsed || upTo < 2);
    svg.querySelector("#u-dm")!.classList.toggle("idle", !u.mem || upTo < 3);
    svg.querySelector("#u-ext")!.classList.toggle("idle", !u.aluBImm || upTo < 1);
    svg.querySelector("#u-wbmux")!.classList.toggle("idle", !(u.wbAlu || u.wbMem || u.wbHiLo) || upTo < 4);
    svg.querySelector("#u-md")!.classList.toggle("idle", !((u.md && upTo >= 2) || (u.wbHiLo && upTo >= 1)));
    svg.querySelector("#u-ctl")!.classList.toggle("idle", !decoded);
    svg.querySelector("#u-regs")!.classList.toggle("idle", !decoded);

    field("pc").textContent = addr(v.pc);
    field("word").textContent = hex8(v.d.raw);
    field("asm").textContent = u.known ? v.d.disassembly : "not supported";

    // Control: the instruction, and only the signals that are on.
    field("ctl-asm").textContent = decoded ? (u.known ? v.d.disassembly : "?") : "";
    const chips = field("chips");
    chips.replaceChildren();
    if (decoded && u.known) {
      let x = 406;
      let y = 146;
      const on = SIGNALS.filter(([k]) => v.c[k] === true).map(([, n]) => n);
      if (u.aluUsed) on.push(`ALU ${v.c.alu_op}`);
      for (const name of on) {
        const w = name.length * 8 + 18;
        if (x + w > 634) {
          x = 406;
          y += 28;
        }
        chips.append(
          s("rect", { x, y: y - 11, width: w, height: 22, rx: 11, class: "chip" }),
          text(x + w / 2, y + 1, name, "chip-text"),
        );
        x += w + 6;
      }
    }

    // Registers: what is read and what is written.
    const rn = v.regName;
    setRow("rs", decoded && u.readsRs, rn(v.d.rs), dec(ran ? ran.rs_value : v.rsValue), "f-rs");
    setRow("rt", decoded && (u.readsRt || u.shift), rn(v.d.rt), dec(ran ? ran.rt_value : v.rtValue), "f-rt");
    const dest = ran && ran.reg_written ? ran.reg_dest : v.c.link ? 31 : v.c.reg_dst ? v.d.rd : v.d.rt;
    const wbVal = ran && ran.reg_written && upTo >= 4 ? dec(ran.reg_value) : "…";
    setRow("wr", decoded && v.c.reg_write, rn(dest), wbVal, v.c.reg_dst ? "f-rd" : "f-rt");

    field("alu-op").textContent = u.aluUsed && upTo >= 2 ? v.c.alu_op : "";
    // The two operands, as the ALU saw them (from the trace once the step has run).
    let ins = "";
    if (u.aluUsed && upTo >= 1) {
      const a = ran ? ran.alu_a : u.shift ? v.rtValue : v.rsValue;
      const b = ran ? ran.alu_b : u.aluBImm ? (u.shift ? v.d.shamt : immValue(v)) : v.rtValue;
      ins = u.aluA ? `${dec(a)}, ${dec(b)}` : dec(b);
    }
    field("alu-in").textContent = ins;

    // Mult / Div: the operation, then HI and LO (new values once Execute has run).
    const mn = v.d.mnemonic;
    const num = UNSIGNED_MD.has(mn) ? udec : dec;
    let mdOp = "";
    if (u.md && upTo >= 1) {
      const a = ran ? ran.rs_value : v.rsValue;
      const b = ran ? ran.rt_value : v.rtValue;
      mdOp = `${mn}  ${num(a)} ${mn.startsWith("mult") ? "×" : "÷"} ${num(b)}`;
    } else if (u.wbHiLo && upTo >= 1) {
      mdOp = `${mn}: read ${v.c.from_hi ? "HI" : "LO"}`;
    }
    field("md-op").textContent = mdOp;
    // Open these operands on the Mult / Div page, iteration by iteration.
    const link = svg.querySelector<SVGAElement>('[data-v="md-link"]')!;
    if (u.md) {
      const a = ran ? ran.rs_value : v.rsValue;
      const b = ran ? ran.rt_value : v.rtValue;
      link.setAttribute("href", `./muldiv.html?${new URLSearchParams({ op: mn, n: "32", a: num(a), b: num(b) })}`);
    } else {
      link.setAttribute("href", "./muldiv.html");
    }
    const written = !!ran && ran.hilo_written && upTo >= 2;
    const isDiv = mn === "div" || mn === "divu";
    for (const key of ["hi", "lo"] as const) {
      const row = svg.querySelector<SVGGElement>(`[data-hl="${key}"]`)!;
      const read = u.wbHiLo && (key === "hi" ? v.c.from_hi : v.c.from_lo) && upTo >= 1;
      const val = written ? ran![key] : v[key];
      row.classList.toggle("written", written);
      row.classList.toggle("read", read);
      row.querySelector(".r-name")!.setAttribute("class", `r-name ${written || read ? "f-rd" : ""}`);
      row.querySelector(".hl-role")!.textContent = u.md ? (isDiv ? (key === "hi" ? "remainder" : "quotient") : key === "hi" ? "upper 32" : "lower 32") : "";
      row.querySelector(".r-val")!.textContent = num(val);
      row.querySelector("title")?.remove();
      row.append(s("title", {}, `${key.toUpperCase()} = ${hex8(val)}`));
    }

    // Next PC: value and the reason.
    field("next").textContent = upTo >= 4 && ran ? addr(ran.next_pc) : "";
    let why = "PC + 4";
    if (v.c.jump_reg) why = `jr: from ${rn(v.d.rs)}`;
    else if (v.c.jump) why = v.c.link ? "jump and link" : "jump";
    else if (v.c.branch) why = ran ? (ran.branch_taken ? "branch taken" : "branch not taken") : "branch?";
    field("next-why").textContent = upTo >= 2 || !v.c.branch ? why : "";

    // Data memory: the one word touched.
    const memShown = u.mem && upTo >= 3;
    field("dm-op").textContent = memShown ? (v.c.mem_write ? "write" : "read") : "";
    field("dm-addr").textContent = memShown && ran ? `[${addr(ran.mem_addr)}]` : "";
    field("dm-val").textContent = memShown && ran ? dec(v.c.mem_write ? ran.rt_value : ran.mem_data) : "";

    svg.setAttribute("aria-label", `Datapath: ${u.known ? v.d.disassembly : "unsupported instruction"}`);
  }

  return { svg, update };
}
