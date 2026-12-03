"""Assemble index.html from official PDB coordinates and a pinned 3Dmol.js bundle."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
CHAINS = {"1EMA": "A", "1M17": "A", "1BRS": "AD"}
WATER = {"HOH", "WAT", "DOD", "H2O"}
CDN = "https://cdn.jsdelivr.net/npm/3dmol@2.5.5/"
SOURCES = {
    **{f"{pdb}.pdb": f"https://files.rcsb.org/download/{pdb}.pdb" for pdb in CHAINS},
    "3Dmol-min.js": CDN + "build/3Dmol-min.js",
}
EXPECTED = {
    "1EMA.pdb": "f1b9fdc2b871cc41f21f645a21b4948ce12d79b29197256330b108c9b503b088",
    "1M17.pdb": "5b020cd186307d657de80611793554b074f6936a3443d33f81d9b1a58004962e",
    "1BRS.pdb": "0076aae54252706a8c8c02f7b1e71ce2394b0e928b413590b4ac12aade9e8f6c",
    "3Dmol-min.js": "f7cc78921ae72e7623e89cdd111434f58c2efddd2ffda1cd212644b406fb8016",
}


def read_inputs(cache, fetch):
    inputs = {}
    for filename, url in SOURCES.items():
        path = cache / filename
        if fetch and not path.exists():
            with urlopen(url, timeout=45) as response:
                path.write_bytes(response.read())
        contents = path.read_bytes()
        digest = hashlib.sha256(contents).hexdigest()
        if digest != EXPECTED[filename]:
            raise ValueError(f"{filename}: source SHA-256 changed ({digest})")
        inputs[filename] = contents.decode("utf-8")
    return inputs


def prepare(raw, chains):
    lines = raw.splitlines()
    if any(line.startswith("MODEL ") for line in lines):
        raise ValueError("This build expects single-model PDB entries.")
    kept = [
        line for line in lines
        if line.startswith(("ATOM  ", "HETATM"))
        and line[21] in chains
        and line[17:20].strip() not in WATER
    ]
    # The three inputs only have tied A/B conformers. Use blank and A consistently
    # so rendering and analysis never combine mutually exclusive atom positions.
    if any(line[16] not in " AB" for line in kept):
        raise ValueError("Unexpected alternate-location identifier.")
    atoms = {}
    for line in kept:
        if line[16] != "B":
            atoms[line[6:11]] = line[:16] + " " + line[17:]
    if {line[21] for line in atoms.values()} != set(chains):
        raise ValueError(f"Missing expected chains {chains}")

    residues = {(line[21], line[22:27], line[17:20]) for line in atoms.values()}
    output = []
    for line in lines:
        if line.startswith(("ATOM  ", "HETATM")) and line[6:11] in atoms:
            output.append(atoms[line[6:11]])
        elif line.startswith("TER ") and line[21] in chains:
            output.append(line)
        elif line.startswith("HELIX ") and line[19] in chains and line[31] in chains:
            output.append(line)
        elif line.startswith("SHEET ") and line[21] in chains and line[32] in chains:
            output.append(line)
        elif line.startswith("LINK "):
            left = (line[21], line[22:27], line[17:20])
            right = (line[51], line[52:57], line[47:50])
            if left in residues and right in residues and line[16] in " A" and line[46] in " A":
                output.append(line)
        elif line.startswith("CONECT") and line[6:11] in atoms:
            partners = [line[i:i + 5] for i in range(11, 31, 5) if line[i:i + 5] in atoms]
            if partners:
                output.append(line[:11] + "".join(partners))
    return "\n".join(line.rstrip() for line in output) + "\nEND\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, type=Path, help="directory for original downloads")
    parser.add_argument("--download", action="store_true", help="download missing inputs")
    parser.add_argument("--output", type=Path, default=ROOT / "index.html")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    inputs = read_inputs(args.cache, args.download)
    datasets = {pdb: prepare(inputs[f"{pdb}.pdb"], chains) for pdb, chains in CHAINS.items()}
    bundle = inputs["3Dmol-min.js"].split("\n//# sourceMappingURL=", 1)[0]
    license_text = (ROOT / "prep" / "3Dmol-LICENSE.txt").read_text(encoding="utf-8")
    template = (ROOT / "prep" / "index.template.html").read_text(encoding="utf-8")
    html = (template.replace("VENDOR_LICENSE", license_text.replace("-->", "--&gt;"))
            .replace("/* VENDOR_SCRIPT */", bundle)
            .replace("/* STRUCTURE_DATA */", json.dumps(datasets, separators=(",", ":")).replace("<", "\\u003c"))
            .replace("/* APPLICATION */", (ROOT / "prep" / "app.js").read_text(encoding="utf-8")))
    args.output.write_text(html, encoding="utf-8", newline="\n")
    print(f"Wrote {args.output} ({args.output.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
