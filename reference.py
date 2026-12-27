"""Independent numerical cross-check. Run with python -I -B reference.py.

For fixed angles this is a convex epigraph problem. With rotation SLSQP
is local. Several starts reduce the chance of missing another maximum,
but agreement on these synthetic examples is not a global certificate.
"""
import json
import math
from pathlib import Path
from random import Random
import subprocess

import numpy as np
from scipy.optimize import minimize

SEED = 291173
TOL = 1.1e-5  # mm


def row(i, x, y, u, v, c=1):
    return [f"P{i}", x, y, u, v, 6, 8 + 2 * c, 1]


def analytical():
    # For two pins the best residual separation d is the distance between
    # the two required translations. Margin = min(c1,c2,(c1+c2-d)/2).
    for i, (c1, c2, d) in enumerate([
        (1, 1, 0), (1, 1, 2), (1, 1, 3), (0.1, 3, 1),
        (0.1, 3, 4), (-0.3, 3, 0), (0.001, 0.001, 0.0019),
    ]):
        pairs = [row(1, 0, 0, 3, 4, c1), row(2, 10, 0, 13+d, 4, c2)]
        yield f"pair-{i}", dict(angle=[0, 0], pairs=pairs), min(c1, c2, (c1+c2-d)/2)
    origin = row(1, 0, 0, 0, 0)
    turn = row(2, 10, 0, 6, 8)
    yield "free-turn", dict(angle=[-180, 180], pairs=[origin, turn]), 1
    yield "endpoint", dict(angle=[-90, 0], pairs=[origin, turn]), 1-math.sqrt(20)
    back = row(2, 10, 0, -10, 0)
    yield "wrap", dict(angle=[-180, 180], pairs=[origin, back]), 1
    # The required translations are (5,0), (-3,4), (-3,-4).
    # All lie on a circle of radius 5 and their hull contains its centre.
    tri = [row(1, 0, 0, 5, 0), row(2, 20, 0, 17, 4), row(3, 0, 20, -3, 16)]
    yield "triple", dict(angle=[0, 0], pairs=tri), -4
    rigid = [row(1, 0, 0, 7, -3), row(2, 10, 0, 7, 7), row(3, 0, 10, -3, -3)]
    yield "rigid", dict(angle=[80, 120], pairs=rigid), 1


def seeded():
    rand = Random(SEED)
    draw = rand.uniform
    for i in range(48):
        target = rand.randint(-150, 150)
        lo, hi = [(target, target), (-180, 180), (target-5, target+2),
                  (target+1, target+3), (-125, 150), (-180, 180)][i % 6]
        a = math.radians(target)
        s, c = math.sin(a), math.cos(a)
        tx, ty = draw(-50, 50), draw(-50, 50)
        pairs = []
        for j in range(rand.randint(3, 8)):
            x, y = draw(-100, 100), draw(-100, 100)
            u = c*x - s*y + tx + draw(-0.6, 0.6)
            v = s*x + c*y + ty + draw(-0.6, 0.6)
            pin, extra, allowance = draw(3, 10), draw(0.2, 2.5), draw(0, 0.4)
            if i % 6 == 4:  # Unrelated patterns with competing local extrema
                u, v = draw(-100, 100), draw(-100, 100)
            if i % 6 == 5:  # A single tight pin even after registration
                extra = 0.01 if j == 0 else 12
            values = (x, y, u, v, pin, pin+extra, allowance)
            pairs.append([f"P{j}", *(round(z, 4) for z in values)])
        yield f"seed-{i}", dict(angle=[lo, hi], pairs=pairs), None


def optimize(job):
    x, y, u, v, pin, hole, allowance = np.array([r[1:] for r in job["pairs"]]).T
    clearance = (hole-pin)/2 - allowance
    # Centre both sets so the translation represents centroid displacement.
    x, y, u, v = (z-z.mean() for z in (x, y, u, v))
    scale = max(1, np.sqrt(np.mean(x*x+y*y)))
    lo, hi = np.deg2rad(job["angle"]) * scale

    def residual(z):
        a = z[3]/scale
        c, s = math.cos(a), math.sin(a)
        rx, ry = c*x-s*y, s*x+c*y
        dx, dy = rx+z[0]-u, ry+z[1]-v
        return dx, dy, rx, ry

    def slack(z):
        dx, dy, _, _ = residual(z)
        # Smooth at zero by at most 1e-9 mm. Score actual distances below.
        return clearance-z[2]-np.sqrt(dx*dx+dy*dy+1e-18)

    def jac(z):
        dx, dy, rx, ry = residual(z)
        length = np.sqrt(dx*dx+dy*dy+1e-18)
        return np.column_stack((-dx/length, -dy/length, -np.ones_like(dx),
                                (dx*ry-dy*rx)/(scale*length)))

    best = -math.inf
    failures = 0
    count = 1 if lo == hi else max(3, math.ceil((job["angle"][1]-job["angle"][0])/30)+1)
    for a in np.linspace(lo, hi, count):
        start = np.array([0., 0., 0., a])
        start[2] = min(slack(start))
        result = minimize(lambda z: -z[2], start, method="SLSQP",
                          jac=lambda z: np.array([0., 0., -1., 0.]),
                          bounds=[(None, None)]*3 + [(lo, hi)],
                          constraints={"type": "ineq", "fun": slack, "jac": jac},
                          options={"ftol": 1e-8, "maxiter": 300})
        if not result.success or not np.isfinite(result.x).all():
            failures += 1
            continue
        dx, dy, _, _ = residual(result.x)
        best = max(best, float(min(clearance-np.hypot(dx, dy))))
    if not math.isfinite(best):
        raise RuntimeError(f"All {count} starts failed for {job}")
    return best, count, failures


def validate(job, answer, best):
    lo, hi = job["angle"]
    lower, upper = answer["lower"], answer["upper"]
    pose = answer["pose"]
    if not lo <= pose["angle"] <= hi or not 0 <= upper-lower <= 1e-5:
        raise ValueError("angle or optimality gap out of range")
    a = math.radians(pose["angle"])
    c, s = math.cos(a), math.sin(a)
    achieved = min(
        (hole-pin)/2 - allowance - math.hypot(c*x-s*y+pose["tx"]-u, s*x+c*y+pose["ty"]-v)
        for _, x, y, u, v, pin, hole, allowance in job["pairs"]
    )
    if not abs(achieved-lower) <= 1e-8:
        raise ValueError("pose does not reproduce claimed margin")
    if not abs(best-lower) <= TOL or best > upper+1e-8:
        raise ValueError("independent optimum disagrees")


def negative_controls():
    # In pair-0 the exact solution translates by (3,4) with margin 1.
    _, job, best = next(analytical())
    pose = dict(angle=0, tx=3, ty=4)
    good = dict(pose=pose, lower=1, upper=1)
    validate(job, good, best)
    bad = {
        "altered_pose": dict(good, pose=dict(pose, tx=4)),
        "false_optimum": dict(pose=dict(pose, tx=4), lower=0, upper=0),
        "excessive_gap": dict(good, upper=1.01),
    }
    for name, answer in bad.items():
        try:
            validate(job, answer, best)
        except ValueError:
            continue
        raise RuntimeError(f"Control accepted: {name}")
    return sorted(bad)


def main():
    exact = list(analytical())
    cases = exact + list(seeded())
    # Finish numerical work before invoking the solver under test.
    refs = [optimize(job) for _, job, _ in cases]
    bridge = Path(__file__).with_name("bridge.mjs")
    replies = json.loads(subprocess.check_output(
        ["node", str(bridge)], input=json.dumps([j for _, j, _ in cases]),
        text=True, timeout=90))
    differences = []
    for (name, job, known), (best, _, _), answer in zip(cases, refs, replies, strict=True):
        if known is not None and abs(best-known) > 1e-7:
            raise RuntimeError(f"{name}: SLSQP obtained {best}, expected {known}")
        try:
            validate(job, answer, best)
        except ValueError as error:
            raise RuntimeError(f"{name}: {error}, SLSQP={best}, "
                               f"solver=[{answer['lower']}, {answer['upper']}]") from error
        differences.append(abs(best-answer["lower"]))
    print(json.dumps({
        "method": "SciPy SLSQP multistart, local numerical comparison only",
        "seed": SEED, "analytical": len(exact), "seeded": len(cases)-len(exact),
        "compared": len(differences), "tolerance_mm": TOL,
        "fixed_angles": sum(j["angle"][0] == j["angle"][1] for _, j, _ in cases),
        "starts": sum(n for _, n, _ in refs),
        "discarded_starts": sum(f for _, _, f in refs),
        "max_abs_difference_mm": round(max(differences), 8),
        "negative_controls_rejected": negative_controls(),
    }, indent=2))


if __name__ == "__main__":
    main()
