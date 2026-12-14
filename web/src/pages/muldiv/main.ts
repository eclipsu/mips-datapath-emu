// Mult / Div page: run the refined multiplier or the restoring divider one iteration at a time.
// Each iteration is one call to refined_mul_step / refined_div_step in C++ (src/multiplier.cpp,
// src/divider.cpp); the final HI / LO come from mult / multu / div / divu.

import "../../styles/base.css";
import "./muldiv.css";

import { loadCore, type Core, type MulDivOp } from "../../shared/core";
import { navLinks, showLoadError } from "../../shared/frame";
import { createFigure } from "./figure";
import { buildRun, fmt, signedDec, type Run } from "./model";

const EXAMPLES: { name: string; op: MulDivOp; n: number; a: number; b: number }[] = [
  { name: "0010 × 0011 (4-bit, slides)", op: "multu", n: 4, a: 2, b: 3 },
  { name: "0111 ÷ 0010 (4-bit, slides)", op: "divu", n: 4, a: 7, b: 2 },
  { name: "13 × 11 (8-bit)", op: "multu", n: 8, a: 13, b: 11 },
  { name: "100 ÷ 7 (8-bit)", op: "divu", n: 8, a: 100, b: 7 },
  { name: "mult 6 × 7", op: "mult", n: 32, a: 6, b: 7 },
  { name: "mult −1 × 2", op: "mult", n: 32, a: -1, b: 2 },
  { name: "div −7 ÷ 2", op: "div", n: 32, a: -7, b: 2 },
];

const OPS: MulDivOp[] = ["mult", "multu", "div", "divu"];
const RUN_MS = 550;

function parseValue(text: string, n: number, signed: boolean): number | null {
  const t = text.trim().toLowerCase().replace(/_/g, "").replace(/\s/g, "");
  let v: number;
  if (/^0x[0-9a-f]{1,8}$/.test(t)) v = parseInt(t.slice(2), 16);
  else if (/^0b[01]{1,32}$/.test(t)) v = parseInt(t.slice(2), 2);
  else if (/^[+-]?\d+$/.test(t)) v = Number(t);
  else return null;
  if (signed) return v >= -(2 ** 31) && v <= 2 ** 32 - 1 ? v >>> 0 : null;
  if (v < 0 || v > 2 ** n - 1) return null;
  return v >>> 0;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

async function main(): Promise<void> {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const stage = $("stage");
  const nav = navLinks("muldiv");
  if (nav) $("toolbar").prepend(nav);

  let core: Core;
  try {
    core = await loadCore();
  } catch (err) {
    showLoadError(stage, err);
    return;
  }

  const examples = $<HTMLSelectElement>("examples");
  const opSel = $<HTMLSelectElement>("op");
  const widthSel = $<HTMLSelectElement>("width");
  const aIn = $<HTMLInputElement>("a");
  const bIn = $<HTMLInputElement>("b");
  const inputError = $("input-error");
  const backBtn = $<HTMLButtonElement>("back");
  const stepBtn = $<HTMLButtonElement>("step");
  const runBtn = $<HTMLButtonElement>("run");
  const finishBtn = $<HTMLButtonElement>("finish");
  const resetBtn = $<HTMLButtonElement>("reset");
  const status = $("status");
  const rowsEl = $("rows");

  const figure = createFigure();
  $("figure").append(figure.svg);

  EXAMPLES.forEach((e, i) => examples.append(new Option(e.name, String(i))));
  examples.append(new Option("custom", "custom"));

  let run: Run | null = null;
  let at = 0;
  let timer = 0;

  const signedOp = () => opSel.value === "mult" || opSel.value === "div";
  const isMulOp = () => opSel.value.startsWith("mult");

  function syncControls(): void {
    widthSel.disabled = signedOp();
    if (signedOp()) widthSel.value = "32";
    $("a-label").textContent = isMulOp() ? "Multiplicand" : "Dividend";
    $("b-label").textContent = isMulOp() ? "Multiplier" : "Divisor";
    $("col-side").textContent = isMulOp() ? "Multiplicand" : "Divisor";
    $("col-reg").textContent = isMulOp() ? "Product" : "Remainder";
  }

  function rebuild(): void {
    stopRun();
    syncControls();
    const n = Number(widthSel.value);
    const a = parseValue(aIn.value, n, signedOp());
    const b = parseValue(bIn.value, n, signedOp());
    aIn.setAttribute("aria-invalid", String(a === null));
    bIn.setAttribute("aria-invalid", String(b === null));
    if (a === null || b === null) {
      inputError.textContent = signedOp()
        ? "Enter 32-bit values (decimal, 0x… or 0b…)."
        : `Enter 0 … ${2 ** n - 1} for ${n}-bit (decimal, 0x… or 0b…).`;
      return;
    }
    inputError.textContent = "";
    run = buildRun(core, opSel.value as MulDivOp, n, a, b);
    at = 0;
    render();
    const q = new URLSearchParams({ op: run.op, n: String(n), a: aIn.value.trim(), b: bIn.value.trim() });
    history.replaceState(null, "", `?${q}`);
  }

  function render(): void {
    if (!run) return;
    const row = run.rows[at]!;
    figure.update(run, row);
    const last = run.rows.length - 1;

    const where = row.kind === "init" ? "Initial values" : row.kind === "final" ? "Result" : `Iteration ${row.iter} of ${run.n}`;
    const opText = run.signed
      ? `${run.op} ${signedDec(run.a)} ${run.isMul ? "×" : "÷"} ${signedDec(run.b)}`
      : `${run.op} ${run.a} ${run.isMul ? "×" : "÷"} ${run.b}`;
    status.replaceChildren(el("span", "", opText), el("span", "muted", `  ·  ${where}: `), row.action);
    if (run.signed && row.kind === "init" && (run.ua !== run.a || run.ub !== run.b)) {
      status.append(el("span", "muted", `  (the hardware works on the magnitudes ${run.ua} and ${run.ub}; the sign is fixed at the end)`));
    }

    // Table: rows up to the current one.
    const N = BigInt(run.n);
    rowsEl.replaceChildren(
      ...run.rows.slice(0, at + 1).map((r, i) => {
        const tr = el("tr");
        if (i === at) tr.classList.add("current");
        tr.title = r.action;
        tr.addEventListener("click", () => {
          stopRun();
          at = i;
          render();
        });
        const regCell = el("td", "v");
        if (r.kind === "final" && r.hi !== undefined && r.lo !== undefined) {
          regCell.append(`HI ${fmt(r.hi, run!.n, run!.n)}`, el("br"), `LO ${fmt(r.lo, run!.n, run!.n)}`);
        } else {
          regCell.textContent = `${fmt((r.reg >> N) & ((1n << N) - 1n), run!.n, run!.n)} | ${fmt(r.reg, run!.n, run!.n)}`;
        }
        tr.append(
          el("td", "i", r.kind === "init" ? "0" : r.kind === "final" ? "end" : String(r.iter)),
          el("td", "act", r.short),
          el("td", "v", fmt(r.side, run!.n, run!.n)),
          regCell,
        );
        return tr;
      }),
    );
    rowsEl.querySelector("tr.current")?.scrollIntoView({ block: "nearest" });

    backBtn.disabled = at === 0;
    stepBtn.disabled = at === last;
    finishBtn.disabled = at === last;
    runBtn.disabled = at === last && !timer;
  }

  function step(delta: number): void {
    if (!run) return;
    at = Math.max(0, Math.min(run.rows.length - 1, at + delta));
    render();
  }

  function stopRun(): void {
    clearInterval(timer);
    timer = 0;
    runBtn.setAttribute("aria-pressed", "false");
    runBtn.textContent = "Run";
  }

  function startRun(): void {
    if (!run) return;
    if (at === run.rows.length - 1) at = 0;
    runBtn.setAttribute("aria-pressed", "true");
    runBtn.textContent = "Pause";
    timer = window.setInterval(() => {
      step(1);
      if (!run || at === run.rows.length - 1) {
        stopRun();
        render();
      }
    }, RUN_MS);
  }

  function loadExample(i: number): void {
    const e = EXAMPLES[i]!;
    opSel.value = e.op;
    widthSel.value = String(e.n);
    aIn.value = String(e.a);
    bIn.value = String(e.b);
    examples.value = String(i);
    rebuild();
  }

  examples.addEventListener("change", () => {
    if (examples.value !== "custom") loadExample(Number(examples.value));
  });
  for (const input of [opSel, widthSel, aIn, bIn]) {
    input.addEventListener("change", () => {
      examples.value = "custom";
      rebuild();
    });
  }
  backBtn.addEventListener("click", () => {
    stopRun();
    step(-1);
  });
  stepBtn.addEventListener("click", () => {
    stopRun();
    step(1);
  });
  finishBtn.addEventListener("click", () => {
    stopRun();
    step(Infinity);
  });
  resetBtn.addEventListener("click", () => {
    stopRun();
    at = 0;
    render();
  });
  runBtn.addEventListener("click", () => (timer ? stopRun() : startRun()));

  document.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "s" && !stepBtn.disabled) stepBtn.click();
    else if (e.key === "b" && !backBtn.disabled) backBtn.click();
    else if (e.key === "r" && !runBtn.disabled) runBtn.click();
  });

  // Opened from the datapath page (or a shared link): ?op=mult&n=32&a=6&b=7
  const q = new URLSearchParams(location.search);
  const qop = q.get("op") as MulDivOp | null;
  if (qop && OPS.includes(qop) && q.get("a") !== null && q.get("b") !== null) {
    opSel.value = qop;
    widthSel.value = ["4", "8", "16", "32"].includes(q.get("n") ?? "") ? q.get("n")! : "32";
    aIn.value = q.get("a")!;
    bIn.value = q.get("b")!;
    const match = EXAMPLES.findIndex((e) => e.op === qop && String(e.n) === widthSel.value && String(e.a) === aIn.value && String(e.b) === bIn.value);
    examples.value = match >= 0 ? String(match) : "custom";
    rebuild();
  } else {
    loadExample(0);
  }
}

void main();
