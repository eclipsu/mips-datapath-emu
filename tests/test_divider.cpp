// Divider tests: refined divider, and div/divu (restoring division).
// Run with:  make divider
//
// The step-by-step checks print registers in binary, like the multiplier tables.

#include "check.hpp"
#include "divider.hpp"

#include <cstdint>
#include <string>

using namespace t;
using namespace mips;

// One row of the refined table: "divisor 0010 | remainder 0000 0111"
static std::string refined_row(std::uint32_t d, std::uint64_t r) {
    return "divisor " + bin(d, 4) + " | remainder " + bin(r, 8);
}
static std::string refined_row(const RefinedDivState& s) {
    return refined_row(s.divisor, s.remainder);
}

int main() {
    return run("Divider", [] {
        // 7 / 2 with 4-bit registers: quotient 3, remainder 1.
        section("1. Refined: initial values (0111 / 0010)", [] {
            check("dividend in the register, already shifted left by 1",
                  refined_row(refined_div_init(0b0111, 0b0010, 4)),
                  refined_row(0b0010, 0b0000'1110));
        });

        section("2. Refined: every step of 0111 / 0010 (n = 4 steps)", [] {
            const std::string expected[] = {
                refined_row(0b0010, 0b0001'1100),  // left 0000 < 0010: restore, shift in 0
                refined_row(0b0010, 0b0011'1000),  // left 0001 < 0010: restore, shift in 0
                refined_row(0b0010, 0b0011'0001),  // 0011 - 0010 = 0001, shift in 1
                refined_row(0b0010, 0b0010'0011),  // 0011 - 0010 = 0001, shift in 1
            };
            auto s = refined_div_init(0b0111, 0b0010, 4);
            for (int step = 0; step < 4; ++step) {
                s = refined_div_step(s, 4);
                check("step " + std::to_string(step + 1), refined_row(s), expected[step],
                      "subtract from the left half, restore if negative, then shift");
            }
            check("left half = remainder 1", s.remainder >> 5, std::uint64_t{1});
            check("right half = quotient 3", s.remainder & 0xF, std::uint64_t{3});
        });

        section("3. Refined: 32 bits", [] {
            auto s = refined_div_init(100, 7);
            for (int i = 0; i < 32; ++i) s = refined_div_step(s);
            check("100 / 7: right half = 14", s.remainder & 0xFFFFFFFFu, std::uint64_t{14});
            check("100 % 7: left half = 2", s.remainder >> 33, std::uint64_t{2});

            // Divisor with the top bit set: the comparison must use all 32 bits of the left half.
            auto t = refined_div_init(0xFFFFFFFFu, 0x80000001u);
            for (int i = 0; i < 32; ++i) t = refined_div_step(t);
            check("0xFFFFFFFF / 0x80000001: quotient 1", t.remainder & 0xFFFFFFFFu, std::uint64_t{1});
            check("0xFFFFFFFF % 0x80000001: remainder 0x7FFFFFFE", t.remainder >> 33,
                  std::uint64_t{0x7FFFFFFE});
        });

        section("4. divu: LO = quotient, HI = remainder", [] {
            auto r = divu(7, 2);
            check("7 / 2: LO = 3", r.lo, 3u);
            check("7 % 2: HI = 1", r.hi, 1u);

            auto big = divu(0xFFFFFFFFu, 2u);
            check("4294967295 / 2: LO = 0x7FFFFFFF", big.lo, 0x7FFFFFFFu);
            check("4294967295 % 2: HI = 1", big.hi, 1u);

            auto small = divu(3, 10);
            check("3 / 10: LO = 0", small.lo, 0u);
            check("3 % 10: HI = 3 (the whole dividend)", small.hi, 3u);
        });

        section("5. div is signed: quotient sign = signs differ, remainder sign = dividend", [] {
            auto u32 = [](std::int32_t v) { return static_cast<std::uint32_t>(v); };

            auto a = div(u32(-7), 2u);
            check("-7 / 2: LO = -3", a.lo, u32(-3), "round toward zero, not down");
            check("-7 % 2: HI = -1", a.hi, u32(-1), "the remainder takes the dividend's sign");

            auto b = div(7u, u32(-2));
            check(" 7 / -2: LO = -3", b.lo, u32(-3));
            check(" 7 % -2: HI = 1", b.hi, 1u);

            auto c = div(u32(-7), u32(-2));
            check("-7 / -2: LO = 3", c.lo, 3u);
            check("-7 % -2: HI = -1", c.hi, u32(-1));

            auto d = divu(u32(-7), 2u);
            check("same bits, divu: 0xFFFFFFF9 / 2 = 0x7FFFFFFC", d.lo, 0x7FFFFFFCu,
                  "divu must not look at the sign");
        });

        section("6. Edge cases", [] {
            // INT_MIN / -1 = +2^31 does not fit in an int32_t. MIPS leaves it undefined; dividing the
            // magnitudes (0x80000000 / 1) and negating gives 0x80000000 back, remainder 0.
            auto m = div(0x80000000u, 0xFFFFFFFFu);
            check("INT_MIN / -1: LO = 0x80000000", m.lo, 0x80000000u,
                  "|INT_MIN| is 0x80000000: take magnitudes as uint32_t, not int32_t");
            check("INT_MIN % -1: HI = 0", m.hi, 0u);

            auto n = div(0x80000000u, 2u);
            check("INT_MIN / 2: LO = 0xC0000000", n.lo, 0xC0000000u);

            // Divide by 0: whatever the algorithm gives, with no crash. See divider.hpp.
            auto z = divu(12345u, 0u);
            check("divu by 0: LO = 0xFFFFFFFF", z.lo, 0xFFFFFFFFu);
            check("divu by 0: HI = the dividend", z.hi, 12345u);

            (void)div(12345u, 0u);
            check("div by 0 returns (no crash)", true, true);
        });

        // C++'s / and % are the reference: the answer must match; how you get there is up to you.
        // Every pair of edge values is tried (skipping / 0 and INT_MIN / -1); only the first wrong
        // pair is printed.
        section("7. div / divu match / and % on edge values", [] {
            const std::uint32_t vals[] = {0u, 1u, 2u, 3u, 7u, 0x7FFFFFFFu, 0x80000000u, 0x80000001u,
                                          0xFFFFFFFEu, 0xFFFFFFFFu, 0x12345678u, 0xDEADBEEFu};

            auto sweep = [&](const std::string& name, auto quotient_of, auto reference, bool is_signed) {
                int tried = 0;
                for (std::uint32_t a : vals) {
                    for (std::uint32_t b : vals) {
                        if (b == 0) continue;
                        if (is_signed && a == 0x80000000u && b == 0xFFFFFFFFu) continue;
                        ++tried;
                        DivResult got = quotient_of(a, b);
                        DivResult want = reference(a, b);
                        if (got.lo != want.lo || got.hi != want.hi) {
                            const std::string pair = name + " " + hex(a, 8) + " / " + hex(b, 8);
                            check(pair + ": LO (first wrong pair; others not shown)", got.lo, want.lo);
                            check(pair + ": HI", got.hi, want.hi);
                            return;
                        }
                    }
                }
                check(name + ": all " + std::to_string(tried) + " pairs match", true, true);
            };

            sweep("divu", [](std::uint32_t a, std::uint32_t b) { return mips::divu(a, b); },
                  [](std::uint32_t a, std::uint32_t b) { return DivResult{a % b, a / b}; }, false);
            sweep("div ", [](std::uint32_t a, std::uint32_t b) { return mips::div(a, b); },
                  [](std::uint32_t a, std::uint32_t b) {
                      const auto sa = static_cast<std::int32_t>(a), sb = static_cast<std::int32_t>(b);
                      return DivResult{static_cast<std::uint32_t>(sa % sb),
                                       static_cast<std::uint32_t>(sa / sb)};
                  },
                  true);
        });
    });
}