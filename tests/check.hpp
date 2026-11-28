#pragma once

// A tiny test harness, shared by every tests/test_<unit>.cpp.
//
// Output looks like this:
//
//   -- 1. Register $zero --
//     PASS  writing to $zero is ignored
//     FAIL  write then read gives the value back
//           expected: 0x00000044 (68)
//           actual:   0x00000000 (0)
//           hint:     write() must store the value in regs_[9]
//
//   12 passed, 1 failed
//
// Each check prints one line. A failure also prints what was expected, what came back,
// and (if given) a hint. The program exits with 1 if anything failed.

#include <csignal>
#include <cstdint>
#include <exception>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>
#include <type_traits>
#include <unistd.h>

namespace t {

inline int passed = 0;
inline int failed = 0;

// ---------- formatting values for the expected / actual lines ----------

// Fixed-width hex, e.g. hex(12, 8) -> "0x0000000C".
inline std::string hex(std::uint64_t v, int digits) {
    std::ostringstream out;
    out << "0x" << std::uppercase << std::hex << std::setw(digits) << std::setfill('0') << v;
    return out.str();
}

// The low `bits` bits, split into groups of 4, e.g. bin(6, 8) -> "0000 0110".
inline std::string bin(std::uint64_t v, int bits) {
    std::string out;
    for (int i = bits - 1; i >= 0; --i) {
        out += ((v >> i) & 1) ? '1' : '0';
        if (i > 0 && i % 4 == 0) out += ' ';
    }
    return out;
}

template <class T>
std::string show(const T& v) {
    if constexpr (std::is_same_v<T, bool>) {
        return v ? "true" : "false";
    } else if constexpr (std::is_same_v<T, std::string>) {
        return "\"" + v + "\"";
    } else if constexpr (std::is_enum_v<T>) {
        return name_of(v);  // defined next to the enum's tests, see names.hpp
    } else if constexpr (std::is_integral_v<T> && sizeof(T) == 1) {
        return std::to_string(static_cast<int>(v));  // uint8_t fields: 17, not '\x11'
    } else if constexpr (std::is_integral_v<T> && std::is_unsigned_v<T>) {
        std::string dec = std::to_string(v);
        return hex(v, 2 * sizeof(T)) + " (" + dec + ")";
    } else if constexpr (std::is_integral_v<T>) {
        return std::to_string(v);
    } else {
        std::ostringstream out;
        out << v;
        return out.str();
    }
}

// ---------- reporting ----------

inline void pass(const std::string& name) {
    passed++;
    std::cout << "  PASS  " << name << "\n";
}

inline void fail(const std::string& name, const std::string& expected,
                 const std::string& actual, const std::string& hint = "") {
    failed++;
    std::cout << "  FAIL  " << name << "\n"
              << "        expected: " << expected << "\n"
              << "        actual:   " << actual << "\n";
    if (!hint.empty()) std::cout << "        hint:     " << hint << "\n";
}

// ---------- checks ----------

// check("name", actual, expected) passes when actual == expected.
// `expected` is converted to the type of `actual`, so check(x, 5) works for any integer x.
template <class A, class E>
void check(const std::string& name, const A& actual, const E& expected,
           const std::string& hint = "") {
    const A want = static_cast<A>(expected);
    if (actual == want) pass(name);
    else                fail(name, show(want), show(actual), hint);
}

// expect_throws<std::out_of_range>("name", "std::out_of_range", [&] { m.read8(16); });
template <class E, class F>
void expect_throws(const std::string& name, const std::string& what, F&& f,
                   const std::string& hint = "") {
    try {
        f();
    } catch (const E&) {
        pass(name);
        return;
    } catch (const std::exception& e) {
        fail(name, "throws " + what, std::string("threw a different exception: ") + e.what(), hint);
        return;
    } catch (...) {
        fail(name, "throws " + what, "threw something that is not a std::exception", hint);
        return;
    }
    fail(name, "throws " + what, "returned normally", hint);
}

template <class F>
void expect_no_throw(const std::string& name, F&& f, const std::string& hint = "") {
    try {
        f();
        pass(name);
    } catch (const std::exception& e) {
        fail(name, "no exception", std::string("threw: ") + e.what(), hint);
    } catch (...) {
        fail(name, "no exception", "threw something that is not a std::exception", hint);
    }
}

// ---------- sections and main ----------

// section("1. Title", [] { ...checks... });
// If the code inside throws, the rest of that section is skipped and the next one still runs.
template <class F>
void section(const std::string& title, F&& body) {
    std::cout << "\n-- " << title << " --\n";
    try {
        body();
    } catch (const std::exception& e) {
        failed++;
        std::cout << "  ERROR  something in this section threw: " << e.what() << "\n"
                  << "         (right after the last PASS/FAIL line above; rest of section skipped)\n";
    } catch (...) {
        failed++;
        std::cout << "  ERROR  something in this section threw a non-std::exception\n";
    }
}

inline void on_crash(int) {
    const char msg[] =
        "\n  CRASH  the check right after the last PASS/FAIL line above crashed\n"
        "         (usually an out-of-bounds array index or a bad pointer).\n"
        "         Run it under gdb, or rebuild with -fsanitize=address,undefined.\n";
    ssize_t ignored = write(1, msg, sizeof(msg) - 1);
    (void)ignored;
    _exit(1);
}

// int main() { return t::run("ALU", [] { section(...); section(...); }); }
template <class F>
int run(const std::string& unit, F&& body) {
    std::cout << std::unitbuf;  // flush after every line, so a crash never hides output
    std::signal(SIGSEGV, on_crash);
    std::signal(SIGABRT, on_crash);
    std::signal(SIGFPE, on_crash);

    std::cout << "== " << unit << " ==\n";
    body();
    std::cout << "\n" << unit << ": " << passed << " passed, " << failed << " failed\n";
    return failed == 0 ? 0 : 1;
}

}  // namespace t
