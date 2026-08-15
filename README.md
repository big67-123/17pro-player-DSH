# 17 Pro Player — iPhone 17 Pro 横屏专用视频播放器（PWA）

一个为 iPhone 17 Pro 横屏观看场景打造的**渐进式网页应用（PWA）**：视频来源支持系统相册与文件，可添加到主屏幕、完全离线可用。纯原生 HTML / CSS / JavaScript，**零依赖、零构建**，开箱即部署到 GitHub Pages。

![17 Pro Player](icons/icon-512.png)

## 功能对照（验收清单）

| # | 需求 | 实现方式 |
|---|------|----------|
| 1 | 横屏专用播放器 | 竖屏时显示旋转引导页；点「网页内横屏」整幅画面 CSS 旋转 90° 铺满屏幕，左上角 ↻ 一键退出；从主屏幕图标启动时由 manifest 声明系统横屏 |
| 2 | 来源：相册与文件 | 隐藏 `<input accept="video/*">` 弹 iOS 系统选择器（可切照片图库 / 选取文件）；桌面支持拖拽与 Ctrl/⌘+V 粘贴；播放中可随时换源 |
| 3 | PWA | `manifest.webmanifest` + Service Worker 预缓存全部资源 + 192/512/1024/maskable/apple-touch/favicon 全套图标；添加到主屏幕、断网可用 |
| 4 | 暂停 / 继续 | 中央播放键切换；点画面显示 / 隐藏控制栏；播放中 3.2 秒自动隐藏 |
| 5 | 前进 / 后退 10 秒 | 每按一次精确 ±10s（直接赋值，误差 <0.6s）；按住 450ms 后每 150ms 连续快进快退；边界自动钳制到 0 与片尾 |
| 6 | 锁屏防误触 | 左上角锁键锁定后控制栏全部隐藏；仅剩左上角 46px 半透明小锁圆点提示 2 秒后淡出；点画面唤出；长按 0.65s 解锁；锁定期间画面点击无效 |
| 7 | 长按倍数（默认 1.5×） | 按住画面 0.48s 临时加速、松手恢复；长按倍率可在设置中选 1.25 / 1.5 / 2 / 2.5×，持久化保存 |
| 8 | 长按拖动进度条标注时间 | 拖动时实时预览画面并浮动显示「→ 分:秒」（超 1 小时自动显示 时:分:秒）；松手按最终位置精确跳转 |
| 9 | 倍速设置 | 控制栏倍速键 0.75 / 1 / 1.25 / 1.5× 循环，或设置面板直选；localStorage 持久化 |
| 10 | 全屏播放 | 桌面 / Android 标准 Fullscreen API；iPhone 调 `webkitEnterFullscreen` 系统原生全屏；不支持时优雅降级为容器满屏 |
| 锁屏优化 | 左上角小锁 | 已按最终版实现：46px 圆点、2 秒提示后淡出成半透明、点画面唤出、长按解锁 |

## 文件结构

```
iphone17-pro-player/
├── index.html              # 播放器页面（语义化结构 + 内联 SVG 图标）
├── css/
│   └── style.css           # iOS 系统风样式（玻璃、细边框、安全区、强制横屏）
├── js/
│   └── app.js              # 全部交互逻辑（无依赖、非模块，双击本地可直接运行）
├── manifest.webmanifest    # PWA 清单（standalone + orientation: landscape）
├── sw.js                   # Service Worker（预缓存 + 离线回退）
├── icons/                  # 192/512/1024/maskable/apple-touch/favicon 全套图标
├── tools/
│   └── make-icons.js       # 图标生成脚本：node tools/make-icons.js
└── README.md
```

## 快速开始

### 方式一：直接双击（只测播放）

双击 `index.html` 即可在桌面浏览器打开。此方式下**除 Service Worker 外全部功能可用**（浏览器安全策略要求 PWA 必须走 HTTP(S)）。

### 方式二：本地 HTTP 预览（推荐，完整功能）

```bash
# 任选其一，在项目根目录运行
python -m http.server 8080
npx serve .
```

然后访问 `http://localhost:8080`。

## 上传 GitHub 并部署 GitHub Pages

### 1. 创建仓库

在 GitHub 新建空仓库（例如 `iphone17-pro-player`，**不要**勾选自动生成 README）。

### 2. 推送代码

```bash
cd iphone17-pro-player
git init -b main
git add .
git commit -m "17 Pro Player: iPhone 横屏 PWA 播放器"
git remote add origin https://github.com/<你的用户名>/iphone17-pro-player.git
git push -u origin main
```

### 3. 开启 Pages

1. 仓库页 → **Settings** → 左侧 **Pages**；
2. **Source** 选 **Deploy from a branch**；
3. **Branch** 选 `main`，目录选 `/ (root)` → **Save**；
4. 等待 1–2 分钟，访问：

```
https://<你的用户名>.github.io/iphone17-pro-player/
```

> Pages 自带 HTTPS，PWA 的 Service Worker 可以直接注册，无需任何额外配置。

## iPhone 真机使用

### 安装到主屏幕

1. 用 **Safari** 打开上面的 GitHub Pages 地址；
2. 点底部**分享**按钮 → **添加到主屏幕** → **添加**；
3. 桌面上出现「17 Pro 播放器」图标，样式即 `icons/` 里的 App 图标。

### 横屏说明（iPhone 限制，必读）

iOS Safari **不允许网页锁定系统屏幕方向**，因此项目采用双保险：

- **从主屏幕图标启动**：manifest 声明 `orientation: landscape`，系统会以横屏进入 App（体验最接近原生）；
- **从 Safari 直接打开或竖屏状态**：显示旋转引导页，点「网页内横屏」即可让画面旋转 90° 铺满整屏，左上角 ↻ 随时退出。

### 打开相册 / 文件

点「从相册选择」或「从文件选择」，iOS 会弹出系统选择器，底部可切换：

- **照片图库**：直接选相册里的视频；
- **选取文件**：iCloud Drive / 本机 / 第三方文件 App；
- 也可当场**拍摄**视频。

### 操作手册

| 操作 | 效果 |
|------|------|
| 点画面 | 显示 / 隐藏控制栏 |
| −10 / +10 | 后退 / 前进 10 秒；**按住**连续快进快退 |
| 按住画面 0.5 秒 | 临时快放（默认 1.5×），松手恢复 |
| 按住进度条拖动 | 实时预览画面，浮动显示目标时间，松手精确跳转 |
| 左上角锁键 | 锁定防误触；锁定后点画面唤出小锁，**长按小锁 0.65 秒**解锁 |
| 倍速键 | 0.75× → 1× → 1.25× → 1.5× 循环 |
| 全屏键 | iPhone 系统原生全屏 / 桌面与 Android 标准全屏 |
| 设置 | 播放倍速、长按快放倍率、恢复默认 |

## 技术说明

- **零依赖**：不引入任何框架与库；`js/app.js` 是普通脚本（非 ES Module），因此 `file://` 双击也能运行核心功能。
- **持久化**：倍速与长按倍率保存在 `localStorage`（键 `ipp.settings.v1`）。
- **离线**：Service Worker 预缓存全部应用资源；用户视频通过 `URL.createObjectURL` 播放，不写入缓存，保护隐私与存储空间。
- **数据不出设备**：视频完全在本地解码播放，不上传任何内容。
- **重新生成图标**：`node tools/make-icons.js`（纯 Node 手写 PNG，无需任何依赖）。

## 已知边界

- iPhone Safari 内网页无法锁定系统方向，故提供「网页内横屏」作为兜底（见上）。
- iPhone 系统原生全屏期间由系统接管控制条，退出后自动恢复应用控制栏。
- 双击 `index.html` 打开的 `file://` 页面无法注册 Service Worker，离线能力请走 HTTP(S)。
- 真机横屏体验建议在 iOS 17+ 上验证（灵动岛安全区已按 `safe-area-inset` 适配）。

## 许可证

MIT — 可自由修改与再分发。
