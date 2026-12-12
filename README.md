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

<p align="center">一个基于 React Native 开发的音乐软件</p>

---

## 说明

所用技术栈：

- React Native
- Redux

已支持的平台：

- Android 5 及以上

本仓库是 LX Music 移动版的第三方维护分支，重点面向**读屏 / TalkBack 用户**的使用体验，同时保持与上游一致的功能范围。

## 功能

- 支持多平台音乐搜索、歌单、排行榜、专辑与歌手浏览
- 支持在线播放、歌词显示、播放列表与播放模式
- 支持自定义音源导入，音质档位按音源声明显示
- 支持歌曲下载与本地歌曲管理
- 针对读屏软件优化了页面焦点顺序与操作提示

## 安装

从 [Releases](https://github.com/vivo1928/001/releases) 下载最新 `arm64-v8a` APK 安装。

> 构建号格式为 `v1.9.4-<构建号>`，数字越大越新。版本号跟随上游发布，分支内修复只递增构建号（内部 versionCode 递增）。

## 从源码构建

```bash
pnpm install
pnpm run build:android
```

也可以使用仓库内的 GitHub Actions 工作流自动构建。

## 音源说明

- 本仓库不内置、不提供任何音乐音源脚本
- 自定义音源属于第三方内容，请自行判断来源与合法性
- 本项目仅提供播放器本体，不托管任何音频内容

## 关于本分支

- 代码基于上游 `lyswhut/lx-music-mobile`，保留原始 `LICENSE` 与版权声明
- 本分支与原作者无隶属关系，不代表原作者立场
- 上游更新可按需合并，但本分支不保证与上游同步节奏

## 反馈

- 提交 Issue 时请说明设备型号、系统版本、复现步骤
- 涉及读屏问题请附 TalkBack 版本
- 日志可在应用内「设置 → 其他 → 日志」中分享

## 许可

本项目沿用上游 [Apache-2.0](LICENSE) 许可。

原始版权归 lyswhut 及 LX Music 贡献者所有。

## 致谢

- [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile)：原项目与全部基础功能
- LX Music 社区与所有反馈问题的用户
