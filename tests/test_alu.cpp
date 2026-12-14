// ALU tests: every AluOp, the zero flag, and the signed/unsigned corner cases.
// Run with:  make alu

#include "alu.hpp"
#include "check.hpp"

using namespace t;
using mips::alu;
using mips::AluOp;

int main() {
    return run("ALU", [] {
        section("1. Add and the zero flag", [] {
            auto r = alu(AluOp::Add, 0xFFFFFFFFu, 1u);
            check("0xFFFFFFFF + 1 wraps around to 0", r.value, 0u);
            check("... and sets the zero flag", r.zero, true);
            check("2 + 3 = 5", alu(AluOp::Add, 2, 3).value, 5u);
        });

        section("2. Sub (beq/bne use its zero flag to test rs == rt)", [] {
            check("5 - 5 sets zero", alu(AluOp::Sub, 5, 5).zero, true);
            auto r = alu(AluOp::Sub, 7, 5);
            check("7 - 5 = 2", r.value, 2u);
            check("7 - 5 does not set zero", r.zero, false);
        });

        section("3. Logic", [] {
            const std::uint32_t a = 0xF0F0F0F0u, b = 0x0FF00FF0u;
            check("and", alu(AluOp::And, a, b).value, 0x00F000F0u);
            check("or",  alu(AluOp::Or,  a, b).value, 0xFFF0FFF0u);
            check("xor", alu(AluOp::Xor, a, b).value, 0xFF00FF00u);
            check("nor", alu(AluOp::Nor, a, b).value, 0x000F000Fu);
        });

        section("4. Shifts", [] {
            check("sll 1 by 4 = 16", alu(AluOp::Sll, 1, 4).value, 16u);
            check("srl fills with zeros", alu(AluOp::Srl, 0x80000000u, 31).value, 1u);
            check("sra 0x80000000 by 31 copies the sign bit", alu(AluOp::Sra, 0x80000000u, 31).value,
                  0xFFFFFFFFu);
            check("sra 0x80000000 by 4", alu(AluOp::Sra, 0x80000000u, 4).value, 0xF8000000u);
            check("sra of a positive number fills with zeros", alu(AluOp::Sra, 0x40000000u, 4).value,
                  0x04000000u);
        });

        section("5. Lui", [] {
            check("lui puts 0x1234 in the upper half", alu(AluOp::Lui, 0, 0x1234).value,
                  0x12340000u);
        });

        // 0xFFFFFFFF is -1 as a signed value, but 4294967295 as an unsigned one.
        section("6. Slt is signed, sltu is unsigned", [] {
            check("slt:  -1 < 1 is true", alu(AluOp::Slt, 0xFFFFFFFFu, 1u).value, 1u);
            check("sltu: 4294967295 < 1 is false", alu(AluOp::Sltu, 0xFFFFFFFFu, 1u).value, 0u);
        });

        // slt must compare the real signed values, even when a - b overflows 32 bits.
        // Looking only at the sign bit of (a - b) gets both of these wrong:
        //
        //   a = 0x80000000 (-2147483648), b = 1
        //     a - b = 0x7FFFFFFF (wrapped, sign bit 0) would say 0
        //
        //   a = 0x7FFFFFFF (2147483647), b = 0xFFFFFFFF (-1)
        //     a - b = 0x80000000 (wrapped, sign bit 1) would say 1
        section("7. Slt when a - b overflows", [] {
            check("-2147483648 < 1 is true", alu(AluOp::Slt, 0x80000000u, 1u).value, 1u,
                  "compare as int32_t, not the sign bit of a - b");
            check("2147483647 < -1 is false", alu(AluOp::Slt, 0x7FFFFFFFu, 0xFFFFFFFFu).value, 0u,
                  "compare as int32_t, not the sign bit of a - b");
        });
    });
}
