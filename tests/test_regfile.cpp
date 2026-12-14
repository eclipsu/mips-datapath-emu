// Register file tests: read, write, $zero, register names.
// Run with:  make regfile

#include "check.hpp"
#include "regfile.hpp"

#include <string>

using namespace t;
using mips::RegisterFile;

int main() {
    return run("Register file", [] {
        section("1. Reading and writing", [] {
            RegisterFile rf;
            check("a new register file reads 0", rf.read(9), 0u);
            rf.write(9, 0x44);
            check("write $t1 then read it back", rf.read(9), 0x44u);
            rf.write(31, 0xDEADBEEF);
            check("write $ra (the last register) then read it back", rf.read(31), 0xDEADBEEFu);
            check("writing $ra did not change $t1", rf.read(9), 0x44u);
        });

        section("2. $zero is hardwired to 0", [] {
            RegisterFile rf;
            rf.write(0, 0x12345678);
            check("writing $zero is ignored", rf.read(0), 0u, "write() must skip register 0");
        });

        section("3. Register names (number -> name)", [] {
            check("0 is $zero", RegisterFile::name(0), std::string("$zero"));
            check("8 is $t0", RegisterFile::name(8), std::string("$t0"));
            check("16 is $s0", RegisterFile::name(16), std::string("$s0"));
            check("29 is $sp", RegisterFile::name(29), std::string("$sp"));
            check("31 is $ra", RegisterFile::name(31), std::string("$ra"));
        });

        section("4. Register lookup (name -> number)", [] {
            check("\"$t0\" is 8", RegisterFile::index_of("$t0").value_or(-1), 8);
            check("\"t0\" (no $) is 8", RegisterFile::index_of("t0").value_or(-1), 8);
            check("\"$8\" (by number) is 8", RegisterFile::index_of("$8").value_or(-1), 8);
            check("\"$s7\" is 23", RegisterFile::index_of("$s7").value_or(-1), 23);
            check("\"$nope\" is not a register", RegisterFile::index_of("$nope").has_value(), false);
            check("\"$32\" is out of range", RegisterFile::index_of("$32").has_value(), false);
        });
    });
}
