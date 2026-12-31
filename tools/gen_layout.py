#!/usr/bin/env python3
"""Turn the header Blood emits (blood build --emit-header) into web/build/layout.json.

The browser reads the Game struct straight out of WebAssembly memory, so it needs every field's
byte offset. Blood's header is the source of truth: this script computes offsets from it,
cross-checks them against the header's own static_assert sizes, and also copies every
`pub const NAME: i32|u32 = N` from game/*.blood so JavaScript uses the engine's own state ids,
input bits and frame counts instead of a hand-maintained copy.

usage: gen_layout.py build/bloodsport.h game/ web/build/layout.json [golden_seed golden_frames golden_2p golden_ai]
"""
import json, os, re, sys

SCALAR = {"int32_t": 4, "uint32_t": 4, "int16_t": 2, "uint16_t": 2, "int8_t": 1, "uint8_t": 1, "bool": 1}


def parse_structs(header):
    structs, sizes = {}, {}
    for name, body in re.findall(r"typedef struct (\w+) \{(.*?)\} \w+;", header, re.S):
        structs[name] = re.findall(r"^\s*(\w+)\s+(\w+);", body, re.M)
    for name, size in re.findall(r"_Static_assert\(sizeof\((\w+)\) == (\d+)", header):
        sizes[name] = int(size)
    return structs, sizes


def layout(name, structs, memo):
    if name in memo:
        return memo[name]
    off, fields, align = 0, {}, 1
    for ftype, fname in structs[name]:
        if ftype in SCALAR:
            size = a = SCALAR[ftype]
            off = (off + a - 1) // a * a
            fields[fname] = {"offset": off, "type": ftype}
        else:
            sub = layout(ftype, structs, memo)
            a = sub["align"]
            off = (off + a - 1) // a * a
            fields[fname] = {"offset": off, "type": ftype}
            size = sub["size"]
        off += size
        align = max(align, a)
    size = (off + align - 1) // align * align
    memo[name] = {"size": size, "align": align, "fields": fields}
    return memo[name]


def parse_consts(src_dir):
    consts = {}
    for fn in sorted(os.listdir(src_dir)):
        if fn.endswith(".blood") and not fn.endswith("_tests.blood"):
            text = open(os.path.join(src_dir, fn), encoding="utf-8").read()
            for name, typ, expr in re.findall(r"^pub const (\w+): (i32|u32) = ([0-9 *+-]+)$", text, re.M):
                consts[name] = int(eval(expr, {"__builtins__": {}}))
    return consts


def main():
    header_path, src_dir, out = sys.argv[1:4]
    header = open(header_path, encoding="utf-8").read()
    structs, sizes = parse_structs(header)
    memo = {}
    result = {"structs": {}}
    for name in structs:
        lay = layout(name, structs, memo)
        if name in sizes and sizes[name] != lay["size"]:
            sys.exit(f"layout mismatch for {name}: computed {lay['size']}, header says {sizes[name]}")
        short = name.split("_")[-1]
        result["structs"][short] = {"size": lay["size"], "fields": {k: v["offset"] for k, v in lay["fields"].items()}}
    result["consts"] = parse_consts(src_dir)
    if len(sys.argv) >= 8:
        result["golden"] = {"seed": int(sys.argv[4]), "frames": int(sys.argv[5]), "two_player": int(sys.argv[6]), "vs_ai": int(sys.argv[7])}
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(result, open(out, "w"), indent=1)
    g = result["structs"]["Game"]
    print(f"layout: Game {g['size']} bytes, {len(g['fields'])} fields; {len(result['consts'])} consts -> {out}")


if __name__ == "__main__":
    main()
