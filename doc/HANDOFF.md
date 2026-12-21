# 交接说明（给新会话）

> 用途：换会话后让新的 AI 快速接上进度。最后更新：2026-12-10 晚

## 项目
- 仓库：`/root/workspace/001`（GitHub: `vivo1928/001`，LX Music 移动版第三方无障碍维护分支）
- 默认分支 `main`，构建由 GitHub Actions `Build Release` 自动生成，tag 形如 `v1.9.4-<run_number>`；run 是 release workflow 自己的计数器（上一版 668 已装，当前 HEAD 即将同步发版）
- APK 下载到 `/sdcard/Download/DSH-Go/lxmusic-<run>.apk`；下载优先 `/root/workspace/lx-auto-release.py`（等 CI + sha256 校验），其次 `dl-fast.py`（代理）、`dl-direct.py`（夜间直连）
- **全局地图**：`doc/项目总览.md`；分主题细节：`doc/notes/core-arch.md`（应用层）、`fork-diff.md`（vs 上游与补丁）、`music-sdk.md`（音源/自定义源）、`ops-testing.md`（CI/测试/交付）
- **版本号恒定**：同步上游后为 1.9.4 / versionCode 82，之后所有构建仍是这一对值，安装器会显示「1.9.4 → 1.9.4」；装机验收只能靠 sha256、`lx-app.log` 新日志行或行为复测，**不能看版本号**
- 已同步上游 v1.9.4（2026-12-10）：逐项核查与移植说明见 `doc/notes/upstream-sync-1.9.4.md`；上游最新仍是 1.9.4

## 版本号约定（2026-12-12 起严格执行）
- **versionName 必须与上游最新版本一致**（当前上游 1.9.4），本地修复**只递增 versionCode** 和构建号；上游发 1.9.x 时 versionName 才跟着改
- 构建号在 tag / 文件名里：`v1.9.4-<run_number>`；安装器显示同名版本不代表没换包，验收看构建号/行为/日志

## 最新构建：687（v1.9.4，2026-12-18 00:59）—— 尚未安装到手机
- 包：`/sdcard/Download/DSH-Go/lxmusic-687.apk`（24,138,765 B，tag `v1.9.4-687`，versionCode 99），平板同名在 `/sdcard/音乐下载/LXMusic-1.9.4-687.apk`
- 手机现装：686（versionCode 98，已在 2026-12-18 00:50 验证：切换列表读屏问题已解决）
- 687 内容（读屏下列表滚动卡顿）：收藏/列表 FlatList 读屏窗口 12→8；读屏 maxToRenderPerBatch 8、updateCellsBatchingPeriod 30；滚动位置保存 200ms 节流 + 松手/惯性结束补记；仍保留读屏时禁用 maintainVisibleContentPosition；测试 89 例
- 手机脚本仍为 雨欣 v4.2.5，4.2.7（全平台码率校验）待导入：`http://127.0.0.1:8899/juhe-local.js?v=202612150020`

## 早先装机：686（2026-12-18 00:50）
- 内容：抽屉打开时同步显示状态 + 1.2s 兜底 + collapsable=false + [Drawer] 日志（修复切换列表读屏把条目读成一条/点不动）；临时音质只对当前歌生效（685）；手动切档显示真实档位

## 早先装机：685（2026-12-17 23:42）
- 包：`/sdcard/Download/DSH-Go/lxmusic-685.apk`（24,142,881 B，tag `v1.9.4-685`，versionCode 97）
- 内容：临时音质只对当前歌生效（防预取/下一首被带成 128k）；返回首页后切换列表抽屉重排修复；手动切档真实档位
- 平板：`/sdcard/音乐下载/LXMusic-1.9.4-685.apk` + `雨欣-4.2.5.js`（4.2.7 待导入）

## 早先：681（v1.9.4，2026-12-14 19:06）
- 包：`/sdcard/Download/DSH-Go/lxmusic-681.apk`（24,136,781 B，tag `v1.9.4-681`，versionCode 93）
- 内容：680 的实际音质显示 + 681 的读屏焦点防线（我的收藏 FlatList 读屏时关闭 maintainVisibleContentPosition、windowSize 12）
- 现象：读屏偶发把「我的收藏」整列读成一个焦点，自动恢复；未能稳定复现，按 MVCP 与无障碍自动滚动冲突做防御
- 手机脚本：雨欣 v4.2.1（已导入）；平板：`/sdcard/音乐下载/LXMusic-1.9.4-681.apk` + `雨欣-4.2.1.js`

## 较早：677（v1.9.4，2026-12-12 20:16）
- 包：`/sdcard/Download/DSH-Go/lxmusic-677.apk`（24,134,501 B，tag `v1.9.4-677`，versionCode 89）
- 预取音质语义修正：严格按设置音质优先缓存，目标档解析失败才逐级降级；日志新增 `smartcache downgrade`
- 配合 675 的播放前磁盘命中：目标音质有缓存 → 占位 URL 直接读盘；无则用已缓存的其他音质
- 平板安装包：`/sdcard/音乐下载/LXMusic-1.9.4-677.apk`

## 上一版：676（v1.9.4，2026-12-12 20:02）
- 包：`/sdcard/Download/DSH-Go/lxmusic-676.apk`（24,134,001 B，tag `v1.9.4-676`，versionCode 88）
- 修复缓存上限单位笔误：`MaxCache` 上限改为按 MB 的 1TB（原写法是字节数当 MB 比，等于不设限）；新增静态回归测试
- 平板安装包：`/sdcard/音乐下载/LXMusic-1.9.4-676.apk`

## 上一版：675（v1.9.4，2026-12-12 19:26）
- 包：`/sdcard/Download/DSH-Go/lxmusic-675.apk`（24,134,005 B，tag `v1.9.4-675`，versionCode 87）
- 修复智能预缓存命中不了：播放前先查磁盘（目标音质→歌曲声明音质→全部音质），命中即占位 URL 起播；新增 `cache hit` 日志
- 真机验证：启动恢复播放出现 `userapi:cache hit {"quality":"320k"...}` 且 `play url` 为 `lx-cache-hit.invalid/...`
- 平板安装包：`/sdcard/音乐下载/LXMusic-1.9.4-675.apk`

## 上一版：674（v1.9.4，2026-12-12 18:47）
- 包：`/sdcard/Download/DSH-Go/lxmusic-674.apk`（24,132,565 B，tag `v1.9.4-674`，versionCode 86）
- 修复两个崩溃：① RLV 空数据（y of undefined）② `useRecycler` 早于 `rowList` 定义（Babel const→var 后读到 undefined.length，673 引入的回归）
- 另给 recyclerlistview 打 4 处防御补丁（CI 日志已确认 patch OK），第 5 处 getOffsetForIndex 的幂等标记已修正，下次构建生效
- 平板用安装包：`/sdcard/音乐下载/LXMusic-1.9.4-674.apk`；音源 `雨欣-4.1.2.js`

## 上一版：673（v1.9.4，2026-12-12 18:34，含 length 崩溃回归，勿用）
- 包：`/sdcard/Download/DSH-Go/lxmusic-673.apk`（24,132,529 B，tag `v1.9.4-673`，versionCode 85）
- 修复：读屏列表崩溃（recyclerlistview 4.2.3 空数据 issue #640）——空列表不挂 RLV、非空仍用 RLV（性能不降）
- 平板用安装包已放 `/sdcard/音乐下载/LXMusic-1.9.4-673.apk`，音源 `/sdcard/音乐下载/雨欣-4.1.2.js`
- 本机日志已确认 `session app v1.9.4`，排行榜页可正常打开；读屏下的复测需在平板完成

## 上一版：671（v1.9.5，2026-12-11 19:40）
- 包：`/sdcard/Download/DSH-Go/lxmusic-671.apk`（24,132,509 B，tag `v1.9.5-671`）
- 装的是 1.9.5：修复网易搜索 eapi 短错误体（回落旧版 web 搜索），已在机验证「我不难过 李荣浩」能出结果并播放
- 雨欣音源已同步到 **4.1.1**（真机已激活）：修 QuickJS 无 URL 导致死域名拦截失效、溯音 128k 档改取 320k、直链探活

## 上一版：670（v1.9.4，2026-12-10 23:39）
- 包：`/sdcard/Download/DSH-Go/lxmusic-670.apk`（24,130,965 B，sha256 `6ce1f8df…c31b`），tag `v1.9.4-670`
- 安装器显示「1.9.2 → 1.9.4」，App「设置→软件更新」显示 **当前版本 1.9.4**，`lx-app.log` 出现 `session app v1.9.4`——本次版本号可核对（之后构建仍共用 1.9.4/82，需靠日志/行为）
- 装上后待复测：网易云歌单加载、`[mm:ss.x]` 歌词时间、音频卸载开关重启后是否保持

## 上一版：668（v1.9.2，已装但未回写复测结论）
- 路径：文件管理 → `lxmusic-668.apk`（21:40，24,130,545 B）→ 安装器「继续安装」→ 右上 `︙ → 单次安装授权` → 「仍然安装」→ 指纹验证 → 完成页

## 已修复并验证（早前会话）
- 切换音质真正生效（暂停→换源→恢复），标签显示所选档位；切换时弹「正在切换音质」并播报
- 播放详情页头部（返回/定时/播放设置）不再被状态栏遮挡/从无障碍树消失（状态栏高度兜底）
- 本地歌曲保存标签/封面/歌词的 FileProvider 权限失败（content:// URI 还原为真实路径）
- 酷狗搜索结果按「歌名+歌手」去重；咪咕搜索去重 + 按播放档位热度排序
- 自定义源在线导入弹窗偶发退回设置页（菜单收起后再弹）

## 待验证（新版装机后，需人工/行为复测）
- 668 遗留：咪咕搜索热度排序（搜「周杰伦/王力宏」看顺序）、酷狗去重、导入弹窗是否还退回设置页
- 网易云母带/Hi-Res 声明是否显示（音源已改）
- **1.9.4 同步项**：① 网易云歌单能否正常加载（本轮改走 eapi）② 带 `[mm:ss.x]` 一位小数的歌词时间是否准确 ③ 设置里开「启用音频卸载」后杀进程重启，开关是否保持开启
- 结论要回写到本文件或实测报告；目前没有回写

## 本地音源
- 源码：`/root/workspace/lx-src/xinglan-fast.js`，名称「雨欣」，版本 `4.0.3`
- 部署副本：`/sdcard/Download/DSH-Go/lx-sources/all/juhe-local.js`（与源码字节相同）
- 本地服务：`python3 /root/workspace/lx-serve.py`（127.0.0.1:8899，无缓存）
- 客户端导入地址：`http://127.0.0.1:8899/juhe-local.js?v=<时间戳>`
- 音源文件不进仓库（`.gitignore` 已有 `sources/`）
- 已知：内置五源只做元数据，没有内置取链；**能否播放完全取决于已激活的自定义源**；脚本声明的 `qs`（汽水）被 App 白名单丢弃，实际不可用

## 已知阻塞
- 手机操控 `mcp__phone__*` 可用；`android_shell` 需用户先在 App 里开 Shizuku 或 ADB（未开时 `connectFailed`），不要重试/切后端
- 安装器的指纹/签名冲突、卸载确认等必须 `handoff` 给用户
- 本机 Ubuntu 出不了 APK（无 JDK/SDK/NDK/node_modules）；`scripts/termux-build.sh` 是给 Termux 的
- 装机后日志：`/sdcard/lx-app.log`（关键行：`quality:switch:*`、`userapi:play url`、`playDetail:header:mount`）

## 工作原则（用户 2026-12-18 强调，详见 `doc/经验与原则.md`）
- 处理问题贯穿整条链路（App JS → 音源脚本 → 外部接口 → 其他改版 APK 对照），不要片面。
- 不写死某个档位/平台：保留请求档位，逐档尝试，拿不到高档按真实码率折算档位上报，不能整条丢弃或冒充。
- 不依赖关键词/时长等脆弱特征决定能否播放；特征最多用于微调超时预算。
- 先拿证据再改：日志 + 同一条链接/同一首歌的实测对比；改完回归普通场景。

## 音源脚本版本：雨欣 4.2.9（2026-12-18 23:48，已放 /sdcard/Download/DSH-Go/lx-sources/all/juhe-local.js、平板 /sdcard/音乐下载/雨欣-4.2.9.js）
- 取链校验重构：低码率不再整条丢弃，按 URL 标记/大小探测得到真实档位，折算成音源声明档位上报；QQ 有声书 C400(96k) 报 128k（tx 声明最低档），普通 flac 正常报 flac。
- 去掉“有声书固定 128k”和校验依赖关键词的做法（isAudiobook 仅用于超时预算提示）。
- 后端档位超时 8s（无损 8s、高音质档 5s；长音频 11s/9s），总预算 14s（长音频 16s），留 App 20s 超时余量。
- 手机脚本导入 URL：`http://127.0.0.1:8899/juhe-local.js?v=202612182350`

## 最新装机：691（v1.9.4，2026-12-19 00:24，versionCode 101）
- 包：`/sdcard/Download/DSH-Go/lxmusic-691.apk`（tag v1.9.4-691），平板 `/sdcard/音乐下载/LXMusic-1.9.4-691.apk`
- App 改动：对照 iOS 无障碍版（github.com/3502408704/LXMusic-iOS），移除播放时 App 并发多候选档位取链，改回单请求（`handleGetOnlineMusicUrl({musicInfo, quality,...})`，脚本自己在声明档位链里降级并通过 musicUrlMeta 上报真实档位）；智能预取仍对所有音频（含长音频）生效（用户要求，688 曾错误跳过长音频，已撤销）。
- 实测：安装后播放《星期五有鬼476 恶狗》（有声书）— 单条请求成功，`tx 320k 实际为 192k，按 128k 上报`，缓冲后 playerPlaying。
- 手机脚本：行为上是 4.2.9（加载提示仍是旧 banner v4.2.7，重新导入 URL 可显示 v4.2.9）：`http://127.0.0.1:8899/juhe-local.js?v=202612190030`

## 最新装机：696（v1.9.4，versionCode 103，2026-12-19 20:27）
- 包：`/sdcard/Download/DSH-Go/lxmusic-696.apk`，平板 `/sdcard/音乐下载/LXMusic-1.9.4-696.apk`；commit `fdf78a6`
- 改动（五站 QQ/网易/咪咕/酷我/酷狗，新接口优先、失败静默回退旧接口）：
  - 搜索：QQ 专辑/歌手/歌单走签名 `musics.fcg`（歌单 `search_type=3`，旧 soso 兜底）；网易专辑/歌手/歌单走普通 GET `cloudsearch/pc`（旧 eapi 兜底；歌曲搜索保留 eapi 因普通 GET `search/song/list/page` 实测返回 400）；酷我歌单搜索 https 新参数；酷狗专辑/歌手/歌单搜索走 `mobiles.kugou.com`（旧 msearch 兜底）
  - 热词：网易普通 GET、酷狗 msearch、咪咕 https v3、酷我 https 新参数；QQ 原本已是 musicu HotkeyService
  - 歌手歌曲：QQ 换 `musichall.song_list_server`（旧 module 兜底）；网易普通 GET `artist/{id}` hotSongs（旧 eapi 兜底）；酷我新增 `r.s?stype=artist2music`（必须带 all=歌手名，否则无 abslist）；咪咕 `singer_songs.do`（旧 querySingerSong 兜底）；酷狗保留旧接口
  - 歌单页/详情：网易歌单列表普通 GET、详情保留 eapi；酷狗歌单页改 `https://www2.kugou.com/...` + Host 头；QQ 歌单详情优先 `uniform_get_Dissinfo`（旧 fcg_ucc 兜底）；酷我/咪咕详情接口本来就同 iOS
  - 排行榜：QQ/酷我/网易在原有内置全量榜单上合并新接口补充（只增不减：QQ 32、酷我 54、网易 68）；酷狗改 https 正式主机；网易榜单曲目用普通 GET `v6/playlist/detail`（旧 weapi 兜底）
- 未改（仍走原实现，旧接口本来可用）：网易歌曲搜索、网易歌单详情/标签、网易专辑详情、酷狗歌手歌曲、酷狗歌单详情、酷我/咪咕专辑详情；统一四类缓存/聚合 hasMore/重复页保护/网络重试未加
- 实测日志：`perf:boards {"source":"tx","count":32}`；搜索页热词来自酷狗新接口。手机安装器显示 1.9.4→1.9.4 更新成功，App 启动 `session app v1.9.4`，已停在搜索页待用户人工复测。

## 最新装机：697（v1.9.4，versionCode 104，2026-12-19 21:25）
- 包：`/sdcard/Download/DSH-Go/lxmusic-697.apk`，平板 `/sdcard/音乐下载/LXMusic-1.9.4-697.apk`；远端 commit `ebbd11b`（本地同树 `ed698f8`）
- 修复用户 696 实测问题：
  1. 读屏打开歌单详情原生崩溃（RNN `TransitionAnimatorCreator.reparent` NPE）：移除歌单详情/播放详情的 sharedElement+element 过渡动画（仅保留默认转场）
  2. 歌单详情标题/介绍/播放量显示后消失：`Header` 重挂载时用入口信息+已存详情初始化并兜底；播放量不再依赖一次性 appear 动画门控；`MusicList` 使用接口返回 `info` 并刷新时更新头部；store `info` 不再被空值覆盖
  3. 搜索页签切换/加载卡顿：搜索页四个列表常驻挂载只切显隐（`display:none` + no-hide-descendants），缓存命中时不再先清空列表，减少重建与 FlatList↔RecyclerListView 抖动
  4. 设置快速滚动：设置页 FlatList 一次挂载全部分组（windowSize 11 / initialNumToRender 10），避免滚动中反复挂载大分组
- 日志证据：`crash Native ... TransitionAnimatorCreator.reparent` @20:35:26；`perf:listRenderer recycler:false→true` 与 Header 重挂载对应
- 未完全解决/待复测：咪咕搜索仍约 0.3–0.9s（v3 searchAll 110KB 响应）；读屏下歌曲列表快速滚动仍有卡顿的话需进一步 profile（可能需减少行渲染/朗读负载）

## 播放失败根因（2026-12-21，用户测试 697/自定义源「星海音乐源 v3.2.23」）
- 日志现象：同一首歌反复 `None of the available extractors`；失败 URL 多为缓存命中 `https://lx-cache-hit.invalid/<id>`，或真实 URL（播放器带上了 Range 头）；`userapi:fetch fail ... Response too large: 11.0MB`（脚本 HEAD 探测被 10MB 上限误拒）；清缓存后恢复、过一会预取后又坏。
- 根因链：
  1. 脚本用 `HEAD` 探测音频 URL；HEAD 带 Content-Length 11MB，被 app 的响应大小限制误拒（HEAD 无正文）；
  2. 脚本改用 `GET Range: bytes=0-0` 探测（206，1 字节）；app `recordUserApiHeaders` 按 host 记录请求头，连 `Range` 一起存下；
  3. smartCache 预取与播放器 `getPlayHeaders` 复用记录头，把 `Range: bytes=0-0` 带给预取 → 只下载 1 字节写入缓存；native `isCached` 把它当完整缓存（缓存命中返回伪 URL）→ ExoPlayer 读 1 字节，报 `None of the available extractors`；清缓存后预取又把坏数据写回。
- 修复（698，versionCode 105）：userApiHeaders 过滤 Range/Content-Length/Content-Type/Accept-Encoding 等，跳过 HEAD 记录、同域安全头合并；userApi 与通用请求层 HEAD 不受大小限制；native isCached 要求已知总长 >=4KB 且完整覆盖，预取 <4KB 判失败并清理 key（自愈旧坏缓存）；新增 tests/user-api-headers.test.js（测试 94 过）。

## 702（v1.9.4，versionCode 107，2026-12-21）修复自定义源管理偶发点不动
- 现象：设置页点“自定义源管理”有时完全无响应，杀后台重进才恢复；用户实测也复现。
- 根因：`UserApiEditModal` 旧实现先 `setVisible(true)` 条件挂载 `<Dialog>`，再在下一帧 `requestAnimationFrame` 调 `dialogRef.current?.setVisible(true)`；设置页转场/抽屉未完全收起时 Android 原生 Modal 偶发被吞，但 `Modal` 内部 `visible` 已变 true。之后每次点击都走 `if (visible == _visible) return`，弹窗永远不再 present，只能杀进程恢复。
- 修复：`UserApiEditModal` 的 `<Dialog>` 改为常驻挂载，`show()` 直接 `setVisible(true)`，去掉条件挂载 + rAF 竞态；`Modal.setVisible` 在“已经 visible=true 但再次要求显示”时用 `presentKey` 强制重挂载原生 `<Modal>` 重新 present，作为被系统吞掉后的自愈兜底。
- 验证：`npm run test:search` 94 项通过；构建后手机复测设置页“自定义源管理”连续点开/关闭、杀后台前后均能弹出（若需人工确认则用安装器覆盖安装）。
