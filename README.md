# 个人求职作品集（lin060924.github.io）

一个零前端构建依赖的个人求职作品集静态网站，专为「产品思考 × 动手落地」复合定位设计，支持本地直接双击预览与 GitHub Pages 免费上线。

## 目录结构

```text
.
├── index.html                  # 页面骨架、案例弹窗与图片灯箱
├── styles.css                  # 响应式样式与浅/深色主题
├── app.js                      # 通用内容块渲染引擎与交互控制
├── data/
│   └── portfolio.js            # 核心内容配置（个人信息、项目案例、隐私开关）
├── widgets/
│   └── cli-ledger-sim.js       # 命令行记账本状态机交互仿真器
├── bill-checkup/               # 纯本地零上传·账单体检与可视化对账台（Web v1.0）
│   ├── index.html              # 对账台单页结构（拖放导入/体检卡/裁决台/桑基图/洞察/导出）
│   ├── styles.css              # 复用主站温暖手账变量的对账台样式
│   ├── xlsx-reader.js          # 纯原生 ZIP + DecompressionStream XLSX 解析器
│   ├── parser.js               # UTF-8/GBK 编码探测、三端账单解析与窄边界中性过滤
│   ├── reconciler.js           # 14 天退款冲销、跨平台重复裁决、恒等式汇总与安全 CSV 导出
│   ├── insights.js             # 拿铁因子、深夜消费、Top 5 商户、恩格尔系数与结余率
│   ├── sankey.js               # 纯原生 SVG 资金流向桑基图
│   ├── sample-data.js          # 三渠道脱敏示例账单包
│   └── app.js                  # 对账台交互与会话级分类规则微调
├── assets/                     # 原型图、流程图等本地图片资源
├── profile-readme/
│   └── README.md               # 配套的 GitHub 个人主页介绍模板
├── tests/                      # 自动化测试与隐私防泄露扫描
└── privacy.local.example.json  # 本地隐私关键词检查示例配置
```

## 本地预览

无需安装 Node.js 或启动任何服务端，直接在文件管理器中 **双击 `index.html`** 即可用默认浏览器完整打开、切换主题并体验命令行仿真器。

## 如何新增项目或纯产品拆解

所有展示内容均集中在 `data/portfolio.js` 的 `PORTFOLIO_DATA` 对象中：

1. **新增软件项目或纯产品拆解（竞品分析 / PRD）**：
   复制 `data/portfolio.js` 末尾注释中的示例模板到 `projects` 数组，`category` 设为 `"产品落地"` 或 `"产品拆解"`。
2. **自由组合内容块（`blocks`）**：
   每个标签页支持组合 `paragraph`、`bullets`、`table`（决策/竞品对比表）、`image`（放入 `assets/` 目录）、`timeline`、`terminal`、`links` 与 `widget`。
3. **放置原型图 / 流程图**：
   参考 `assets/README.md`，将 `.svg` / `.png` 放入 `assets/` 并在 `image` 块引用即可，页面支持点击灯箱放大。
4. **开启求职联系方式与经历时间线**：
   正式投递简历时，将 `data/portfolio.js` 中 `contact.openToWork` 改为 `true` 并填入用于求职的联系邮箱/微信（`timeline.enabled` 同理）。

## 自动化测试与隐私检查

如果本机装有 Node.js，可运行全部单元测试及隐私词扫描：

```bash
node --test tests/*.test.mjs
```

如需防止真实姓名或私人邮箱前缀在后续改稿时误写入，可复制 `privacy.local.example.json` 为 `privacy.local.json` 并填入需要拦截的关键词（`*.local.json` 已被 `.gitignore` 忽略，不会上传）。

## 发布到 GitHub Pages（准备上线时）

1. **先设置隐私提交邮箱**（避免把个人邮箱写入 Git 提交历史）：

```bash
git init
git config user.name "lin060924"
git config user.email "234143381+lin060924@users.noreply.github.com"
```

2. 运行一次 `node --test tests/*.test.mjs` 确认隐私检查与全部测试通过后提交并推送到 GitHub 同名仓库 `lin060924/lin060924.github.io`：

```bash
git add .
git commit -m "feat: 初始化个人求职作品集网站"
git remote add origin https://github.com/lin060924/lin060924.github.io.git
git push -u origin main
```

3. 在 GitHub 仓库的 **Settings → Pages** 中将 Source 设为 `Deploy from a branch`（`main` / `/ (root)`），保存后稍等即可通过 `https://lin060924.github.io` 访问。
4. 可选：在 GitHub 新建一个同名个人主页仓库 `lin060924/lin060924`，将 `profile-readme/README.md` 的内容放进去作为主页名片。
