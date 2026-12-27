"""Independently replay PinNest witnesses and global upper bounds at 50 digits."""

import json
import math
import random
import re
import subprocess
import sys
from copy import deepcopy
from decimal import Decimal
from functools import lru_cache
from pathlib import Path

from mpmath import mp

mp.dps = 50
SEED = 12072026
REPLAY_TOL = mp.mpf("1e-9")
CAP_TOL = mp.mpf("1e-12")
MAX_GAP = mp.mpf("1e-5")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def number(value):
    require(type(value) in (float, int, Decimal), "expected a number")
    require(math.isfinite(value) and (not value or float(value) != 0),
            "number outside binary64 range")
    x = mp.mpf(str(value))
    return x


def inputs(job):
    def measure(value):
        x = number(value)
        _, denominator = Decimal(str(value)).as_integer_ratio()
        require(10000 % denominator == 0, "input precision")
        return x

    require(isinstance(job,dict) and set(job)=={"angle","pairs"}, "job fields")
    require(isinstance(job["angle"], list) and isinstance(job["pairs"], list),
            "expected arrays")
    lo, hi = map(measure, job["angle"])
    require(-180 <= lo <= hi <= 180, "angle window")
    require(2 <= len(job["pairs"]) <= 24, "pair count")
    points = {}
    for row in job["pairs"]:
        require(isinstance(row, list), "expected pair array")
        label, *values = row
        require(re.fullmatch(r"[a-zA-Z][a-zA-Z0-9_-]{0,15}", label)
                and label not in points, "pair identifier")
        x, y, u, v, pin, hole, allowance = map(measure, values)
        require(max(map(abs, (x, y, u, v))) <= 500, "coordinates")
        require(0 < pin <= 100 and 0 < hole <= 100, "diameter")
        require(0 <= allowance <= 10, "allowance")
        points[label] = (mp.mpc(x, y), mp.mpc(u, v), (hole - pin) / 2 - allowance)
    return lo, hi, points


def check_cover(points, lo, hi, upper, proof):
    """Exclude a fit at upper on every closed interval by weighted variance."""
    cap = min(c for p, h, c in points)
    require(upper <= cap + CAP_TOL, "upper exceeds clearance cap")
    if proof is None:
        require(abs(upper - cap) < CAP_TOL, "unjustified cap")
        return 0

    @lru_cache(None)
    def terms(i, j):
        p, h, _ = points[i]
        q, k, _ = points[j]
        return abs(p - q)**2 + abs(h - k)**2, (h - k) * (p - q).conjugate()

    require(isinstance(proof, list) and proof, "missing cover")
    cursor = lo
    for segment in proof:
        require(isinstance(segment["weights"], list), "expected weights array")
        a, b = number(segment["lo"]), number(segment["hi"])
        require(cursor == a <= b <= hi, "broken cover")
        cursor = b
        weights = {}
        for index, raw in segment["weights"]:
            require(type(index) is int and 0 <= index < len(points)
                    and index not in weights, "invalid support index")
            w = number(raw)
            require(w > 0, "non-positive weight")
            weights[index] = w
        require(weights, "empty support")
        total = sum(weights.values())
        support = [(i, w / total) for i, w in weights.items()]

        # The weighted variance of h_i - R p_i is A - 2 Re(z exp(-i theta)).
        # A common translation within all radii would put it at most at cost.
        constant = cost = mp.zero
        z = mp.mpc(0)
        for n, (i, w) in enumerate(support):
            cost += w * (points[i][2] - upper)**2
            for j, v in support[:n]:
                d, cross = terms(i, j)
                constant += w * v * d
                z += w * v * cross
        start, end = mp.radians(a), mp.radians(b)
        phase = mp.arg(z)
        if start <= phase <= end:
            peak = abs(z)
        else:
            peak = max((z * mp.expj(-t)).real for t in (start, end))
        require(constant - 2 * peak - cost > 0, "insufficient exclusion")
    require(cursor == hi, "incomplete cover")
    return len(proof)


def verify(job, result):
    lo, hi, points = inputs(job)
    lower, upper = map(number, (result["lower"], result["upper"]))
    require(lower <= upper <= lower + MAX_GAP, "bound gap")
    require(abs(number(result["gap"]) - (upper - lower)) < CAP_TOL, "reported gap")
    def verify_pose(record):
        pose = record["pose"]
        angle = number(pose["angle"])
        require(lo <= angle <= hi, "pose outside window")
        translation = mp.mpc(number(pose["tx"]), number(pose["ty"]))
        rotation = mp.expj(mp.radians(angle))
        rows = record["rows"]
        require(isinstance(rows, list) and len(rows) == len(points), "row count")
        margins, squares = [], []
        for row, (label, (p, h, c)) in zip(rows, points.items()):
            error = rotation * p + translation - h
            margin = c - abs(error)
            require(row["id"] == label, "row order")
            for key, value in [("dx",error.real), ("dy",error.imag),
                               ("capacity",c), ("offset",abs(error)), ("margin",margin)]:
                require(abs(value-number(row[key])) < REPLAY_TOL, "row "+key)
            margins.append(margin)
            squares.append(abs(error)**2)
        rms=mp.sqrt(sum(squares)/len(squares))
        require(abs(number(record["rms"])-rms)<REPLAY_TOL,"rms")
        require(abs(number(record["lower"])-min(margins))<REPLAY_TOL,"minimum")
        return margins,rms

    margins,_ = verify_pose(result)
    discrepancy = abs(lower - min(margins))
    require(discrepancy < REPLAY_TOL, "attained lower bound")
    status = ("fit" if lower > REPLAY_TOL else
              "interference" if upper < -REPLAY_TOL else "boundary")
    require(status == result["status"], "sign classification")
    require(status != "fit" or min(margins) > 0, "unattained fit")
    count = check_cover(list(points.values()), lo, hi, upper, result["proof"])
    _, ls_rms = verify_pose(result["leastSquares"])
    # Centring eliminates translation. The best rotation of the centred
    # coordinates is the correlation phase or one of the angle limits.
    n=len(points)
    p0=sum(p for p,h,c in points.values())/n
    h0=sum(h for p,h,c in points.values())/n
    data=[(p-p0,h-h0) for p,h,c in points.values()]
    phase=mp.arg(sum(h*p.conjugate() for p,h in data))
    angles=[mp.radians(lo),mp.radians(hi)]
    if angles[0]<=phase<=angles[1]:
        angles.append(phase)
    ideal=min(mp.sqrt(sum(abs(mp.expj(a)*p-h)**2 for p,h in data)/n) for a in angles)
    require(abs(ls_rms-ideal)<REPLAY_TOL,"least squares baseline")
    return count, discrepancy, upper - lower


def examples():
    # Centre, radius and clearance are exact in each fixed-angle example.
    return [
        ({"angle": [0, 0], "pairs": [
            ["A", 0, 0, 0, 0, 2, 4, 0],
            ["B", 2, 0, 3, 0, 2, 3, 0]]}, "0.25"),
        ({"angle": [0, 0], "pairs": [
            ["A", 0, 0, 0, 5, 2, 4, 0],
            ["B", 0, 0, 3, -4, 2, 4, 0],
            ["C", 0, 0, -3, -4, 2, 4, 0]]}, "-4"),
        ({"angle": [-180, 180], "pairs": [
            ["A", 10, 0, 1, 12, 2, 2.4, 0.1],
            ["B", 0, 10, -9, 2, 2, 2.4, 0.1],
            ["C", 0, 0, 1, 2, 2, 2.4, 0.1]]}, "0.1"),
        ({"angle": [0, 0], "pairs": [
            ["X", 0, 0, 0, 0, 1, 3, 0],
            ["Y", 1, 0, 3, 0, 1, 3, 0]]}, "0"),
        ({"angle": [-180, 180], "pairs": [
            ["A", 500, -500, -500, 500, 100, 0.0001, 10],
            ["B", 500, -500, -500, 500, 0.0001, 100, 0]]}, "-59.99995"),
        ({"angle": [-180, -179.9999], "pairs": [
            ["A", 500, -500, -500, 500, 2, 2, 0],
            ["B", -500, 500, 500, -500, 2, 2, 0]]}, "0"),
    ]


def generated():
    rng = random.Random(SEED)
    for case in range(168):
        theta = round(rng.uniform(-160, 160), 4)
        radius = [0, 0.0001, 0.05, 5, 20, 180][case % 6]
        angle = ([-180, 180] if radius == 180 else
                 [round(theta - radius, 4), round(theta + radius, 4)])
        t = math.radians(theta)
        a, b = math.cos(t), math.sin(t)
        dx, dy = rng.uniform(-25, 25), rng.uniform(-25, 25)
        count = 24 if case % 13 == 0 else rng.randint(2, 10)
        pairs = []
        for index in range(count):
            x, y = rng.uniform(-250, 250), rng.uniform(-250, 250)
            if case % 7 == 0:
                u, v = rng.uniform(-500, 500), rng.uniform(-500, 500)
            else:
                jitter = [0.001, 0.1, 0.8, 3, 10][case % 5]
                u = a*x - b*y + dx + rng.uniform(-jitter, jitter)
                v = b*x + a*y + dy + rng.uniform(-jitter, jitter)
            pin = rng.uniform(2, 15)
            hole = pin + rng.uniform(0.4, 1.4)
            values = (x, y, u, v, pin, hole, rng.uniform(0, 0.12))
            pairs.append([f"P_{index}", *(round(val, 4) for val in values)])
        yield {"angle": angle, "pairs": pairs}


def negative_controls():
    # The two targets coincide, so the best offset magnitude is 1.
    job = {"angle": [-180, 0], "pairs": [
        ["A", 0, 0, 0, 0, 2, 3, 0], ["B", 2, 0, 0, 0, 2, 3, 0]]}
    result = {
        "pose": {"angle": -90, "tx": 0, "ty": 1},
        "rms":1,
        "rows": [{"id": k, "margin": -0.5, "offset":1, "capacity":0.5,
                  "dx":0,"dy":1 if k=="A" else -1} for k in ("A", "B")],
        "lower": -0.5, "upper": -0.499995, "gap": 0.000005, "status": "interference",
        "proof": [{"lo": a, "hi": b, "weights": [[0, 3], [1, 3]]}
                  for a, b in ((-180, -90), (-90, 0))]
    }
    result["leastSquares"] = {key:deepcopy(result[key]) for key in ("pose","rows","rms","lower")}
    verify(job, result)
    changed = [
        (("rows",0,"dx"),2),
        (("rows",0,"dy"),2),
        (("rows",0,"capacity"),0),
        (("rows",0,"offset"),2),
        (("rms",),-1),
        (("leastSquares","lower"),99),
        (("proof", 0, "lo"), -179),
        (("proof", 0, "hi"), -91),
        (("proof", 1, "hi"), -1),
        (("proof", 0, "weights", 0, 1), 0),
        (("proof", 0, "weights", 0, 1), -1),
        (("proof", 0, "weights", 0, 1), 30),
        (("proof", 0, "weights", 0, 0), 1),
        (("proof", 0, "weights", 0, 0), -1),
        (("proof",), None),
        (("proof",), []),
        (("pose", "tx"), 1),
        (("pose", "angle"), 90),
        (("pose", "ty"), float("nan")),
        (("lower",), -0.499999),
        (("gap",), 0),
        (("upper",), -0.49),
        (("rows", 0, "id"), "B"),
        (("rows", 0, "margin"), True),
        (("status",), "fit"),
    ]
    for path, bad in changed:
        mutated = deepcopy(result)
        obj = mutated
        for field in path[:-1]:
            obj = obj[field]
        obj[path[-1]] = bad
        try:
            verify(job, mutated)
        except ValueError:
            continue
        raise AssertionError(f"accepted mutation at {path}")

    # At -90 degrees the plates align exactly. Endpoints alone would wrongly
    # certify exclusion on this entire window. The reported pose still replays.
    job["pairs"][1][4] = -2
    result["rows"][1]["dy"]=1
    result["proof"] = [{"lo": -180, "hi": 0, "weights": [[0, 1], [1, 1]]}]
    try:
        verify(job, result)
    except ValueError as error:
        require(str(error) == "insufficient exclusion", "wrong rejection")
        return len(changed) + 1
    raise AssertionError("missed interior angle")


def batch():
    known = examples()
    jobs = [job for job, expected in known] + list(generated())
    reply = subprocess.run(
        ["node", str(Path(__file__).with_name("bridge.mjs"))],
        input=json.dumps(jobs), text=True, stdout=subprocess.PIPE, check=True)
    results = json.loads(reply.stdout, parse_float=Decimal)
    require(len(results) == len(jobs), "bridge result count")
    stats = []
    for i, (job, result) in enumerate(zip(jobs, results)):
        try:
            stats.append(verify(job, result))
            if i < len(known):
                expected = mp.mpf(known[i][1])
                require(number(result["lower"]) - REPLAY_TOL <= expected
                        <= number(result["upper"]) + CAP_TOL, "analytic optimum")
        except ValueError as error:
            raise ValueError(f"job {i}: {error}") from error
    counts, discrepancies, gaps = zip(*stats)
    print(json.dumps({
        "seed": SEED, "digits": mp.dps, "jobs": len(jobs),
        "analytic": len(known), "intervals": sum(counts), "caps": counts.count(0),
        "max_lower_error_mm": float(max(discrepancies)),
        "max_gap_mm": float(max(gaps)),
        "status": {s: sum(r["status"] == s for r in results)
                   for s in ("fit", "interference", "boundary")},
        "tamper_rejections": negative_controls(),
    }, sort_keys=True, separators=(",", ":")))


def read_json(path, limit):
    def unique(entries):
        fields = dict(entries)
        require(len(fields) == len(entries), "duplicate JSON key")
        return fields

    def reject(token):
        raise ValueError("invalid JSON number")

    with open(path, "rb") as stream:
        data = stream.read(limit + 1)
    require(len(data) <= limit, "file too large")
    return json.loads(data.decode("utf-8-sig"), parse_float=Decimal,
                      object_pairs_hook=unique, parse_constant=reject)


def single(job_path, solution_path):
    job = read_json(job_path, 16 * 1024)
    result = read_json(solution_path, 8 * 1024 * 1024)
    intervals, discrepancy, gap = verify(job, result)
    print(json.dumps({
        "verified": True, "digits": mp.dps, "pairs": len(job["pairs"]),
        "status": result["status"], "intervals": intervals,
        "lower_error_mm": float(discrepancy), "gap_mm": float(gap),
    }, sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    if len(sys.argv) == 1:
        batch()
    elif len(sys.argv) == 3:
        try:
            single(*sys.argv[1:])
        except (OSError, KeyError, TypeError, ArithmeticError,
                ValueError, RecursionError) as error:
            sys.exit(f"Verification failed: {error}")
    else:
        sys.exit("Usage: python proofcheck.py [JOB.json SOLUTION.json]")
