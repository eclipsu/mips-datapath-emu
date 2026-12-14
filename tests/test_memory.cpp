// Memory tests: byte and word access, big-endian layout, alignment and bounds.
// Run with:  make memory

#include "check.hpp"
#include "memory.hpp"

#include <stdexcept>

using namespace t;
using mips::Memory;

int main() {
    return run("Memory", [] {
        section("1. Words are stored big-endian (most significant byte first)", [] {
            Memory m(64);
            m.write32(0, 0x11223344);
            check("byte 0 is 0x11", m.read8(0), 0x11);
            check("byte 1 is 0x22", m.read8(1), 0x22);
            check("byte 2 is 0x33", m.read8(2), 0x33);
            check("byte 3 is 0x44", m.read8(3), 0x44);
            check("read32 gives the word back", m.read32(0), 0x11223344u);
        });

        section("2. Bytes and words see the same memory", [] {
            Memory m(64);
            m.write32(4, 0);
            m.write8(7, 0xAB);
            check("byte written at 7 is the low byte of the word at 4", m.read32(4), 0x000000ABu);
        });

        section("3. Word access must be 4-byte aligned", [] {
            Memory m(64);
            expect_throws<std::invalid_argument>("read32(2) throws", "std::invalid_argument",
                                                 [&] { m.read32(2); });
            expect_throws<std::invalid_argument>("write32(6, 1) throws", "std::invalid_argument",
                                                 [&] { m.write32(6, 1); });
        });

        section("4. Access past the end", [] {
            Memory m(16);
            expect_throws<std::out_of_range>("read8(16) on 16 bytes throws", "std::out_of_range",
                                             [&] { m.read8(16); });
            expect_throws<std::out_of_range>("read32(16) on 16 bytes throws", "std::out_of_range",
                                             [&] { m.read32(16); });
            expect_no_throw("read32(12), the last word, is fine", [&] { m.read32(12); });
        });
    });
}
