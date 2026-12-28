import hashlib
import json
from pathlib import Path
import re
import sys

# Public BSON source map match, one per verified release, checked against the locked
# package and independently against its registry tarball. No path-wide or rule-wide ignore.
PUBLIC_CONSTANTS = {
    "7.3.4": "07373754e9482796ca4918496f3b980f66198cd37b27281caefe0f8690580510",
    "7.4.0": "3645e8415b447838678f4b3f7d268abc7b270407aa47887a7c6f87bb7ff0dcbf",
}

# These hashes identify generated VLQ mapping segments. Source contents are verified separately.
CYNEFIN_MAPPING_HASHES = {
    "3e989aab0e05ae1b1c835c6266b7149975657960863860160f456ecfd68eaa68",
    "c4a8a387bb463471bfd034583fa19fb96f9d391daf03707aa825d0b84373a511",
    "02b7b2db116bc67345752cfc187a650973e3c6cd48e3b0d745dc28e053899878",
    "f62f6f4f0e965761865fa77ecb2d18f3364ed78b156b8331eaf23e203e976163",
    "98a3df01800d8bd27c1984e7b8c2c374a2e7c40980775c0e0d7c9fc2899c0c6f",
}

# These hashes identify minified identifier-name pairs in the `names` array of the
# Mermaid parser chunk map. Source contents are verified separately.
MERMAID_NAME_HASHES = {
    "21b4de79d43c26d95304fad2c78df916e97222f67f430257978132a100e52a26",
    "e29a484ef0b22195a2cda4f5cb27323d4c36b1e12700ab3083df4ef0052f5189",
    "27edad1ce79a9a380de49326c75a8db83f0dee6dbd78fe1c31ef4f3518ca0641",
    "4fb2c5f7631ed732d2a466b9cad9fabc7eb3a39bcd3c5e509b8a86de44aaa9eb",
    "2beb514e629f59eaed243857902b16cc45800fa57773805dac27298228460428",
    "9350bf89c7a6b6be63b71b9717aafb45d68163271157c6b91b3b3a057b3778c8",
    "97c2cd2e0eb7424f72ded5d768ff456423418165305ff7cfe2775ec0edab5d77",
}


def verified_public_constant(finding, dist=Path("dist"), bson=Path("node_modules/bson")):
    if finding.get("RuleID") != "generic-api-key":
        return False
    if finding.get("StartLine") != 1 or finding.get("EndLine") != 1:
        return False
    match = re.fullmatch(r"/scan/(assets/bson-[A-Za-z0-9_-]+\.js\.map)", finding.get("File", ""))
    if not match:
        return False
    expected = PUBLIC_CONSTANTS.get(json.loads((bson / "package.json").read_text())["version"])
    if expected is None:
        return False
    source = (bson / "lib/bson.mjs").read_text()
    raw = (dist / match[1]).read_text()
    left, right = finding["StartColumn"] - 1, finding["EndColumn"]
    if not 0 <= left < right <= len(raw.encode()):
        return False
    if hashlib.sha256(raw.encode()[left:right]).hexdigest() != expected:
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


def verified_cynefin_mapping(finding, dist=Path("dist"), parser=Path("node_modules/@mermaid-js/parser")):
    if finding.get("RuleID") != "generic-api-key":
        return False
    if finding.get("StartLine") != 1 or finding.get("EndLine") != 1:
        return False
    path = re.fullmatch(r"/scan/(assets/(?:cynefin|chunk-[A-Z0-9]+)-[A-Za-z0-9_-]+\.js\.map)", finding.get("File", ""))
    if not path or json.loads((parser / "package.json").read_text())["version"] != "1.2.1":
        return False

    raw = (dist / path[1]).read_bytes()
    left, right = finding["StartColumn"] - 1, finding["EndColumn"]
    mappings = re.match(rb'\{"version":3,"mappings":"([A-Za-z0-9+/;,]+)"', raw)
    names = re.search(rb'"names":\[(.*?)\],"sources":\[', raw, re.DOTALL)
    digest = hashlib.sha256(raw[left:right]).hexdigest()
    if mappings and mappings.start(1) <= left < right <= mappings.end(1):
        if digest not in CYNEFIN_MAPPING_HASHES:
            return False
    elif names and names.start(1) <= left < right <= names.end(1):
        if digest not in MERMAID_NAME_HASHES:
            return False
    else:
        return False

    sourcemap = json.loads(raw)
    sources = sourcemap["sources"]
    contents = sourcemap["sourcesContent"]
    if not sources or len(sources) != len(contents):
        return False
    for source, content in zip(sources, contents):
        relative = re.fullmatch(
            r"(?:\.\./)+node_modules/@mermaid-js/parser/dist/"
            r"(chunks/mermaid-parser\.core/chunk-[A-Z0-9]+\.mjs|mermaid-parser\.core\.mjs)",
            source,
        )
        if not relative or (parser / "dist" / relative[1]).read_text() != content:
            return False
    return True


def main():
    findings = json.loads(Path(sys.argv[1]).read_text())
    if not isinstance(findings, list) or not findings:
        return 1
    failed = False
    for finding in findings:
        if verified_public_constant(finding):
            disposition = "verified public BSON constant"
        elif verified_cynefin_mapping(finding):
            disposition = "verified generated Mermaid source map segment"
        else:
            disposition = "unresolved"
            failed = True
        print(f"{finding['RuleID']}: {finding['File']}:{finding['StartLine']} ({disposition})")
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
