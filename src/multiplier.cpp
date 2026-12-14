#include "multiplier.hpp"

namespace mips {

SeqMulState seq_mul_init(std::uint32_t multiplicand, std::uint32_t multiplier) {
    return {static_cast<std::uint64_t>(multiplicand), multiplier, 0};
}

SeqMulState seq_mul_step(SeqMulState s) {
    if(s.multiplier & 1) {
        s.product += s.multiplicand;
    }
    s.multiplicand = s.multiplicand << 1;
    s.multiplier = s.multiplier >> 1;
    return s;
}

RefinedMulState refined_mul_init(std::uint32_t multiplicand, std::uint32_t multiplier,
                                 int nbits) {
    return {multiplicand, static_cast<std::uint64_t>(multiplier)};

}

RefinedMulState refined_mul_step(RefinedMulState s, int nbits) {
    // check the lsb of the product register
    // if it's 1, add multiplicand to P_l
    // shift product by 1

    const std::uint64_t right_mask = (std::uint64_t{1} << nbits) - 1;
    std::uint64_t left = s.product >> nbits;
    const std::uint64_t right = s.product & right_mask;  // P_R

    if (right & 1) {
        left += s.multiplicand;
    }

    s.product = (left << (nbits - 1)) | (right >> 1);

    return s;
}

MulResult multu(std::uint32_t a, std::uint32_t b) {
    RefinedMulState state = refined_mul_init(a, b, 32);
    for (int i = 0; i  < 32; i++) {
        state = refined_mul_step(state, 32);
    }

    std::uint32_t hi = static_cast<std::uint32_t>(state.product >> 32);
    std::uint32_t lo = static_cast<std::uint32_t>(state.product);

    return {hi, lo};
}

MulResult mult(std::uint32_t a, std::uint32_t b) {
    
    const bool negative = ((a >> 31) ^ (b >> 31)) != 0; // checking the MSB 

    std::uint32_t multiplicand = (a >> 31) ? (~a + 1) : a; // two's complement
    std::uint32_t multiplier = (b >> 31) ? (~b + 1) : b; // two's complement

    RefinedMulState state = refined_mul_init(multiplicand, multiplier, 32);

    for (int i = 0; i < 32; i++) {
        state = refined_mul_step(state, 32);
    }

    if (negative) {
        state.product = ~state.product + 1;
    }

    std::uint32_t hi = static_cast<std::uint32_t>(state.product >> 32);
    std::uint32_t lo = static_cast<std::uint32_t>(state.product);

    return {hi, lo};
}

}  // namespace mips
