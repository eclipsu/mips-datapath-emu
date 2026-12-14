// Every iteration of one multiply or divide, computed by calling the C++ step functions
// (refined_mul_step / refined_div_step) once per iteration. Nothing here does the arithmetic
// itself: it only reads the register values back and says in words what happened.

import type { Core, MulDivOp } from "../../shared/core";

export type Kind = "init" | "step" | "final";

export interface Row {
  kind: Kind;
  /** 0 = initial values, 1..n = iterations, n + 1 = result. */
  iter: number;
  /** Multiplicand or divisor register. */
  side: number;
  /** The 64-bit product / remainder register. */
  reg: bigint;
  /** What happened, one sentence. */
  action: string;
  /** The same, short enough for the table. */
  short: string;
  /** Multiply: Product[0] was 1, so the ALU added. Divide: the subtraction was kept (result ≥ 0). */
  aluUsed: boolean;
  /** Left half fed into the ALU, and its output, for this iteration. */
  aluIn: bigint;
  aluOut: bigint;
  /** Text for the control-test block. */
  test: string;
  /** Final row only: HI and LO as the CPU's mult / div / … leaves them. */
  hi?: number;
  lo?: number;
}

export interface Run {
  op: MulDivOp;
  n: number;
  a: number;
  b: number;
  isMul: boolean;
  signed: boolean;
  /** Operands the hardware actually sees (magnitudes for mult / div). */
  ua: number;
  ub: number;
  rows: Row[];
}

const toReg = (upper: number, lower: number) => (BigInt(upper >>> 0) << 32n) | BigInt(lower >>> 0);
const neg = (x: number) => (x >>> 31 ? (-x) >>> 0 : x >>> 0);

/** Binary in groups of 4 for narrow widths, hex for 32 bits. */
export function fmt(v: bigint | number, bits: number, n: number): string {
  const x = BigInt.asUintN(bits, BigInt(v));
  if (n <= 16) {
    const s = x.toString(2).padStart(bits, "0");
    return s.replace(/(.{4})(?=.)/g, "$1 ");
  }
  return "0x" + x.toString(16).toUpperCase().padStart(bits / 4, "0");
}

export function signedDec(v: number): string {
  return String(v | 0);
}

export function buildRun(core: Core, op: MulDivOp, n: number, a: number, b: number): Run {
  const isMul = op === "mult" || op === "multu";
  const signed = op === "mult" || op === "div";
  const ua = signed ? neg(a) : a >>> 0;
  const ub = signed ? neg(b) : b >>> 0;
  const N = BigInt(n);
  const maskN = (1n << N) - 1n;
  const f = (v: bigint | number) => fmt(v, n, n);
  const rows: Row[] = [];

  if (isMul) {
    let st = core.mulInit(ua, ub, n);
    let reg = toReg(st.upper, st.lower);
    rows.push({
      kind: "init",
      iter: 0,
      side: st.multiplicand,
      reg,
      action: `Right half = multiplier ${f(ub)}, left half = 0`,
      short: "initial values",
      aluUsed: false,
      aluIn: 0n,
      aluOut: 0n,
      test: "",
    });
    for (let i = 1; i <= n; i++) {
      const bit = reg & 1n;
      const left = (reg >> N) & maskN;
      st = core.mulStep(st, n);
      const sum = left + BigInt(st.multiplicand);
      reg = toReg(st.upper, st.lower);
      rows.push({
        kind: "step",
        iter: i,
        side: st.multiplicand,
        reg,
        action: bit ? `Product[0] = 1: left half + Multiplicand, shift right` : `Product[0] = 0: no add, shift right`,
        short: bit ? "P[0] = 1: add, shift right" : "P[0] = 0: shift right",
        aluUsed: bit === 1n,
        aluIn: left,
        aluOut: sum,
        test: `Product[0] = ${bit}`,
      });
    }
    const final: Row = {
      kind: "final",
      iter: n + 1,
      side: st.multiplicand,
      reg,
      action: `Done: product = ${reg & ((1n << (2n * N)) - 1n)}`,
      short: "result",
      aluUsed: false,
      aluIn: 0n,
      aluOut: 0n,
      test: `${n} iterations done`,
    };
    if (n === 32) {
      const r = core.hilo(op, a, b);
      final.hi = r.hi;
      final.lo = r.lo;
      const flip = signed && (a >>> 31) !== (b >>> 31);
      final.action = flip
        ? `Signs differ: negate the product. HI = ${signedDec(r.hi)}, LO = ${signedDec(r.lo)}`
        : `HI = upper 32 bits, LO = lower 32 bits`;
      if (flip) final.short = "result, negated";
    }
    rows.push(final);
  } else {
    let st = core.divInit(ua, ub, n);
    let reg = toReg(st.upper, st.lower);
    rows.push({
      kind: "init",
      iter: 0,
      side: st.divisor,
      reg,
      action: `Remainder register = dividend ${f(ua)}, shifted left 1`,
      short: "initial values",
      aluUsed: false,
      aluIn: 0n,
      aluOut: 0n,
      test: "",
    });
    for (let i = 1; i <= n; i++) {
      const left = (reg >> N) & maskN;
      const diff = left - BigInt(st.divisor);
      st = core.divStep(st, n);
      reg = toReg(st.upper, st.lower);
      const kept = (reg & 1n) === 1n;
      rows.push({
        kind: "step",
        iter: i,
        side: st.divisor,
        reg,
        action: kept
          ? `Left half − Divisor = ${diff} ≥ 0: keep it, shift left, bit 0 = 1`
          : `Left half − Divisor = ${diff} < 0: restore, shift left, bit 0 = 0`,
        short: kept ? `${diff} ≥ 0: keep, bit 0 = 1` : `${diff} < 0: restore, bit 0 = 0`,
        aluUsed: kept,
        aluIn: left,
        aluOut: diff,
        test: kept ? "Remainder ≥ 0" : "Remainder < 0",
      });
    }
    const quotient = Number(reg & maskN);
    // Your divu() shifts the left half back right by 1 at the end; for 32 bits use its answer.
    const remainder = n === 32 ? core.hilo("divu", ua, ub).hi : Number((reg >> (N + 1n)) & maskN);
    const final: Row = {
      kind: "final",
      iter: n + 1,
      side: st.divisor,
      reg,
      action: `Shift left half right 1: quotient = ${quotient}, remainder = ${remainder}`,
      short: "left half >> 1: result",
      aluUsed: false,
      aluIn: 0n,
      aluOut: 0n,
      test: `${n} iterations done`,
      hi: remainder,
      lo: quotient,
    };
    if (n === 32) {
      const r = core.hilo(op, a, b);
      final.hi = r.hi;
      final.lo = r.lo;
      if (signed && ((a >>> 31) !== 0 || (b >>> 31) !== 0)) {
        final.action += `. Fix signs: LO = ${signedDec(r.lo)}, HI = ${signedDec(r.hi)}`;
        final.short = "result, signs fixed";
      }
    }
    rows.push(final);
  }

  return { op, n, a: a >>> 0, b: b >>> 0, isMul, signed, ua, ub, rows };
}
