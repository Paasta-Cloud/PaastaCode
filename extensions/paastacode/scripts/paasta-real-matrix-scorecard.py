#!/usr/bin/env python3
"""Aggregate only explicitly supplied PaastaCode fixture run reports."""

import argparse
from collections import Counter, defaultdict
import json
import math
import os
import pathlib
import re
import statistics
import tempfile

RUN = re.compile(r"paasta-real-matrix-[A-Za-z0-9_-]{1,48}")
SAFE_LABEL = re.compile(r"[\w .+:/()_-]{1,160}", re.UNICODE)
MAX_FILE = 8 * 1024 * 1024

def report_path(raw):
    path = pathlib.Path(raw)
    roots = {pathlib.Path(tempfile.gettempdir()).resolve()}
    if os.environ.get("LOCALAPPDATA"):
        roots.add((pathlib.Path(os.environ["LOCALAPPDATA"]) / "Temp").resolve())
    if not path.is_absolute() or path.name != "qa-results.jsonl" or not RUN.fullmatch(path.parent.name):
        raise ValueError("Expected an explicit qa-results.jsonl under a paasta-real-matrix-* temporary fixture")
    if path.is_symlink() or path.parent.is_symlink() or path.parent.resolve().parent not in roots:
        raise ValueError("Report must remain inside a direct temporary fixture directory")
    if path.exists() and (path.resolve().parent != path.parent.resolve() or path.stat().st_size > MAX_FILE):
        raise ValueError("Unexpected report size or location")
    return path

def each_row(path):
    with path.open("rb") as file:
        total = 0
        for line in file:
            total += len(line)
            if total > MAX_FILE:
                raise ValueError("Fixture report size exceeded")
            if not line.endswith(b"\n"):
                continue  # File may still be receiving its final row.
            try:
                row = json.loads(line)
            except (UnicodeError, ValueError):
                yield None
                continue
            yield row

def timed(rows, key):
    values = sorted(r[key] for r in rows if type(r.get(key)) in (int, float)
                    and 0 <= r[key] <= 24 * 3600 * 1000)
    if not values:
        return None
    return {"n": len(values), "median": round(statistics.median(values), 1),
            "p95": round(values[math.ceil(0.95 * len(values)) - 1], 1)}

def label(value, fallback):
    return value if isinstance(value, str) and SAFE_LABEL.fullmatch(value) else fallback

def upstream(row):
    wire = row.get("wire")
    return (type(row.get("calls")) is int and row["calls"] > 0 and isinstance(wire, list)
            and any(isinstance(r, dict) and type(r.get("http")) is int and 200 <= r["http"] < 300 for r in wire))

def app(row):
    return row.get("card") is True and row.get("marker") is True and row.get("finished") is True

def groups(rows):
    by_project, by_operation = defaultdict(list), defaultdict(list)
    for row in rows:
        name = row.get("name")
        project, _, operation = name.partition(" / ") if isinstance(name, str) else ("", "", "")
        by_project[label(project.strip(), "unknown")].append(row)
        by_operation[label(operation.strip(), "unknown")].append(row)
    def brief(records):
        return {"cases": sorted(r["case"] for r in records),
                "endToEndMs": timed(records, "elapsedMs"),
                "appCpuMs": timed(records, "appCpuMs")}
    return {name: {key: brief(v) for key, v in sorted(data.items())}
            for name, data in [("project", by_project), ("operation", by_operation)]}

def summarize(paths):
    first, duplicates, malformed = {}, Counter(), 0
    completed = []
    for path in paths:
        end = False
        for row in each_row(path):
            if isinstance(row, dict) and row.get("event") == "complete":
                end = True
                continue
            if (not isinstance(row, dict) or type(row.get("case")) is not int
                    or not 1 <= row["case"] <= 300 or type(row.get("pass")) is not bool):
                malformed += 1
                continue
            if row["case"] in first:
                duplicates[row["case"]] += 1
                continue
            first[row["case"]] = row
        completed.append({"fixture": path.parent.name, "complete": end})
    rows = list(first.values())
    fails = defaultdict(list)
    for row in rows:
        if not upstream(row):
            fails["noHttp2xxUpstreamProof"].append(row["case"])
        if not app(row):
            fails["incompleteApplicationEvidence"].append(row["case"])
        if not row["pass"]:
            issue = row.get("issue")
            allow = ["upstream", "app", "timeout", "tool", "card", "provider", "http", "finish", "execution"]
            bucket = issue if issue in allow else "unclassified"
            fails["recordedFailure:" + bucket].append(row["case"])
    passed = [r for r in rows if r["pass"] and upstream(r) and app(r)]
    return {"fixtures": completed, "distinctObserved": len(rows),
            "observedCases": sorted(first), "missingCases": sorted(set(range(1,301)) - first.keys()),
            "reportedPass": sum(r["pass"] for r in rows), "httpUpstreamProof": sum(upstream(r) for r in rows),
            "appProof": sum(app(r) for r in rows), "httpAndAppPassed": len(passed),
            "rendererProof": "not measured by JSONL", "repeatedRows": dict(sorted(duplicates.items())),
            "ignoredRows": malformed, "failureClasses": {k: sorted(v) for k,v in sorted(fails.items())},
            "timingsForHttpAndAppPassedOnly": groups(passed)}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", nargs="+", help="Explicit absolute qa-results.jsonl fixture reports, original run first")
    args = parser.parse_args()
    try:
        paths = list(dict.fromkeys(report_path(path) for path in args.fixture))
        print(json.dumps(summarize(paths), ensure_ascii=False, indent=2))
    except (OSError, ValueError):
        parser.error("Could not read the explicitly named fixture report(s)")

if __name__ == "__main__":
    main()
