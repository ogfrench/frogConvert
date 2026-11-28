import hashlib
import json
from pathlib import Path
import re
import sys

# Public BSON 7.3.4 type constant, verified against the locked package and
# independently against its registry tarball. No path-wide or rule-wide ignore.
PUBLIC_CONSTANT = "07373754e9482796ca4918496f3b980f66198cd37b27281caefe0f8690580510"


def verified_public_constant(finding, dist=Path("dist"), bson=Path("node_modules/bson")):
    if finding.get("RuleID") != "generic-api-key":
        return False
    if finding.get("StartLine") != 1 or finding.get("EndLine") != 1:
        return False
    match = re.fullmatch(r"/scan/(assets/bson-[A-Za-z0-9_-]+\.js\.map)", finding.get("File", ""))
    if not match:
        return False
    if json.loads((bson / "package.json").read_text())["version"] != "7.3.4":
        return False
    source = (bson / "lib/bson.mjs").read_text()
    raw = (dist / match[1]).read_text()
    left, right = finding["StartColumn"] - 1, finding["EndColumn"]
    if not 0 <= left < right <= len(raw.encode()):
        return False
    if hashlib.sha256(raw.encode()[left:right]).hexdigest() != PUBLIC_CONSTANT:
        return False
    data = json.loads(raw)
    marker = re.search(r'"sourcesContent"\s*:\s*\[', raw)
    if not marker:
        return False
    pos = marker.end()
    decoder = json.JSONDecoder()
    for name in data["sources"]:
        while raw[pos] in " \t\r\n,":
            pos += 1
        start = pos
        value, pos = decoder.raw_decode(raw, pos)
        if len(raw[:start].encode()) <= left and right <= len(raw[:pos].encode()):
            return Path(name).name == "bson.mjs" and value == source
    return False


def main():
    findings = json.loads(Path(sys.argv[1]).read_text())
    if not isinstance(findings, list) or not findings:
        return 1
    failed = False
    for finding in findings:
        verified = verified_public_constant(finding)
        print(f"{finding['RuleID']}: {finding['File']}:{finding['StartLine']} ({'verified public BSON constant' if verified else 'unresolved'})")
        failed |= not verified
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
