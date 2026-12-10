"""Regression test for _tools/asar_extract.py.

The extractor used to crash on two counts:
  1. a filter that matched a file name exactly ("main.js") cut the path to
     an empty string, so it tried to write the output root as a file;
  2. the archive handle was closed before the walk ran, so every extraction
     ended in "seek of closed file".
The test builds a tiny asar in a temp dir and checks both paths.
"""
import json, os, struct, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "asar_extract.py")

TREE = {
    "dist/main.js": b"console.log('main')",
    "dist/main.js.map": b"{}",
    "dist/assets/logo.svg": b"<svg/>",
    "icons/icon.png": b"\x89PNG",
}


def build_asar(path):
    """Write a minimal asar with the same layout the extractor reads."""
    files, payload, offset = {}, b"", 0
    for name, blob in TREE.items():
        parts = name.split("/")
        node = files
        for part in parts[:-1]:
            node = node.setdefault(part, {"files": {}})["files"]
        node[parts[-1]] = {"offset": str(offset), "size": str(len(blob))}
        payload += blob
        offset += len(blob)
    header = json.dumps({"files": files}).encode("utf-8")
    with open(path, "wb") as f:
        f.write(struct.pack("<I", 4))
        f.write(struct.pack("<I", 8 + len(header)))
        f.write(struct.pack("<I", 4 + len(header)))
        f.write(struct.pack("<I", len(header)))
        f.write(header)
        f.write(payload)


def extract(asar, out_root, prefix=None):
    args = [sys.executable, SCRIPT, asar, out_root]
    if prefix is not None:
        args.append(prefix)
    done = subprocess.run(args, capture_output=True, text=True)
    if done.returncode != 0:
        raise AssertionError(f"extractor failed: {done.stderr.strip().splitlines()[-1]}")
    tree = {}
    for base, _dirs, names in os.walk(out_root):
        for name in names:
            full = os.path.join(base, name)
            tree[os.path.relpath(full, out_root).replace(os.sep, "/")] = open(full, "rb").read()
    return tree


def main():
    with tempfile.TemporaryDirectory() as tmp:
        asar = os.path.join(tmp, "app.asar")
        build_asar(asar)

        # 1. no filter: the whole archive, paths kept
        tree = extract(asar, os.path.join(tmp, "all"))
        assert tree == TREE, f"whole-archive extraction differs: {sorted(tree)}"
        print(f"ok · whole archive → {len(tree)} files, paths kept")

        # 2. a subtree filter: the matched segment is dropped
        tree = extract(asar, os.path.join(tmp, "sub"), "dist")
        assert tree == {
            "main.js": TREE["dist/main.js"],
            "main.js.map": TREE["dist/main.js.map"],
            "assets/logo.svg": TREE["dist/assets/logo.svg"],
        }, f"subtree extraction differs: {sorted(tree)}"
        print("ok · subtree filter → dist/ stripped, nesting kept")

        # 3. the crash case: the filter IS a file name
        tree = extract(asar, os.path.join(tmp, "leaf"), "main.js")
        assert tree["main.js"] == TREE["dist/main.js"], "leaf filter lost the file"
        assert "main.js.map" in tree, "leaf filter lost the sibling"
        print(f"ok · file-name filter → {len(tree)} files, no crash")

        # 4. a filter that matches nothing: nothing is written, no crash
        tree = extract(asar, os.path.join(tmp, "none"), "zzz-not-here")
        assert tree == {}, f"unmatched filter wrote {sorted(tree)}"
        print("ok · unmatched filter → empty, no crash")

    print("\nall asar checks passed")


if __name__ == "__main__":
    main()
