# PinNest technical report

## Purpose

Hole-pattern alignment is an established inspection task. [Verisurf's example](https://www.verisurf.com/blog/article/tech-tip-best-fit-a-hole-pattern/) and [QUINDOS 2D Gauging](https://hexagon.com/-/media/project/one-web/master-site/mi/products-mi/quindos-miscellaneous-options/quindos_2d_gauging_en.pdf) describe fitting hole patterns. The [NIST review of geometric tolerancing and CMM algorithms](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=821119) discusses one-sided minimax fitting.

Here the operator already has labelled centres and diameters. One global motion must work for all rows. Minimising average squared displacement can favour loosely toleranced pairs at the expense of tighter ones. This tool isolates that effect, gives a replayable upper bound and shows the sensitivity of a specific pose. No claim is made about the performance of commercial inspection systems.

## Contract and model

Use 2–24 pairs, coordinates within ±500 mm, positive diameters up to 100 mm and a radial allowance of 0–10 mm. Job files use UTF-8 up to 16 KiB. Each ID starts with an ASCII letter and contains at most 16 letters, digits, underscores or hyphens. IDs must be unique. Use plain decimal numbers with up to four places. CSV has the exact eight-column header shown in the README, no quotes, no embedded delimiters and no empty fields. JSON has just two keys. The first is `angle`, a closed nondecreasing interval in degrees within [−180,180]. The second is `pairs`, an array of eight-element rows in CSV order. See [plate.json](examples/plate.json).

For pin pᵢ, hole hᵢ, rotation R and translation t, define

```text
cᵢ = (hole diameter − pin diameter)/2 − radial allowance
dᵢ(θ) = hᵢ − R(θ) pᵢ
marginᵢ = cᵢ − ‖t − dᵢ(θ)‖
M = max over θ,t of minᵢ marginᵢ
```

Each allowance can represent the worst norm of an unknown relative centre error for that pair. The triangle inequality is tight for the adverse direction. This is a simultaneous, bounded-error calculation with a common chosen pose. There is no probability distribution. A guarantee applies only to the supplied bounds. Correlated errors, uncertain diameters and real fitting procedures require their own interpretation. Translation is free. Reflection and reassignment are prohibited.

## Global bound

For a trial margin m ≤ min cᵢ, admissible translations lie in disks of radius rᵢ = cᵢ − m centred at dᵢ. A single negative capacity rules out positive fit. Negative trial margins allow the optimizer to measure interference as well.

At fixed θ, minimise the maximum of the functions ‖t − dᵢ‖² − rᵢ². The objective is convex. At the minimum, zero belongs to the convex hull of the gradients of the active functions. Thus t is a convex combination of tight centres. In the plane at most three suffice. The solver enumerates singletons, line segments and noncollinear triples. It solves the equal-power equations on each support and retains nonnegative barycentric weights. Degenerate collinear cases have one- or two-point supports. It chooses the highest resulting dual value. It always checks the attainable margin using the actual coordinates, including pairs off the support.

For any nonnegative normalised weights, a feasible t implies

```text
Σᵢ wᵢ rᵢ² ≥ Σᵢ wᵢ ‖t − dᵢ‖²
          ≥ Σᵢ<ⱼ wᵢ wⱼ ‖(hᵢ − hⱼ) − R(θ)(pᵢ − pⱼ)‖².
```

The second inequality drops the squared distance to the weighted centroid. The final sum has the form A − 2(B cos θ + C sin θ). Its minimum over a closed angular interval occurs at an endpoint or the included phase atan2(C,B). If this minimum exceeds the left side, **the entire interval is excluded**. A weight vector found at a midpoint can therefore rule out many other angles. The solver evaluates distances in residual coordinates and subtracts a scale-dependent numerical guard. It splits uncertain intervals and only advances the upper bound after covering the whole domain. A null proof uses the direct capacity cap.

Bisection starts at the attained rigid least-squares fit and the cap. A pose within 2 × 10⁻⁷ mm below a trial advances only the actual attained value. If an angular interval shrinks below 10⁻¹² degree without resolution, one shifted trial is allowed. The hard cap is 6,000 fixed-angle power solves per optimisation, each O(n³). It stops with a gap at most 10⁻⁵ mm or reports unresolved. A second optimisation removes the allowances for comparison. A fit needs a positive lower bound above 10⁻⁹ mm, interference a negative upper bound below −10⁻⁹ mm. All other converged cases are labelled near contact. These are numerical bounds using floating point, without directed-rounding guarantees.

The independent [proof checker](proofcheck.py) uses 50-digit arithmetic. It recomputes every offset, capacity, row margin, minimum, RMS, rigid least-squares objective and bound. It checks ordered coverage without holes, normalises each support, and evaluates the sinusoid in complex coordinates. Cap and gap comparisons allow 10⁻¹² mm discrepancy. Pose replay allows 10⁻⁹ mm. This validates the numerical witness for the supplied data. It does not authenticate the files, establish compliance, or validate unrelated extra fields. For complete export consistency rerun the CLI check.

## Local play and output

The fixed-angle intersection boundary consists of circular arcs. Split each circle at intersections and axis extrema, retain arcs inside all disks and sum signed chord triangles plus circular segments. Coincident disks count once. The displayed X and Y spans are independent projections. External near-tangencies within 10⁻¹² mm or areas at most 10⁻¹⁸ mm² are treated as unresolved area. Area never determines the global sign.

For an additional isotropic translation error u, replace each cᵢ by cᵢ − u. Keep the probe translation fixed. Write a = ‖pᵢ‖, b = ‖hᵢ − t‖. Squared offset at phase difference δ is (a − b)² + 4ab sin²(δ/2). For each row compute the admissible angular arc containing the probe, then intersect these arcs with the user limits. The farthest-position tangency comparison allows 10⁻¹² mm for numerical equality. A stationary vector gives no further restriction when the probe fits. The seam at ±180° stays split. A nonpositive or numerically uncertain starting reserve gives no interval. The reported angle range is local to this pose and origin. Recentring a drawing changes the pivot. It does not optimise over new translations as the angle changes.

[engine.mjs](engine.mjs) supplies the solver, comparators, region and play queries. The CLI and browser share [io.mjs](io.mjs). An ES module worker performs each web solve, with obsolete responses discarded. The site has relative assets and no upload service. Reload requires the static files. Loaded pages handle local files offline.

| File | Contents |
|---|---|
| job.json | Complete inputs and rotation bounds |
| pairs.csv | Input measurements only |
| solution.json | Full pose, radial results, least-squares baseline, bound and zero-based supports |
| margins.csv | Per-pair residual components in mm, offset, capacity and three margins |
| window.json | Translation disks, arcs indexed by disk, area, box and local turn ranges for the solved pose |
| comparison.json | Nominal pose and a separate fit without allowances |

Arc endpoints use radians around each translation disk. Rotation results use degrees. The exported sensitivity table samples additional translation radii from 0 to 90% of positive attained margin in 10% steps, skipping settings within the sign guard. Only its angular diagnostics are rounded to 12 decimal degrees, following observed browser and Node last-bit differences in atan2. The witness retains full precision. Interactive probes and user-entered play are exploratory. They do not edit the saved job.

## Evidence

| Test | Observed |
|---|---|
| Node | 27 groups including 600 analytical two-pin checks (seed 5229) and 120 direct scan and bisection comparisons for coupled motion (seed 544). |
| [Witness replay](evidence/proofcheck.json) | 174 jobs, 44 cap bounds and 1,391 angular intervals, seed 12072026. Maximum gap 9.942 × 10⁻⁶ mm rounded upwards. Maximum replay discrepancy below 2 × 10⁻¹³ mm. 26 mutations rejected. |
| [SciPy](evidence/reference.json) | 12 analytical and 48 seeded cases, seed 291173. SLSQP converged on 393 starts. Largest absolute difference from attained margin 6.11 × 10⁻⁶ mm. Three corruptions rejected. |
| [Area](evidence/area.json) | Independent vertical-slice integration over 96 cases, 39 zero areas, seed 44716. Maximum absolute discrepancy below 2 × 10⁻¹⁵ mm². |
| [Stress](evidence/stress.json) | Six 24-pair cases. Worst study and serialisation time 40.11 ms, process peak RSS 42,072 KiB on one Linux CPU, Node 24.22.3. The 5 s and 320 MiB limits are enforced for each run. |
| CLI and browser | Seven example exports, 42 rejected same-size corruptions, four Chromium viewports from 320 to 1366 px. Both languages, keyboard probe, accessible names, reload, offline imports, large and near-contact examples, all six downloads, console, network scope and served file hashes. |

The SciPy comparison uses a smooth epigraph and multiple starts. Variable rotation can have local optima. Tighter SLSQP stopping tolerances of 10⁻¹⁰ and 10⁻⁹ produced line-search failures during development. At 10⁻⁸ the same maximum observed difference remained and all starts completed. An independent review caught double counting of nearly coincident disks at 90° and a rounded pose whose apparent clearance changed sign. [Regression tests](verify.mjs) retain both counterexamples. Browser widths emulate devices. Hardware trials, physical phone tests, screen reader evaluation and calibrated measurement validation remain outside the evidence.

### Comparison and negative results

[All inputs and results](evidence/comparison.json) include seven examples and 120 constructed jobs with seed 17073. Nominal uses zero translation and the nearest permitted angle to zero. The analytic least-squares baseline centres both patterns and maximises their cross-correlation on the arc. The grid methods share this incumbent and the same fixed-angle solver. Each has a ceiling of 6,000 power solves. Uniform uses 150 angles. Refinement uses five passes of 29 angles plus the incumbent, searching within one previous step of the best angle after each pass. A fixed angle needs only one angle trial. Both grids allow up to 40 margin steps per angle. Call counts omit certificate work, so they do not measure wall-clock speedup.

| Comparator | Mean attained margin advantage of PinNest | Ties within 0.01 µm | Negative baseline with positive PinNest fit |
|---|---:|---:|---:|
| Nominal | 590.120 µm | 1 | 49 |
| Least squares | 24.003 µm | 3 | 39 |
| Uniform grid | 3.353 µm | 48 | 8 |
| Refined grid | −0.000305 µm | 121 | 0 |

The refined grid was slightly better on average within the numerical tolerance. Its best advantage was 0.00652 µm (zero-based record 53). Its largest shortfall was 0.03149 µm (record 27). Mean power solves were 139.3 for PinNest, 2,723.8 for uniform and 2,664.5 for refinement. The reason to retain the interval method is the checkable global bound. These synthetic counts cannot predict a factory's rejection rate. The quarter-turn example strongly affects the nominal mean.

## Reproduction

Use the versions in runtime.lock. For full verification on Linux, install Chromium on PATH and the locked optional verification packages in a new virtual environment. Substitute a permitted CPU number for 0 where necessary.

```sh
set -eu
tmp=$(mktemp -d)
python3 -m venv "$tmp/venv"
py="$tmp/venv/bin/python"
"$py" -m pip install --only-binary=:all: -r requirements.txt
"$py" -m pip check
node --test verify.mjs
node cli.mjs demo > "$tmp/demo.json"
cmp "$tmp/demo.json" evidence/demo.json
node cli.mjs export examples/plate.json "$tmp/sample"
node cli.mjs check examples/plate.json "$tmp/sample"
"$py" -I -B proofcheck.py "$tmp/sample/job.json" "$tmp/sample/solution.json"
"$py" -I -B check-cli.py
for name in reference proofcheck area
do
  "$py" -I -B "$name.py" > "$tmp/$name.json"
  cmp "$tmp/$name.json" "evidence/$name.json"
done
taskset -c 0 node --max-old-space-size=192 benchmark.mjs > "$tmp/comparison.json"
cmp "$tmp/comparison.json" evidence/comparison.json
taskset -c 0 node --max-old-space-size=192 benchmark.mjs --stress > "$tmp/stress.json"
"$py" -B browser.py "$tmp/screens"
"$py" -I -B release.py "$tmp/PinNest.zip"
```

The browser test stages the site on loopback under /pinnest/. Append `--live` with a fresh output directory for the hosted check. The independent verifier accepts a job up to 16 KiB and a solution up to 8 MiB. For an extracted recovery archive, run `sha256sum -c MANIFEST.sha256` inside PinNest. Rebuilds use fixed archive ordering and timestamps. Library and runtime versions can affect final digits, compression bytes and timings.

## Rights and sources

Original code, interface and simulated scenarios. All rights reserved. No separate open-source licence is granted. The [official Raspberry Pi 4 mechanical drawing](https://datasheets.raspberrypi.com/rpi4/raspberry-pi-4-mechanical-drawing.pdf) supplies just the 58 × 49 mm nominal pitch and four 2.75 mm mounting hole diameters for [board.json](examples/board.json). Gauge pins, errors, angle limits and allowances are invented for this demonstration. No external drawings, data files, fonts, binaries or third-party code are distributed. Optional checks use NumPy and SciPy (BSD-3-Clause with separate component notices), mpmath (BSD), Playwright (Apache-2.0), greenlet (MIT and PSF-2.0), pyee (MIT), typing_extensions (PSF-2.0) and Chromium under its own terms.
