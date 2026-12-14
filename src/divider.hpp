#pragma once

#include <cstdint>


namespace mips {


struct RefinedDivState {
    std::uint32_t divisor;
    std::uint64_t remainder;
};

RefinedDivState refined_div_init(std::uint32_t dividend, std::uint32_t divisor, int nbits = 32);
RefinedDivState refined_div_step(RefinedDivState s, int nbits = 32);

// ---------- div / divu ----------
//
// MIPS puts both answers in HI and LO:
//   LO = quotient
//   HI = remainder
//
// divu: unsigned. Run the refined divider for 32 steps.
// div:  signed. Divide the magnitudes with divu, then fix the signs:
//         quotient  is negative when the signs of a and b differ
//         remainder has the sign of the dividend a   (-7 / 2 = -3, remainder -1)
//       This matches C++ / and % on int32_t.
//
// Dividing by 0 does not trap in MIPS; HI and LO are just undefined. Here it must not crash
// (no C++ / or % by 0). divu by 0 gives whatever the restoring algorithm gives:
// every subtraction "succeeds", so quotient = 0xFFFFFFFF and remainder = the dividend.
struct DivResult {
    std::uint32_t hi;  // remainder
    std::uint32_t lo;  // quotient
};

DivResult divu(std::uint32_t a, std::uint32_t b);
DivResult div(std::uint32_t a, std::uint32_t b);

}  // namespace mips
