# 交接说明（给新会话）

> 用途：换会话后让新的 AI 快速接上进度。最后更新：2026-12-10

## 项目
- 仓库：`/root/workspace/001`（GitHub: `vivo1928/001`，LX Music 移动版第三方无障碍维护分支）
- 默认分支 `main`，构建由 GitHub Actions `Build Release` 自动生成，tag 形如 `v1.9.2-<run_number>`
- APK 下载到 `/sdcard/Download/DSH-Go/lxmusic-<run>.apk`；下载脚本 `/root/workspace/dl-fast.py`（代理优先）、`dl-direct.py`（夜间直连）

## 已修复并验证
- 切换音质真正生效（暂停→换源→恢复），标签显示所选档位；切换时弹「正在切换音质」并播报
- 播放详情页头部（返回/定时/播放设置）不再被状态栏遮挡/从无障碍树消失（状态栏高度兜底）
- 本地歌曲保存标签/封面/歌词的 FileProvider 权限失败（content:// URI 还原为真实路径）
- 酷狗搜索结果按「歌名+歌手」去重；咪咕搜索去重 + 按播放档位热度排序
- 自定义源在线导入弹窗偶发退回设置页（菜单收起后再弹）

## 待验证（装机后）
- 668：咪咕搜索热度排序、酷狗去重、导入弹窗；装好后搜「周杰伦/王力宏」看顺序
- 网易云母带/Hi-Res 声明是否显示（音源已改）

## 本地音源
- 源码：`/root/workspace/lx-src/xinglan-fast.js`，名称「雨欣」，版本 `4.0.3`
- 部署副本：`/sdcard/Download/DSH-Go/lx-sources/all/juhe-local.js`
- 本地服务：`python3 /root/workspace/lx-serve.py`（127.0.0.1:8899，无缓存）
- 客户端导入地址：`http://127.0.0.1:8899/juhe-local.js?v=<时间戳>`
- 音源文件不进仓库（`.gitignore` 已有 `sources/`）

## 已知阻塞
- DSH Go 手机操控被「上次任务中断」状态卡住，`phone_*` 全部被拒；需新会话或用户手动安装
- 装机后日志：`/sdcard/lx-app.log`（关键行：`quality:switch:*`、`userapi:play url`、`playDetail:header:mount`）
