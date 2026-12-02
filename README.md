# Contact Atlas · JLU-CP 2027 Dry Lab Task 2

用三套晶体结构探索蛋白质的色团环境、配体口袋和蛋白质界面。双击 [index.html](index.html) 即可打开。页面内嵌 3Dmol.js 2.5.5、样式、程序和三份结构数据。运行时只需要支持 WebGL 的浏览器。

![GFP 的共价色团与邻近残基](screenshots/01-gfp-chromophore.jpg)

## Windows 快速验收

1. 把 `index.html` 单独复制到一个空文件夹。在 Windows 任务栏临时关闭 Wi-Fi 或拔掉网线，然后双击文件。打开后应直接看到 1EMA，标题下显示 `Chain A`。也可在 Edge 或 Chrome 按 **Ctrl+O** 打开文件。
2. 拖拽视区旋转，滚轮缩放。点击 **Site view** 放大接触区，**Reset** 回到该结构的初始角度和比例，**Spin** 可开关慢速旋转。
3. **1EMA** 应显示 26 个接触残基。点列表中 `PHE 64`，浮窗显示 `1.332 Å` 和 `C ↔ A:CRO 66 N1`。`VAL 68` 的最短距离也显示为 `1.332 Å`，其原子对是 `N ↔ A:CRO 66 C3`。列表中没有 `CRO 66` 本体。
4. 切到 **1M17**，确认 20 个接触残基。先打开蛋白的 **Surface** 再关闭 **Cartoon**，配体保留 **Ball & stick**。点 **Site view**，选择 `MET 769`，应看到半透明表面、橙色配体和 `2.699 Å` 浮窗。另一种验收组合是蛋白 **Cartoon + Wireframe**、配体 **Sphere**。
5. 切到 **1BRS**。**Both** 共 41 个接触，**A** 为 22、**D** 为 19。列表与场景标签随筛选切换。选择 `A:ARG 83` 或 `D:ASP 39` 时，应看到同一对原子从两个方向报告 `2.497 Å`。
6. 清除选中残基后关闭 **Labels**，视区中的普通接触标签应消失，列表仍可使用。打开 **Sphere** 方便点选画布中的原子，点选会按所属残基报告最短距离。非接触残基也可检查，浮窗会加注 `Outside 5 Å`。按 **Esc** 或浮窗的 × 清除选择。

如果要避开系统联网设置，可以用 Edge 开发者工具的 **Network → Offline** 保持开发者工具打开，再刷新 `file://` 页面并重复以上步骤。Network 面板中应没有网页发出的 HTTP(S) 请求。

## 验收记录

| 输入 | 保留坐标原子 | 接触结果 | 最近的重原子对 |
| --- | ---: | --- | --- |
| 1EMA | 1,771 | A 链 26 | PHE A:64 C ↔ CRO A:66 N1，1.331868 Å |
| 1M17 | 2,526 | A 链 20 | MET A:769 N ↔ AQ4 A:999 N2，2.699140 Å |
| 1BRS | 1,557 | A 链 22，D 链 19 | ARG A:83 NH2 ↔ ASP D:39 OD1，2.497251 Å |

- **数值**：对交付 HTML 的内嵌数据用 Python 独立穷举，再和 3Dmol.js PDB 解析器及页面 JavaScript 的结果核对。87 个接触残基的标识和显示精度下的距离全部一致。另用合成坐标验证 5.000 Å 纳入、5.001 Å 排除、仅氢原子靠近时排除，以及 CRO 自身排除。
- **浏览器**：在 Windows Edge 158.0.4370.45 直接打开过本地 `file://` 构建。最终构建在 Windows 的 Codex 内置浏览器中逐项运行，确认了三结构切换、六种表示开关、跨组件图层组合、表面透明度、旋转、A/D 筛选、标签开关和点击读数，也从画布点到了 D 链的非接触残基。三张截图来自最终构建的真实浏览器会话。完整的 Windows Edge 断网刷新流程待按上面的步骤复核。
- **单文件检查**：HTML 没有外部资源标签或超链接，运行时无应用层请求，`connect-src 'none'` 限制网络连接。表面几何在浏览器内由 3Dmol.js 的 Blob Worker 计算。数值工作流也在禁用 `fetch` 和 `XMLHttpRequest` 的 Node.js 检查中通过。
- **重建**：用重新下载的四份输入生成字节一致的 HTML。交付文件 SHA-256 为 `0dd0ddb0b35d9cd297302eca0023bfc8fdf57f6aab5349f64c81a8ecd8c24db4`。

## 从原始 PDB 重建

在本目录打开 PowerShell。Python 3.10+ 即可，脚本只用标准库。首次重建联网获取 RCSB PDB 坐标与固定版本库，再次构建可以直接复用缓存。

```powershell
$atlasCache = Join-Path $env:TEMP 'contact-atlas-inputs'
python .\prep\build.py --cache "$atlasCache" --download
python .\prep\check_contacts.py
```

预处理规则由 [build.py](prep/build.py) 实现。

| PDB | 保留的链（PDB 作者编号） | 去水后用于比较的两个组件 |
| --- | --- | --- |
| 1EMA | A | A 链蛋白 ↔ 共价嵌入的 CRO A:66 |
| 1M17 | A | A 链蛋白 ↔ AQ4 A:999 |
| 1BRS | A、D | barnase A ↔ barstar D |

坐标按 PDB 固定列读出，保留目标链的 `ATOM` 和非水 `HETATM`，保留相关的二级结构、链终止与连接记录。1EMA 的四个 `MSE` 保留为蛋白中的硒代甲硫氨酸，CRO 的两条 `LINK` 与对应 `CONECT` 保留。对三份原始输入里的等占位率 A/B 交替构象，保留公共原子和 A 构象，清空保留原子的 altLoc 列。将 B 也纳入独立计算，三套结构的接触集合和已入选残基的最短距离都保持一致。

## 考核问答

**1．高亮残基有什么生物学意义？**  
它们勾勒出 GFP 色团周围的局部环境、EGFR 中容纳 erlotinib 的口袋，以及 barnase–barstar 两条链彼此接触的界面。5 Å 是晶体坐标中的几何筛选，进一步判定氢键、盐桥或功能贡献还需要原子化学与实验信息。

**2．视觉设计做了哪些取舍？**  
深色视区用于突出几何形状，浅色侧栏用于扫描文字和数值。青绿与暖橙区分两组件，浅金标示接触几何，标签和列表同时写出链字母。每套结构单独设置初始旋转与缩放，优先让 GFP 的桶状骨架、EGFR 的配体区域及 1BRS 的两侧界面容易辨认。默认 Cartoon 交代整体折叠，小目标用 Ball & stick，接触用细棒。密集残基的标签随视角投影并避让，侧栏始终保留当前筛选下的完整清单。

**3．哪一步最费时，怎么解决？**  
最费时的是浏览器里的三维可读性。半透明表面的几何已经产生，但透明 WebGL 背景下看不到表面，于是先确认网格和材质已就绪，再改用不透明视区底色并保留表面自身的透明度。之后逐结构检查缩放、标签引线和侧栏层级，并重新截图。

## 面试时的代码讲解

- [build.py](prep/build.py) 在构建时筛选、校验并内嵌 PDB。成品将坐标文本放在 JSON 脚本块，运行时交给 3Dmol.js 的 PDB 解析器。
- [app.js](prep/app.js) 的 `analyze()` 将原子按比较组件和残基分组。用毫埃整数计算两侧重原子对的平方距离，每个残基只保留最小值与对应的一对原子。1BRS 在同一轮循环同时更新 A 与 D。判断接触时比较 `d² ≤ 25,000,000`，显示时才开方和格式化。
- `draw()` 将两组件的图层状态翻译成 3Dmol 样式。旋转和缩放只移动相机，`placeLabels()` 在动画帧里重新投影并避开碰撞。浮窗、标签和列表共用计算结果，点击后用白色标出所选残基和最近原子对。
- [check_contacts.py](prep/check_contacts.py) 直接读取成品的内嵌 PDB，用 Python 按残基独立穷举。可用它解释为什么跨链计数不对称，以及为什么 CRO 两个共价邻居的距离特别短。

## 另外两张成品截图

- [1M17 · EGFR 表面与 erlotinib 球棒](screenshots/02-egfr-pocket.jpg)
- [1BRS · A/D 双侧界面与 ASP 39 的最短距离](screenshots/03-barnase-barstar.jpg)

## 来源与提交信息

- 结构来源：[1EMA](https://www.rcsb.org/structure/1EMA)、[1M17](https://www.rcsb.org/structure/1M17)、[1BRS](https://www.rcsb.org/structure/1BRS)。
- 渲染库为 [3Dmol.js 2.5.5](https://github.com/3dmol/3Dmol.js/releases/tag/2.5.5)。BSD-3-Clause 许可及第三方声明内嵌于 HTML 源码。Rego & Koes, *Bioinformatics* (2015)，[doi:10.1093/bioinformatics/btu829](https://doi.org/10.1093/bioinformatics/btu829)。
- Task 2 的本地页面将资源全部内嵌。正式赛事 Wiki 的托管规则见 [iGEM Competition Rules and Policies](https://competition.igem.org/about/rules-and-policies) 及 [2026 Judges’ Handbook](https://static.igem.org/websites/competition/2026/judging/2026-judge-handbook-digital-v2.pdf)。
- 按招新考核 PDF，公开仓库应命名为 `igem-drylab-2027-<pinyin-name>-task2`，并核对未登录时也可访问。在电子简历中用**红色高亮**仓库 URL，发送简历到 `JLU-CP_iGEM@outlook.com`。考核提交截止为 **2026 年 12 月 9 日（周三）23:59**，纳新简章上的报名表也在同一时间前提交。
