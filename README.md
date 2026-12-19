# PixelWeir

[下载 v0.1.0](https://github.com/MeguminBurst/pixelweir/releases/tag/v0.1.0)　·　下载单个 HTML 后可在本地浏览器离线打开。源码与预构建版本包含在 ZIP 文件中。

An offline visual regression workbench. Slide between two PNGs, mask moving content and inspect connected changes. Export a JSON policy to run the same pixel comparison in CI. The standalone HTML and Node CLI need no runtime packages.

![PixelWeir 的截图差异工作台](docs/preview.jpg)

## 三十秒体验

用支持 `DecompressionStream` 的现代浏览器双击打开 [dist/PixelWeir.html](dist/PixelWeir.html)。图片和代码都在这个文件里，断网也能使用。

1. 在旅行手记 Stillwater 的插画上左右拖动，观察太阳的位置与颜色。画布获得焦点后也可用左右方向键移动分隔线。
2. 切到「差异图」，点区域列表第二项，查看按钮前后的局部对照。红色表示变化，蓝灰色为忽略范围，灰度背景来自候选截图。
3. 选「框选忽略」，在右上角圈出时钟。按 Esc 可取消框选。通过「比较规则」编辑、下载规则，或粘贴下面的 JSON 复现实验。
4. 使用「导入截图」选择相同尺寸的基线 A 和候选 B。成功导入会重置规则，导入失败保留原对比。按需导出差异 PNG 和报告。关闭页面后不保存会话。

```json
{
  "threshold": 24,
  "ignore": [{ "x": 861, "y": 23, "w": 94, "h": 46 }]
}
```

### 为什么屏蔽时钟后，比例几乎不变？

两张内置图均为 1000 × 620。表中数据可直接用下方命令复现。

| 设置 | 忽略 | 参与比较 | 变化像素 | 变化占比 | 连通块 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 默认 | 0 | 620,000 | 23,149 | 3.73371% | 12 |
| 忽略时钟 | 4,324 | 615,676 | 22,992 | 3.73443% | 10 |

时钟区域移除了 157 个变化像素，同时分母缩小了 4,324。两个百分数在页面上都显示为 3.734%。需要精确判断时，查看报告中的变化像素数，并固定比较规则。

## 命令行

使用 Node.js 24.14+。在解压后的项目目录中运行，无需安装依赖。

```sh
node dist/pixelweir.mjs examples/before.png examples/after.png
node dist/pixelweir.mjs examples/before.png examples/after.png --rules examples/ignore-clock.json --max-changed 23000 --diff review.png
```

第二条命令应通过。去掉 `--rules examples/ignore-clock.json` 后变化量超过 23,000，退出码为 2。再次运行时选择新的输出名或去掉 `--diff review.png`，因为工具拒绝覆盖已有文件。

- 标准输出为 JSON 报告。可用 `> report.json` 保存。`--diff` 可选，指定后即使超预算也会输出差异图。
- 退出码 0 表示完成且未超预算，1 表示输入、参数或读写错误，2 表示 `changed > max-changed`。不指定预算时只报告结果。
- 建议固定浏览器、视口、缩放比例、字体和动效时刻，审查通过后再更新基线。差异 PNG 保留候选界面轮廓，分享前请检查敏感内容。

## 比较口径

- 使用原图像素坐标，左上角为 (0, 0)。`ignore` 最多 64 个正尺寸整数矩形，包含左上边界，排除右下边界。重叠取并集。越界或全图被屏蔽会报错。
- 每个通道先与白底合成，结果为 `255 - round((255 - channel) * alpha / 255)`。计算 RGB 各通道绝对差，最大值严格大于 `threshold` 才记为变化。阈值范围为 0–255，默认 24。
- `examined` 为总面积减去 `ignored`。`percent = changed / examined × 100`。`peak` 是参与比较像素的最大通道差，含低于阈值的差异。
- `components` 统计所有八邻域连通块，斜角相接也算相连。`groups` 按实际变化像素数从大到小保留前 100 项，同数按从上至下、从左至右首次发现的顺序排列。`x,y,w,h` 是外接框，`pixels` 为框内属于该连通块的像素数。
- 界面和 CLI 共享 [比较引擎](src/engine.ts) 和 [PNG 编解码](src/png.ts)。比较基于原始样本值，不应用 ICC、伽马或 EXIF 方向转换，无自动对齐、抗锯齿过滤或感知相似度判断。两端的图像编码字节可能不同。

## 支持范围

只接受等尺寸的 8 位非交错静态 PNG，支持灰度、RGB、灰度加透明度、RGBA 和 8 位索引色。每张最多 40,000,000 字节、840 万像素，单边最多 16,384 像素。仅在内存中处理，接近上限的大图可能需要较多内存，比较期间页面可能短暂停顿。建议仅使用可信截图。

## 开发与验证

```sh
npm ci
npm run verify
npm run format:check
```

- `npm run build` 执行 TypeScript 检查并生成两个独立文件。`npm test` 覆盖阈值、透明度、矩形并集、150 组可重复的随机连通性对照、PNG 往返与 CLI 退出码等。
- `npm run test:browser` 使用本机 Chrome、Edge 或 Chromium，找不到时设置 `CHROME_PATH` 为可执行文件路径。测试在离线浏览器中覆盖七种宽度、拖动、键盘、框选、错误恢复和导出，并刷新预览图。
- [示例生成脚本](scripts/fixtures.mjs) 使用原创 SVG 矢量界面生成示例。日常构建直接使用仓库内的 PNG，确保像素一致。手动重绘示例时系统字体和渲染器可能改变基准计数，需重新核验。

## License

[MIT](LICENSE)
