import json, struct, os, sys

asar = sys.argv[1]
out_root = sys.argv[2]
prefix_filter = sys.argv[3] if len(sys.argv) > 3 else ""


def relative_path(path, prefix_filter):
    """Path of `path` below `prefix_filter`, relative to the output root.

    The filter matches whole path segments, so a name is never cut in half.
    A leaf that *is* the filter (a file named exactly like the filter) keeps
    its own name: an empty result would point at the output root itself and
    fail to open, which is how a filter like "main.js" used to crash.
    """
    parts = [part for part in path.split("/") if part]
    if not prefix_filter:
        return "/".join(parts)
    for index, part in enumerate(parts):
        if part == prefix_filter:
            rest = parts[index + 1:]
            return "/".join(rest) if rest else part
    # the filter only appears inside a name: keep that whole segment
    for index, part in enumerate(parts):
        if prefix_filter in part:
            return "/".join([part] + parts[index + 1:])
    return ""


def walk(node, prefix):
    for k, v in node.get("files", {}).items():
        p = prefix + "/" + k
        if "files" in v:
            walk(v, p)
        else:
            if prefix_filter and prefix_filter not in p:
                continue
            rel = relative_path(p, prefix_filter)
            if not rel:
                continue
            target = os.path.join(out_root, *rel.split("/"))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            f.seek(data_start + int(v["offset"]))
            with open(target, "wb") as g:
                g.write(f.read(int(v["size"])))
            print(target)


# the walk reads from the archive, so it has to run while the handle is open
with open(asar, "rb") as f:
    head = f.read(16)
    header_size = struct.unpack("<I", head[4:8])[0]
    json_len = struct.unpack("<I", head[12:16])[0]
    raw = f.read(json_len)
    data = json.loads(raw.decode("utf-8"))
    data_start = 8 + header_size
    walk(data, "")
