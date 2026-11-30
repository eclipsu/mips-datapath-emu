// Multiplier tests (Lecture 14): sequential, refined, and mult/multu.
// Run with:  make multiplier
//
// The step-by-step checks print registers in binary, like the tables on the slides.

#include "check.hpp"
#include "multiplier.hpp"

#include <string>

using namespace t;
using namespace mips;

// One row of the sequential table: "multiplier 0001 | multiplicand 0000 0100 | product 0000 0010"
static std::string seq_row(std::uint32_t mlier, std::uint64_t mcand, std::uint64_t prod) {
    return "multiplier " + bin(mlier, 4) + " | multiplicand " + bin(mcand, 8) +
           " | product " + bin(prod, 8);
}
static std::string seq_row(const SeqMulState& s) {
    return seq_row(s.multiplier, s.multiplicand, s.product);
}

// One row of the refined table: "multiplicand 0010 | product 0001 0001"
static std::string refined_row(std::uint32_t mcand, std::uint64_t prod) {
    return "multiplicand " + bin(mcand, 4) + " | product " + bin(prod, 8);
}
static std::string refined_row(const RefinedMulState& s) {
    return refined_row(s.multiplicand, s.product);
}

int main() {
    return run("Multiplier", [] {
        // Slide 6: 0010 x 0011
        section("1. Sequential: initial values (slide 6, 0010 x 0011)", [] {
            check("multiplier in, multiplicand in the low half, product 0",
                  seq_row(seq_mul_init(0b0010, 0b0011)), seq_row(0b0011, 0b0000'0010, 0));
        });

        section("2. Sequential: every step of the slide 6 table", [] {
            const std::string expected[] = {
                seq_row(0b0001, 0b0000'0100, 0b0000'0010),  // bit 1: add, shift
                seq_row(0b0000, 0b0000'1000, 0b0000'0110),  // bit 1: add, shift
                seq_row(0b0000, 0b0001'0000, 0b0000'0110),  // bit 0: shift only
                seq_row(0b0000, 0b0010'0000, 0b0000'0110),  // bit 0: shift only
            };
            auto s = seq_mul_init(0b0010, 0b0011);
            for (int step = 0; step < 4; ++step) {
                s = seq_mul_step(s);
                check("step " + std::to_string(step + 1), seq_row(s), expected[step]);
            }
        });

        // Slide 4: 1000 x 1001
        section("3. Sequential: full product (slide 4, 1000 x 1001)", [] {
            auto s = seq_mul_init(0b1000, 0b1001);
            for (int i = 0; i < 4; ++i) s = seq_mul_step(s);
            check("8 x 9 = 72", bin(s.product, 8), bin(72, 8));
        });

        // Slide 12: 0010 x 0011
        section("4. Refined: initial values (slide 12, 0010 x 0011)", [] {
            check("multiplier goes in the right half of product",
                  refined_row(refined_mul_init(0b0010, 0b0011, 4)), refined_row(0b0010, 0b0000'0011));
        });

        section("5. Refined: every step of the slide 12 table", [] {
            const std::string expected[] = {
                refined_row(0b0010, 0b0001'0001),
                refined_row(0b0010, 0b0001'1000),
                refined_row(0b0010, 0b0000'1100),
                refined_row(0b0010, 0b0000'0110),
            };
            auto s = refined_mul_init(0b0010, 0b0011, 4);
            for (int step = 0; step < 4; ++step) {
                s = refined_mul_step(s, 4);
                check("step " + std::to_string(step + 1), refined_row(s), expected[step]);
            }
        });

        section("6. Refined: the carry out of the left half is kept (1111 x 1111)", [] {
            const std::string expected[] = {
                bin(0b0111'1111, 8), bin(0b1011'0111, 8), bin(0b1101'0011, 8), bin(0b1110'0001, 8),
            };
            auto s = refined_mul_init(0b1111, 0b1111, 4);
            for (int step = 0; step < 4; ++step) {
                s = refined_mul_step(s, 4);
                check("step " + std::to_string(step + 1) + " product", bin(s.product, 8),
                      expected[step], "the add can carry into bit 8; shift that carry back in");
            }
        });

        section("7. Refined: 32 bits matches the * operator", [] {
            const std::uint32_t a = 123456789u, b = 987654321u;
            auto s = refined_mul_init(a, b);
            for (int i = 0; i < 32; ++i) s = refined_mul_step(s);
            check("123456789 x 987654321", s.product, std::uint64_t{a} * b);
        });

        // At nbits = 4, a carry out of the left half lands in bit 8, which a uint64_t has room for,
        // so section 6 can pass even if the carry handling is wrong. At 32 bits the carry lands in
        // bit 64, past the end of a uint64_t. The diagram's 32-bit ALU has a carry-out; it must not be lost.
        section("7b. Refined: the carry out is kept at 32 bits too", [] {
            auto s = refined_mul_init(0xFFFFFFFFu, 0xFFFFFFFFu);
            for (int i = 0; i < 32; ++i) s = refined_mul_step(s);
            check("0xFFFFFFFF x 0xFFFFFFFF", s.product, 0xFFFFFFFE00000001ull,
                  "P_L + multiplicand needs 33 bits; that 33rd bit belongs in bit 63 after the shift");

            auto t = refined_mul_init(0x80000000u, 0xFFFFFFFFu);
            for (int i = 0; i < 32; ++i) t = refined_mul_step(t);
            check("0x80000000 x 0xFFFFFFFF", t.product, 0x7FFFFFFF80000000ull);
        });

        // Slide 15
        section("8. mult / multu split the 64-bit product into hi and lo", [] {
            auto r = mult(0x7FFFFFFFu, 0x40000000u);
            check("slide 15 example: hi", r.hi, 0x1FFFFFFFu);
            check("slide 15 example: lo", r.lo, 0xC0000000u);

            auto small = multu(6, 7);
            check("6 x 7: hi is 0", small.hi, 0u);
            check("6 x 7: lo is 42", small.lo, 42u);
        });

        section("9. mult is signed, multu is unsigned", [] {
            auto s = mult(0xFFFFFFFFu, 2u);   // -1 x 2 = -2
            auto u = multu(0xFFFFFFFFu, 2u);  // 4294967295 x 2
            check("mult  -1 x 2: hi is all ones (sign)", s.hi, 0xFFFFFFFFu);
            check("multu 4294967295 x 2: hi is 1", u.hi, 0x00000001u);
            check("mult  -1 x 2: lo", s.lo, 0xFFFFFFFEu);
            check("multu 4294967295 x 2: lo is the same", u.lo, 0xFFFFFFFEu);

            auto neg = mult(static_cast<std::uint32_t>(-3), static_cast<std::uint32_t>(-5));
            check("-3 x -5: hi is 0", neg.hi, 0u);
            check("-3 x -5: lo is 15", neg.lo, 15u);

            auto big = mult(0x80000000u, 0x80000000u);
            check("most negative squared: hi", big.hi, 0x40000000u);
            check("most negative squared: lo", big.lo, 0u);
        });

        // C++'s * is the reference here: the answer must match; how you get there is up to you.
        // Every pair of edge values is tried; only the first wrong pair is printed.
        section("10. mult / multu match the * operator on edge values", [] {
            const std::uint32_t vals[] = {0u, 1u, 2u, 3u, 7u, 0x7FFFFFFFu, 0x80000000u, 0x80000001u,
                                          0xFFFFFFFEu, 0xFFFFFFFFu, 0x12345678u, 0xDEADBEEFu};
            const int pairs = 12 * 12;

            auto sweep = [&](const std::string& name, auto product_of, auto reference,
                             const std::string& hint) {
                for (std::uint32_t a : vals) {
                    for (std::uint32_t b : vals) {
                        MulResult r = product_of(a, b);
                        const std::uint64_t got = (std::uint64_t{r.hi} << 32) | r.lo;
                        const std::uint64_t want = reference(a, b);
                        if (got != want) {
                            check(name + " " + hex(a, 8) + " x " + hex(b, 8) +
                                      " (first wrong pair; others not shown)",
                                  got, want, hint);
                            return;
                        }
                    }
                }
                check(name + ": all " + std::to_string(pairs) + " pairs match", true, true);
            };

            sweep("multu", multu,
                  [](std::uint32_t a, std::uint32_t b) { return std::uint64_t{a} * b; }, "");
            sweep("mult ", mult,
                  [](std::uint32_t a, std::uint32_t b) {
                      return static_cast<std::uint64_t>(
                          std::int64_t{static_cast<std::int32_t>(a)} * static_cast<std::int32_t>(b));
                  },
                  "negate the whole 64-bit product, not just lo");
        });
    });
}
