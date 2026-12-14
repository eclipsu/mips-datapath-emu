#include "divider.hpp"

namespace mips {

RefinedDivState refined_div_init(std::uint32_t dividend, std::uint32_t divisor, int nbits) {
    RefinedDivState state {divisor, dividend};
    state.remainder = state.remainder << 1;
    return state;
}

RefinedDivState refined_div_step(RefinedDivState s, int nbits) {
    s.remainder -= static_cast<std::uint64_t>(s.divisor) << nbits;

    if (((static_cast<std::uint64_t>(s.divisor) + static_cast<std::uint32_t>(s.remainder >> nbits)) >> 32) & 1) {
        s.remainder += static_cast<std::uint64_t>(s.divisor) << nbits;
        s.remainder = s.remainder << 1;
    } else {
        s.remainder = (s.remainder << 1) | 1;
    }

    return s;
}

DivResult divu(std::uint32_t a, std::uint32_t b) {
    RefinedDivState s = refined_div_init(a, b);
    for (int i = 0; i < 31; ++i) {
        s = refined_div_step(s);
    }
    auto left = static_cast<std::uint32_t>(s.remainder >> 32);
    std::uint32_t top_bit = (left >= b ? left - b : left) & 0x80000000u;
    s = refined_div_step(s);

    auto quotient = static_cast<std::uint32_t>(s.remainder);
    auto remainder = static_cast<std::uint32_t>(s.remainder >> 33) | top_bit;  // left half >> 1
    return {remainder, quotient};
}

DivResult div(std::uint32_t a, std::uint32_t b) {
    // a and b are two's-complement bit patterns
    bool a_neg = static_cast<std::int32_t>(a) < 0;
    bool b_neg = static_cast<std::int32_t>(b) < 0;

    std::uint32_t mag_a = a_neg ? 0u - a : a;
    std::uint32_t mag_b = b_neg ? 0u - b : b;

    DivResult r = divu(mag_a, mag_b);
    if (a_neg != b_neg) r.lo = 0u - r.lo;
    if (a_neg) r.hi = 0u - r.hi;
    return r;
}

}  // namespace mips
