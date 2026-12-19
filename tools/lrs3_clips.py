"""Convert the LRS3 test parquet into Lipcontext's clip format.

The clips are for private research scoring only. Keep the output out of Git.
"""
import argparse
import json
import pathlib
import sys

args = argparse.ArgumentParser(description=__doc__)
args.add_argument("parquet")
args.add_argument("output", type=pathlib.Path)
args.add_argument("--packages", help="folder containing the duckdb package")
args = args.parse_args()
if args.packages:
    sys.path.insert(0, args.packages)
import duckdb

TUNE = 261  # The other 400 clips are only for reporting.
args.output.mkdir(parents=True, exist_ok=True)
rows = duckdb.connect()
rows.execute("select idx, label, video from read_parquet(?) order by idx", [args.parquet])
count = 0
while row := rows.fetchone():
    index, label, video = row
    name = f"lrs3-{index:04d}"
    with open(args.output / f"{name}.bin", "wb") as out:
        for frame in video:
            for line in frame[4:92]:
                out.write(bytes(line[4:92]))
    meta = {
        "id": name,
        "text": label.strip(),
        "group": "tune" if count < TUNE else "test",
        "times": [i * 40 for i in range(len(video))],
    }
    (args.output / f"{name}.json").write_text(json.dumps(meta))
    count += 1
print(f"Wrote {count} clips to {args.output}")
