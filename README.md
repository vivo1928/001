<p align="center">
  <a href="https://github.com/vivo1928/001">
    <img width="200" src="https://raw.githubusercontent.com/vivo1928/001/main/doc/images/icon.png" alt="LX Music logo">
  </a>
</p>

<h1 align="center">LX Music 移动版</h1>

<p align="center">
  <b>第三方无障碍维护版</b><br>
  基于 <a href="https://github.com/lyswhut/lx-music-mobile">lyswhut/lx-music-mobile</a> 的非官方分支
</p>

<p align="center">
  <a href="https://github.com/vivo1928/001/releases"><img src="https://img.shields.io/github/v/release/vivo1928/001?label=release" alt="Release"></a>
  <a href="https://github.com/vivo1928/001/actions/workflows/build-release.yml"><img src="https://github.com/vivo1928/001/actions/workflows/build-release.yml/badge.svg" alt="Build"></a>
  <img src="https://img.shields.io/badge/platform-Android-green" alt="Android">
  <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License">
</p>

<p align="center">一个基于 React Native 开发的音乐软件 · 重点做好读屏与播放稳定性</p>

---

## 项目定位

这是一个以**无障碍（TalkBack / 读屏）适配**和**播放稳定性**为重点的维护分支，功能范围与上游保持一致，不新增商业功能、不内置任何音乐音源。

适合以下用户：

- 使用 TalkBack 等读屏软件操作手机的音乐用户
- 遇到「播放详情页按钮消失、焦点乱跳、切换音质不生效」等问题的用户
- 需要在本机使用自定义音源、并希望音质档位（母带 / 全景声 / Hi-Res）正确显示与切换的用户

## 本分支修复与增强

### 无障碍

- 修复播放详情页头部（返回 / 标题 / 定时退出 / 播放设置）在反复进出后从无障碍树消失的问题
- 修复关闭播放设置弹窗后焦点漂移、焦点落到进度条再跳到页面后方的问题
- 音质切换过程提供读屏播报，失败时给出明确提示，不静默失败
- 列表封面图不进入无障碍焦点，保持原有读屏顺序

### 播放与音质

- 修复「切换音质后暂停、界面仍显示旧音质」的问题：切换时显示「正在切换音质，请稍候…」，成功后继续播放并更新音质标签，失败则保留原音质并提示
- 支持自定义源声明的母带、杜比全景声、全景声、Hi-Res、24bit 等档位
- 下载弹窗显示各音质档位的实际文件大小
- 修复播放器拿到失效链接后反复重试同一条坏链接的问题

### 本地歌曲

- 修复通过系统文件选择器添加的本地歌曲保存标签 / 封面 / 歌词时的权限失败（FileProvider 拒绝写入）
- 保存后元数据在列表与播放页正确刷新

### 其它

- 列表封面显示（可在设置中关闭），不影响列表加载性能
- 音源后端并发请求、失败自动降级，减少「缓冲中→播放失败」

## 安装

1. 前往本仓库 [Releases](https://github.com/vivo1928/001/releases)
2. 下载最新的 `arm64-v8a` APK
3. 安装并授予必要的存储权限

> 构建号格式为 `v1.9.2-<构建号>`，数字越大越新。例如 `v1.9.2-661` 表示基于上游 1.9.2 的第 661 次构建。

## 从源码构建

构建方式与上游一致：

```bash
pnpm install
pnpm run build:android
```

或使用仓库内的 GitHub Actions 工作流（`.github/workflows/build-release.yml`）自动构建。

## 关于音乐音源

- 本仓库**不内置、不提供、不附带任何音乐音源脚本**
- 自定义音源属于第三方内容，请自行判断来源与合法性
- 本项目仅提供播放器本体，不托管任何音频内容

## 与上游的关系

- 代码基于上游 `lyswhut/lx-music-mobile`，保留原始 `LICENSE` 与版权声明
- 本分支修改集中在无障碍、播放稳定性与本地文件处理，不改变上游的功能边界
- 上游更新可按需合并，但本分支不保证与上游同步节奏

## 无障碍说明

本分支以 TalkBack 实测为准进行修复，但仍可能存在未覆盖的场景。如果你在使用读屏时遇到以下情况，欢迎反馈：

- 某个按钮/入口读不到或无法聚焦
- 焦点顺序异常、跳转后落点不对
- 状态变化（切换音质、缓冲、失败）没有播报
- 弹窗打开/关闭后焦点丢失

反馈时请附：设备型号、系统版本、TalkBack 版本、复现步骤。

## 反馈与贡献

- 优先处理无障碍与播放稳定性问题
- 提交 Issue 时请尽量提供日志：设置 → 其他 → 日志 → 分享日志
- 欢迎提交 Pull Request，但请保持改动聚焦、附带复现说明

## 许可

本项目沿用上游 [Apache-2.0](LICENSE) 许可。

原始版权归 lyswhut 及 LX Music 贡献者所有；本分支的修改部分由本仓库维护者负责。

## 致谢

- [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile)：原项目与全部基础功能
- LX Music 社区与所有提交 Issue、反馈无障碍问题的用户
