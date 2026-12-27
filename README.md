# PinNest

[Open the explorer](https://loaff123.github.io/pinnest/) · [简体中文](#简体中文)

A least-squares alignment leaves **18.64 µm of interference** in the six-pin example. Move the same plate by about 0.137 mm in X and −0.034 mm in Y, with a 0.07023° turn, and the tightest pair has **32.68 µm to spare**.

PinNest checks whether a single rigid motion can accommodate all matched pins and holes. Enter centre coordinates, diameters and radial allowances. Inspect the shared translation window, try a small shift and see which pair limits rotation. A separate verifier can check both the reported pose and a bound on the best possible margin over the entire rotation window.

## Run a case

Node 24 uses only built-in modules. The examples run offline.

```sh
node cli.mjs demo
```

| Six-pin fixture | Minimum radial margin |
|---|---:|
| Least squares, rotation allowed | −18.643 µm |
| Best translation with rotation locked at zero | −10.104 µm |
| Best pose found within ±0.3° | +32.683 µm |
| Upper bound anywhere within ±0.3° | +32.688 µm |

Use the [input](examples/plate.json) and [full-precision result](evidence/demo.json) for replay. Rounded values on screen can change the sign of a very small clearance.

1. Choose **Least squares**. The probe shows the minimum clearance at this pose. Select a row to highlight its disk.
2. Choose **Best pose**. Click the map, or focus it and use the arrow keys to move by 1 µm. Hold Shift for 10 µm. The horizontal and vertical limits describe separate projections. The corners of their bounding box need not fit.
3. Choose **Best pose** again. Enter **20** in the extra translation radius field. The available symmetric turn drops from ±0.023589° to ±0.009226°. The low-angle limiting pair changes from C to D.
4. Try **Three-way conflict**. Every pair of disks overlaps, yet all three have no common point. **Board fixture** uses the nominal mounting pattern of a Raspberry Pi 4 and simulated gauge pins.

To serve the browser lab locally, run these commands and open [the local page](http://127.0.0.1:8000/pinnest/). Keep the server running for reloads. File handling and computation stay in the browser.

```sh
dest=$(mktemp -d)
python3 -B release.py --site "$dest/pinnest"
python3 -m http.server 8000 --bind 127.0.0.1 --directory "$dest"
```

## Check your own measurements

Use **Edit / import** or save the following as a UTF-8 CSV file. Each row is a known match. Use a single coordinate system, millimetres and decimal points with at most four decimal places.

```csv
id,pin_x,pin_y,hole_x,hole_y,pin_d,hole_d,allowance
A,0,0,0.12,-0.032,6,6.12,0.01
B,80,0,80.14,0.047,6,6.12,0.01
C,80,50,80.103,50.061,6,6.14,0.01
D,0,50,0.069,49.95,6,6.12,0.01
E,40,0,40.28,0.12,6,6.44,0.01
F,40,50,40.19,50.11,6,6.44,0.01
```

CSV keeps the angle limits in the editor. JSON includes them. A positive angle turns the pin plate counterclockwise around its input origin, then adds the translation. Equal angle limits lock the rotation. Allowance is a **radial** deduction from half the diameter difference. For example, use 0.01 for a 10 µm deduction.

```sh
node cli.mjs convert pairs.csv -0.3 0.3 > job.json
node cli.mjs solve job.json
node cli.mjs play job.json 20
node cli.mjs export job.json new-study
node cli.mjs check job.json new-study
node --test verify.mjs
```

The play argument is in µm. The JSON output uses mm and degrees. Export requires a new directory. Check regenerates all six files on the same runtime. For an independent numerical check, install mpmath 1.3.0 in a virtual environment and run `python proofcheck.py new-study/job.json new-study/solution.json`. See [the report](REPORT.md) for the schema, evidence, assumptions, dependencies and verification commands.

## Interpreting the result

- **Fits** means this pose has positive margin for every row in the model.
- **Interference** means even the upper bound is negative after allowances.
- **Near contact** means the sign is undecided at the numerical guard or bound gap.
- **Unresolved** means the search did not close the gap within the budget.

The examples use simulated inputs. A refined angle grid tied the result within 0.01 µm in 121 of 127 comparisons. The bound is useful when a grid search fails to find a fit. Solver precision says nothing about instrument accuracy. The model assumes rigid planar motion, parallel axes and isolated circular features. It omits other collisions, tilt, insertion paths, form error, deformation, datum rules and standards compliance. Do not use this alone to release parts.

Original work, all rights reserved. See [rights and sources](REPORT.md#rights-and-sources).

## 简体中文

六销夹具示例中，最小二乘对齐后最紧的一对仍干涉 **18.64 微米**。允许整块销板旋转约 0.07023°，再沿 X、Y 方向平移约 0.137 和 −0.034 毫米，最小径向余量可达 **32.68 微米**。如果不允许旋转，即使优化平移，仍差 10.10 微米。

PinNest 检查一组已配对的圆销和圆孔能否在同一刚性位姿下配合。绿色区域是当前角度下所有配合同时允许的平移范围。点击编号可高亮对应圆盘。点击图面或用方向键每次移动 1 微米，按住 Shift 移动 10 微米。改变探针不会改写导出结果。

- 安装 Node 24 后，在源码目录执行 `node cli.mjs demo`，无需联网或安装运行时依赖。网页可用上方 Python 命令启动。
- 选择“最优位置”，将额外平移误差半径设为 20 微米。此时双向可转动范围缩小至约 ±0.009226°。旋转中心是输入坐标原点，平移量保持不变。
- 选择“三对冲突”，可以看到各圆盘两两相交，但三者没有共同区域。板件示例采用树莓派 4 的标称安装孔尺寸，销位和误差为模拟输入。
- 通过“编辑与导入”粘贴上方 CSV，或读入带角度范围的 JSON。依次填写编号、销心 X/Y、孔心 X/Y、销径、孔径和径向预留量。长度用毫米，最多四位小数。CSV 沿用编辑器里的角度，正角度表示逆时针，先旋转再平移。
- 用 `node cli.mjs play examples/plate.json 20` 检查额外 20 微米平移误差的影响。其他导出、复算和测试命令见上文。临界案例请使用 solution.json 的完整数值。

“可装入”表示找到每对余量都为正的位姿。“存在干涉”表示最优上界仍为负。“临界待定”和“尚未求定”均不能据此判断通过。独立验算器可复核位姿、逐对余量、最小二乘对照及整个角度范围的上界。

本工具假定刚性平面运动、平行轴和相互独立的圆形特征。未检查其他碰撞、倾斜、形状误差、装入路径、变形、基准约束或公差标准。示例含模拟数据，计算精度不代表测量精度。不能仅凭本工具放行零件。详见[技术报告](REPORT.md)。保留所有权利。
