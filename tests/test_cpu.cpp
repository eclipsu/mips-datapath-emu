// Single-cycle CPU tests: small hand-assembled programs, one step() at a time.
// Run with:  make cpu

#include "check.hpp"
#include "cpu.hpp"
#include "encode.hpp"
#include "names.hpp"

#include <stdexcept>

using namespace t;
using namespace mips;

// Register numbers used in the tests.
constexpr std::uint8_t kZero = 0, kT0 = 8, kT1 = 9, kT2 = 10, kT3 = 11, kRa = 31;

// Opcodes used in the tests.
constexpr std::uint8_t kOpBeq = 4, kOpBne = 5, kOpAddi = 8, kOpLw = 35, kOpSw = 43;
constexpr std::uint8_t kOpJ = 2, kOpJal = 3;
constexpr std::uint8_t kFunctAdd = 0x20;

int main() {
    return run("CPU", [] {
        section("1. load_program puts word i at base + 4*i", [] {
            Cpu cpu(1024);
            cpu.load_program(0x40, {0x11111111u, 0x22222222u});
            check("word 0 is at 0x40", cpu.memory().read32(0x40), 0x11111111u);
            check("word 1 is at 0x44", cpu.memory().read32(0x44), 0x22222222u);
            check("address 0 is untouched", cpu.memory().read32(0x00), 0u);
        });

        section("2. addi, add, sw, lw", [] {
            Cpu cpu(1024);
            cpu.load_program(0, {
                enc_i(kOpAddi, kZero, kT0, 5),    // addi $t0, $zero, 5
                enc_i(kOpAddi, kZero, kT1, 7),    // addi $t1, $zero, 7
                enc_r(kFunctAdd, kT0, kT1, kT2),  // add  $t2, $t0, $t1
                enc_i(kOpSw, kZero, kT2, 0x100),  // sw   $t2, 0x100($zero)
                enc_i(kOpLw, kZero, kT3, 0x100),  // lw   $t3, 0x100($zero)
            });
            for (int i = 0; i < 5; ++i) cpu.step();

            check("$t0 = 5", cpu.regs().read(kT0), 5u);
            check("$t1 = 7", cpu.regs().read(kT1), 7u);
            check("$t2 = $t0 + $t1 = 12", cpu.regs().read(kT2), 12u);
            check("sw stored 12 at 0x100", cpu.memory().read32(0x100), 12u);
            check("lw loaded 12 into $t3", cpu.regs().read(kT3), 12u);
            check("PC is 20 after 5 instructions", cpu.pc(), 20u);
        });

        section("3. Writes to $zero are ignored", [] {
            Cpu cpu(1024);
            cpu.load_program(0, {enc_i(kOpAddi, kZero, kZero, 5)});  // addi $zero, $zero, 5
            cpu.step();
            check("$zero is still 0", cpu.regs().read(kZero), 0u);
        });

        // beq with offset 1 at address 0 targets (0 + 4) + 1*4 = 8, skipping the instruction at 4.
        section("4. beq taken skips an instruction", [] {
            Cpu cpu(1024);
            cpu.load_program(0, {
                enc_i(kOpBeq, kZero, kZero, 1),  // beq $zero, $zero, +1
                enc_i(kOpAddi, kZero, kT0, 99),  // skipped
                enc_i(kOpAddi, kZero, kT1, 1),   // addi $t1, $zero, 1
            });
            StepTrace tr = cpu.step();
            check("branch is taken", tr.branch_taken, true);
            check("next PC = (0 + 4) + 1*4 = 8", tr.next_pc, 8u);
            cpu.step();
            check("the skipped addi did not run", cpu.regs().read(kT0), 0u);
            check("the addi at 8 ran", cpu.regs().read(kT1), 1u);
        });

        // Lecture 19, Q6: bne at 0x54 with offset -6 targets (0x54 + 4) - 6*4 = 0x40.
        section("5. bne backward (Lecture 19, Q6)", [] {
            Cpu cpu(1024);
            cpu.set_pc(0x54);
            cpu.memory().write32(0x54, enc_i(kOpBne, kT1, kZero, -6));
            cpu.regs().write(kT1, 1);  // $t1 != $zero
            StepTrace tr = cpu.step();
            check("$t1 != $zero, so branch is taken", tr.branch_taken, true);
            check("PC = 0x58 - 24 = 0x40", cpu.pc(), 0x40u);
        });

        section("6. bne not taken falls through", [] {
            Cpu cpu(1024);
            cpu.set_pc(0x20);
            cpu.memory().write32(0x20, enc_i(kOpBne, kT1, kZero, -6));
            cpu.regs().write(kT1, 0);  // equal
            StepTrace tr = cpu.step();
            check("$t1 == $zero, so branch is not taken", tr.branch_taken, false);
            check("PC = 0x20 + 4", cpu.pc(), 0x24u);
        });

        // j to 0x10 stores target field 4 (0x10 / 4).
        section("7. j and jal", [] {
            Cpu cpu(1024);
            cpu.load_program(0, {enc_j(kOpJ, 4)});
            cpu.step();
            check("j 4 sets PC to 4 << 2 = 0x10", cpu.pc(), 0x10u);

            Cpu cpu2(1024);
            cpu2.load_program(0, {enc_j(kOpJal, 4)});
            cpu2.step();
            check("jal 4 sets PC to 0x10", cpu2.pc(), 0x10u);
            check("jal saves PC + 4 = 4 in $ra", cpu2.regs().read(kRa), 4u);
        });

        section("8. StepTrace shows what happened inside the datapath (add $t2, $t0, $t1)", [] {
            Cpu cpu(1024);
            cpu.regs().write(kT0, 3);
            cpu.regs().write(kT1, 4);
            cpu.load_program(0, {enc_r(kFunctAdd, kT0, kT1, kT2)});
            StepTrace tr = cpu.step();
            check("decoded op is add", tr.inst.op, Op::Add);
            check("RegWrite is on", tr.ctrl.reg_write, true);
            check("Read data 1 = $t0 = 3", tr.rs_value, 3u);
            check("Read data 2 = $t1 = 4", tr.rt_value, 4u);
            check("ALU result = 7", tr.alu_result, 7u);
            check("a register was written", tr.reg_written, true);
            check("it was $t2 (10)", tr.reg_dest, kT2);
            check("with the value 7", tr.reg_value, 7u);
        });

        section("9. An unsupported instruction throws", [] {
            Cpu cpu(1024);
            cpu.load_program(0, {enc_i(63, 0, 0, 0)});
            expect_throws<std::runtime_error>("opcode 63 throws", "std::runtime_error",
                                              [&] { cpu.step(); });
        });
    });
}
