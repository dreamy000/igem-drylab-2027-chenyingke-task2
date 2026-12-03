"""Independently audit the PDB coordinates actually embedded in index.html."""
import argparse
from collections import Counter, defaultdict
from decimal import Decimal
from html.parser import HTMLParser
from itertools import product
import json
from math import sqrt
from pathlib import Path


class EmbeddedData(HTMLParser):
    def __init__(self):
        super().__init__()
        self.inside = False
        self.data = ""
        self.references = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        self.inside = tag == "script" and attrs.get("id") == "structure-data"
        self.references.extend(value for name, value in attrs.items()
                               if name in {"src", "href", "srcset"} and value)

    def handle_endtag(self, tag):
        if tag == "script":
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.data += data


def squared_distance(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b))


def near_residues(groups, candidates, targets):
    """Compare per residue, independently of the JavaScript atom-pair pass."""
    result = {}
    target_atoms = [atom for key in targets for atom in groups[key]]
    for key in candidates:
        closest = min((squared_distance(a[1], b[1]), a[0], b[2], b[0])
                      for a, b in product(groups[key], target_atoms))
        result[key] = closest
    return result


def verify(id_, pdb, expected_chains, target, expected_counts):
    lines = pdb.splitlines()
    atoms = [line for line in lines if line.startswith(("ATOM  ", "HETATM"))]
    assert {line[21] for line in atoms} == set(expected_chains)
    assert all(line[17:20] not in {"HOH", "WAT", "DOD", "H2O"} and line[16] == " " for line in atoms)
    groups = defaultdict(list)
    for line in atoms:
        if line[76:78].strip().upper() in {"H", "D", "T"}:
            continue
        key = (line[21], int(line[22:26]), line[26].strip(), line[17:20].strip())
        xyz = tuple(int(Decimal(line[i:i + 8]) * 1000) for i in (30, 38, 46))
        groups[key].append((line[12:16].strip(), xyz, key))
    if target:
        focus = [key for key in groups if key[-1] == target]
        assert len(focus) == 1
        if target == "CRO":
            assert focus == [("A", 66, "", "CRO")]
            assert len([line for line in lines if line.startswith("LINK") and "CRO" in line]) == 2
            assert len([key for key in groups if key[-1] == "MSE"]) == 4
        candidates = [key for key in groups if key not in focus]
        distances = near_residues(groups, candidates, focus)
    else:
        a = [key for key in groups if key[0] == "A"]
        d = [key for key in groups if key[0] == "D"]
        distances = near_residues(groups, a, d) | near_residues(groups, d, a)
    contacts = {key: data for key, data in distances.items() if data[0] <= 25_000_000}
    counts = Counter(key[0] for key in contacts)
    assert counts == expected_counts, (id_, counts)
    closest = sorted(contacts.items(), key=lambda item: item[1][0])[:2]
    last_inside = max(pair[0] for pair in contacts.values())
    first_outside = min(pair[0] for key, pair in distances.items() if key not in contacts)
    print(f"{id_}  atoms={len(atoms)}  heavy={sum(map(len, groups.values()))}  contacts={dict(counts)}")
    for key, (d2, atom, target_key, target_atom) in closest:
        print(f"  {label(key)} {atom} -> {label(target_key)} {target_atom} = {sqrt(d2) / 1000:.6f} Å")
    print(f"  nearest cutoff values: {sqrt(last_inside) / 1000:.6f} Å inside, {sqrt(first_outside) / 1000:.6f} Å outside")
    return {label(key): f"{sqrt(pair[0]) / 1000:.3f}" for key, pair in contacts.items()}


def label(key):
    chain, number, insertion, name = key
    return f"{chain}:{name} {number}{insertion}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path, nargs="?", default=Path(__file__).resolve().parents[1] / "index.html")
    parser.add_argument("--contacts-json", type=Path, help="optionally save every contact's minimum")
    args = parser.parse_args()
    parsed = EmbeddedData()
    parsed.feed(args.html.read_text(encoding="utf-8"))
    assert not parsed.references, parsed.references
    data = json.loads(parsed.data)
    assert set(data) == {"1EMA", "1M17", "1BRS"}
    results = {
        "1EMA": verify("1EMA", data["1EMA"], "A", "CRO", {"A": 26}),
        "1M17": verify("1M17", data["1M17"], "A", "AQ4", {"A": 20}),
        "1BRS": verify("1BRS", data["1BRS"], "AD", None, {"A": 22, "D": 19}),
    }
    if args.contacts_json:
        args.contacts_json.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
