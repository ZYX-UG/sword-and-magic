"""Read-only independent wire decoder for local browser probes; never sends a packet."""
class SnapshotProbe:
    def __init__(self):
        self.frame = None
        self.g = self.seq = None

    def read(self, msg):
        if msg["t"] == "s":
            self.g, self.seq = msg.get("g"), msg.get("seq")
            self.frame = {k: v for k, v in msg.items() if k not in ("v", "g", "seq")}
            return self.frame
        if msg["t"] != "sd":
            return None
        assert self.frame is not None and msg["g"] == self.g and msg["base"] == self.seq, "missing wire snapshot"
        out = dict(self.frame, now=msg["now"])
        out.update(msg.get("meta", {}))
        for k in msg.get("unset", []):
            out.pop(k)
        for k, diff in msg.get("rows", {}).items():
            if diff is None:
                out.pop(k)
                continue
            key = "name" if k == "players" else "id"
            rows = {r[key]: r for r in out.get(k, [])}
            for ident in diff.get("drop", []):
                del rows[ident]
            for row in diff.get("add", []):
                rows[row[key]] = row
            for ident, vals, *remove in diff.get("set", []):
                row = dict(rows[ident], **vals)
                for field in (remove[0] if remove else []):
                    del row[field]
                rows[ident] = row
            out[k] = [rows[i] for i in diff.get("order", rows)]
        self.seq, self.frame = msg["seq"], out
        return out
