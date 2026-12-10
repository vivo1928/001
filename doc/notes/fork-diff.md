# 本分支相对上游的改动全景（fork-diff）

> 对象：`/root/workspace/001`（origin `vivo1928/001`，fork 自 `lyswhut/lx-music-mobile`）。
> 口径：只读分析，未做 `git fetch/push`、未改代码。为判定「到底改了什么」，另下载了上游
> `v1.9.2` tag 与 `master` 的源码包（经 ghfast.top 镜像，仅放在 /tmp）做逐文件比对。
> 结论一句话：**这是一个把上游 1.9.x 代码整体搬进自己仓库、又做了 RN 0.85 新架构升级和大批
> 面向读屏用户的交互/播放修复的维护分支；本地 89 个提交全是分支自己的提交，上游历史不可见。**

## 1. 分叉基础

### 1.1 版本线索（本地能直接看到的）

- `package.json`：`version 1.9.2`、`versionCode 79`，依赖写死 `react 19.2.3` / `react-native 0.85.3`，
  仓库地址、author（仍保留 lyswhut）、description 已改成本分支说明；`CHANGELOG.md` 顶部最新条目是
  `1.9.1 - 2026-09-19`，**没有 1.9.2 条目**。
- `README.md` 写“第三方无障碍维护版 / 基于 lyswhut/lx-music-mobile 的非官方分支”，构建号格式
  `v1.9.2-<run_number>`；CI 用 `package.json` 版本 + `github.run_number` 打 tag，本地 61 个 tag
  形如 `v1.9.2-579 … v1.9.2-663`（构建序号，不是语义版本）。
- `doc/更新文档.md`（分支自己维护的变更日志）末段写：“同步上游 v1.9.2：kg 歌单修复（启用
  getSongListDetailByGlobalSpecialId 替代失效接口）、isEnableAudioOffload 默认改为 false；
  版本号升至 1.9.2 / versionCode 79”。

### 1.2 与上游源码的实测比对（关键依据）

- 上游 `v1.9.2`（2026-10-30）：`version 1.9.2 / versionCode 79`，`react-native 0.73.11`、
  `react 18.2.0`、Gradle 8.8、AGP 8.6.1、minSdk 21、Node 18；`dependencies-patch.js` 只是 647B 空壳。
- 本地：`1.9.2 / 79`（版本号一致），但 RN 0.85.3 / React 19.2.3 / Gradle 9.3.1 / AGP 8.12.0 /
  minSdk 24 / Node 22 / media3 1.11.1 —— **工具链整套换了一代**。
- 本地 CHANGELOG 顶部停在 1.9.1，而上游 v1.9.2 tag 里已有 1.9.2 条目；上游 `master` 现在已是
  `1.9.4 / 81`（RN 仍是 0.73.11）。
- 逐文件比对（排除 `third-party/` 与未跟踪文件）：**255 个受版本管理文件有差异，118 个分支新增
  文件，2 个上游文件被删除**（`src/utils/musicSdk/xm.js` 死源、根目录 `test.js` 调试脚本）。
- 基线判定：**上游 v1.9.2 的代码内容**（kg 歌单修复、offload 默认 false 都已包含），版本号由分支
  自己定为 1.9.2/79；CHANGELOG 是分支唯一没搬的 1.9.2 发布物。1.9.2 上游只改了 kg 歌单与
  offload 默认值，所以“基于 1.9.1 + 手工同步 1.9.2”与“基于 1.9.2”在代码上不可区分，文档写的是前者。

### 1.3 本地 89 个提交里哪些是上游历史

- `.git/shallow` 只有 `e14ff5e`；该提交的父提交 `4ffef9b8cce23ff585161dc1bc1bdd0a54d93a89`
  在本地不存在（`git cat-file -t` 报错）→ 这是**浅克隆**，上游提交没有被抓下来。
- 89 个提交的 author 全是 `vivo1928`，时间从 2026-11-21 09:35 到 2026-12-10 22:12，
  按前缀：`fix` 48、`feat` 14、`debug` 9、`perf` 6、`chore` 6、`docs` 3、`tune` 1、`test` 1、`revert` 1。
  **结论：本地没有一条上游历史提交，89 条全是分支新增**（其中最早几条是仓库/CI 整理，见 2.10）。
- 重要限制：**89 条 ≠ 分支的全部改动**。均衡器、母带/全景声音质档位、歌手/专辑详情、下载弹窗、
  播放缓存、RN 0.85 升级等都已存在于边界提交 `e14ff5e` 的树里，在浅克隆之外，只能靠
  “本地树 vs 上游 v1.9.2”+ `doc/更新文档.md` 取证，无 commit 可引。
- 9 条 `debug(...)`+ 若干“修复构建失败”说明开发方式：真机/读屏实测 → 打点 → 修 → 再打点。

## 2. 按主题的改动

### 2.1 播放 / 音质切换（本分支改动最密集的一块）

问题：手选母带/Hi-Res 后标签回退 320K；切换后部分机型停住、或播放器没真正换源。
过程（时间序，均改 `src/screens/PlayDetail/components/SettingPopup/settings/QualitySelectPopup.tsx`）：

- `3fa455e` / `dcefbfc`：切换后显式 `setPlay()`，避免停留在暂停态（`946ea18` 一度去掉“先暂停”）。
- `2d1cfe0`：失败时不再暂停；先按档位链解析目标链接再切。
- `615010f`：改走标准 `setMusicUrl` 重建播放并记录实际 URL。
- `c0347e2` / `1ac8ae3` / `2009996`：`musicInfo.id` 缺失时不清临时音质、重建后保留手动音质、
  设置项标签优先显示手动音质（`src/core/music/utils.ts` 的 `setTempPlayQuality/getTempPlayQuality`）。
- `65c6328`（最终形态）：暂停 → `setResource(musicInfo, url, cacheKey, nowPlayTime)` → 1s 后
  `setPlay()`，并补 `quality:switch:*` 诊断日志；失败逐级降档（master→atmos_plus→atmos→hires
  →flac24bit→flac→320k→128k）。
- `25df9c9`：删掉未导入的 `appLog` 调用（否则一按就抛错，切换静默失效）。
- `cb91631`：新增“正在切换音质”弹窗并 `AccessibilityInfo.announceForAccessibility` 播报，
  切完再关设置弹窗以稳定焦点（语言包 3 份 `src/lang/zh-cn|zh-tw|en-us.json`）。
- 相关：`src/plugins/player/{index,service,playList,utils}.ts` 增加 `cacheKey` 参数贯穿
  `playMusic → handlePlayMusic → buildTracks`（`utils.ts` 的 800ms 防抖函数签名扩成 4 参数）。

### 2.2 播放详情页头部（状态栏高度 / 无障碍树）

问题：进播放详情时头部（返回、定时、播放设置）被状态栏遮住，或直接不在无障碍树里。

- `b329826`：打点 `playDetail:header:mount` 与 statusBarHeight，定位“高度未就绪返回 0”。
  `1de80bc`：`src/screens/PlayDetail/Vertical/components/Header.tsx` 用
  `RNStatusBar.currentHeight` 兜底：`sbHeight > 0 ? sbHeight : (RNStatusBar.currentHeight ?? 0)`。
- `7916cd8` + `cb91631`：`src/navigation/navigation.ts` 去掉播放详情头部原生导航的透明度/动画
  （动画被打断后头部不可见、不可聚焦），并移除相关 `pop` 动画配置。

### 2.3 FileProvider / 本地歌曲保存

- `6c8e343`：`src/components/MetadataEditModal/index.tsx` 新增 `toWritablePath()`，把系统文件
  选择器返回的 `content://…/external_files/…` 还原为 `/storage/emulated/0/…` 真实路径，再交给
  `writeMetadata / writePic / writeLyric`。根因：直接用 provider URI 写标签会被 FileProvider 拒绝
  （未导出/未 grantUriPermission），表现为“保存失败”。
- `android/app/src/main/res/xml/file_paths.xml` 与上游一致，**未改原生 FileProvider 配置**，修复全在 JS 层。

### 2.4 各平台搜索：去重与排序（kg / mg）

- `2803b87` `src/utils/musicSdk/kg/musicSearch.js`：原来只按 `Audioid+FileHash` 去重，同一首歌的
  多音质/多拷贝 hash 会刷屏。改为**按“歌名+歌手”二次合并**，并把各副本的 `types` 合并进第一条
  （保住无损档位），保留接口原顺序（即热度）。
- `65c42dc` + `7be2388`（同文件）：咪咕多 `copyrightId` 重复同样按“歌名+歌手”合并并合并音质；
  再用 `tags` 里“累积播放500w至…”算 `_hotScore` 降序、同分保序，让结果“最热优先”
  （接口本身不提供播放量）。
- 背景：此前已有一批搜索修复——`86a4d56/5088056/8a20c06/fefd3c9/ce54306`（tx/QQ 2001 限流、
  补 `comm`、旧接口兜底、专辑空白需再点页签）、`28e805b/6c07c97/2b65fdc`（咪咕重试、v3 与
  MIGUM2.0 竞速、缓存预热），集中在 `src/utils/musicSdk/{tx,mg}/musicSearch.js`、
  `src/core/search/music.ts`、`src/utils/searchWarmup.ts`。
- 自定义源侧：`3210399` 改 `android/app/src/main/assets/script/user-api-preload.js`，把
  `supportQualitys` 从 `flac24bit` 上限放开到 `hires/atmos/atmos_plus/master`，否则脚本声明了
  也拿不到档位。

### 2.5 自定义源导入弹窗

- `08b2417` `.../UserApiEditModal/ImportBtn.tsx`：下拉菜单本身是 Modal，同一帧再弹导入 Modal
  会被“吞掉”并退回设置页；改为菜单收起后 `setTimeout(…, 260)` 再 `import()/show()`。

### 2.6 缓存预取与边存边播

- `e14ff5e`（边界提交，无 diff，改动在树里）：严格按 `player.cacheAheadCount` 预取（设 20 就 20）；
  新增 `player.isSmartCacheBackgroundOnly`（默认关）：只在锁屏/后台预取，回前台取消在途任务。
- 现实现 `src/core/cache/smartCache.ts`（246 行）：滑动窗口 3s 防抖、当前曲稳定 15s 后整首补全、
  随机模式走 `getRandomQueue` 的确定序列、串行单线程原生 `prefetchToCache`（最低优先级、
  `cancelPrefetch` 关数据源），缺口才走网络。UI：`IsSmartCache.tsx` / `CacheAheadCount.tsx` /
  `IsSmartCacheBackgroundOnly.tsx`。
- 配套原生语义（第 3 节）：稳定 `cacheKey`（音源+歌曲+音质哈希）与 `isCached` 的
  “`[0, exo_len)` 连续覆盖”判定，避免只缓存开头几秒被当作可离线。
- `61e2de5`：i18n 去掉“断网也能听”；`9b02842`：全量日志默认关；`b936e29`：补丁幂等标记
  与参数签名解耦，重复应用直接 `process.exit(1)`，不再等 javac 报 “already defined”。

### 2.7 无障碍 / 通知栏（分支名里的“无障碍维护”）
- `cbaca8f/7aa36c7/3aed1cf`：弹窗统一“提示”标题，空标题不再传空串（`src/utils/tools.ts`
  的 `confirmDialog/tipDialog`），消除读屏读到的 “alert title”。
- `bd7e93a/6be51b1`：侧边栏/搜索选项卡偶发整页不可见——`DrawerLayoutFixed.tsx`、`DrawerNav.tsx`
  改由原生事件驱动打开状态；`ebc58cb/b28ef60/63e10f0`：通知栏/锁屏移除停止按钮、紧凑通知补
  上一首、补齐快退/快进凑满 5 个按钮位（配合第 3 节的 `ACTION_SET_PLAYBACK_SPEED`）。
- `3aed1cf`：`third-party/react-native-track-player/.../player/ExoPlayback.java` 播放状态改用
  `playWhenReady` 判断，修掉 seek 后通知/锁屏按钮闪回“播放”。基础设施另有 `src/utils/a11y.ts`
  （启动时缓存读屏状态）、`src/utils/appLog.ts`（219 行）、`redact.ts`、`perfLog.ts`。

### 2.8 列表封面 / 自动加载
- 封面：`c17f602` 起 `src/components/OnlineList/{List,ListItem}.tsx` 异步取封面、跨源兜底、缓存、
  读屏隐藏；`ed0c7ab` RecyclerView 路径同样传开关；`9286559` 绝对定位绕开裁剪；`3d0b648` 纳入
  Recycler 扩展状态；`2f4837c/300563c/38ed577` 修 prop 丢失/重复导入导致构建失败；`dbd16de` 收尾；
  `7e5988d` 按展示尺寸取缩略图（`src/utils/image.ts`、`coverCache.ts`）。设置项
  `list.isShowMusicCover`（默认开，`IsShowMusicCover.tsx`）。
- 分页：`1a8c720/2c49015` 修“进歌单/评论页自动把所有分页拉完”——续加载计数被重置、短屏自动填满
  逻辑越界；涉及 `src/core/songlist.ts`、`src/components/OnlineList/listAction.ts`。
- 下载：`9548df5/97d5a72/74d5707/a70785f` 下载音质弹窗按脚本声明展示母带/全景声/Hi-Res，并用
  HEAD+Range 取精确大小（`src/utils/remoteSize.ts`，补 UA/Accept/Referer、重试、缓存）；
  `6c04536/44c98a0` 批量下载先取列表再弹音质、取消后不再弹失败清单。

### 2.9 均衡器 / 音质档位 / 音频输出（无可见 commit，在边界树里）
- `android/equalizer-lib/`：`BiquadFilter`、`SoftwareEqualizer`（287 行）、`EqualizerAudioProcessor`
  （241 行，多声道 PCM 自动下混立体声）、`EqRenderersFactory`（把 processor 插进 ExoPlayer 链）。
- `.../equalizer/EqualizerModule.java`（10KB）+ `EqualizerPackage.java`：12 个预设、Preamp、
  SharedPreferences 持久化、`volatile`/同步可见性；JS 侧 `src/utils/nativeModules/equalizer.ts`、
  `src/screens/PlayDetail/.../EqualizerPopup.tsx`、`SettingEqualizer.tsx`。
- 音质：`master/atmos/atmos_plus/hires` 扩展（`src/config/constant.ts`、`src/types/*`），
  `src/core/music/audioMode.ts` 按音质切 offload/PCM（offload 默认关，与上游 1.9.2 一致）。

### 2.10 构建、CI 与音源脚本

- `0a53b31`：删上游 `beta-pack.yml/build-test.yml`，收敛成 `build-debug.yml/build-release.yml`；
  `33706a7/6602e20/3fd17b7` 让 Termux 脚本对齐本机 build-tools/NDK、aapt2 只认真 ELF；
  `scripts/termux-build.sh` 支持 release/debug/all/sync、本地生成签名、构建计数、日志落
  `/sdcard/Download`（见 `doc/更新文档.md`）。
- 音源与文档：`a7b0107/f922955/09c1e83/b5d4af2/89c4fb9` 调过自建聚合源，`75d3b47/7febdda` 后
  **音源脚本移出版本库**并加 `.gitignore`（`sources/` 现为未跟踪文件）；`bcb2ae2` 加
  `doc/HANDOFF.md`，README 两次改写（`39b83bb`、`fb1b302`）。

## 3. 依赖补丁：`dependencies-patch.js`

### 3.1 机制
- **没有用 patch-package**（`package.json`/`package-lock.json` 里没有该依赖）。做法是自家字符串替换脚本：
  `package.json` 的 `"postinstall": "node dependencies-patch.js"`（上游无此 script），
  `pnpm install` 后自动跑；CI 在 `build-release.yml:51` 又显式 `node dependencies-patch.js` 一次，
  缓存 key 也包含本文件与 `third-party/**`。
- 脚本 564 行 / 27.7KB，直接改 `node_modules/` 源码（不是改仓库副本），每条补丁先检查目标文本
  是否存在（幂等）；末尾 `assertSingle()` 检查关键 token 次数，重复应用直接失败。
- `react-native-track-player` 改为 `file:third-party/react-native-track-player` 本地化（281 个文件，
  基于上游 lyswhut fork v2.1.2 `d76fe8f`），`PATCHES.md` 记录原因：RN 0.85 bridgeless 下
  `ReactInstanceManager` 构造即抛异常、`MusicService` 启动崩溃，需改用 `Application.getReactHost()`。
  副本只含这类“必须改源码”的桥接补丁，其余原生补丁都在安装期由脚本打到 `node_modules`。

### 3.2 改了哪些第三方

`react-native-track-player`（Android 侧）：

1. 把 `android/equalizer-lib/*.java` 拷进 RNTP 的 `cn/toside/music/mobile/equalizer` 包；
   `android/build.gradle` 里 media3 `1.8.0 → 1.11.1`（`EqualizerAudioProcessor` 用到 media3 1.9+ 的
   `AudioFormat`，不升编译不过）；
2. `MetadataManager.java`：通知按钮文案 `Previous/Rewind/Play/Pause/Stop/Forward/Next` 全部改中文
   （读屏播报正确）；并给 MediaSession 加 `ACTION_SET_PLAYBACK_SPEED`，凑满 5 个按钮位；
3. `MusicManager.java`：`EqRenderersFactory` 替换默认 renderer；`currentPlayer` 静态引用、
   `setAudioOffloadEnabled()`（`AudioOffloadPreferences`，`setIsSpeedChangeSupportRequired(true)`）、
   `applyOffloadToPlayer/restoreOriginalAudioOffload/setCurrentPlaybackSpeed`；`ButtonEvents.java`
   新增 `onSetPlaybackSpeed` → 转发 `remote-set-speed`，`MusicEvents.java` 加 `BUTTON_SET_PLAYBACK_SPEED`；
4. `Track.java` 新增 `cacheKey` 字段；`LocalPlayback.enableCaching(ds, cacheKey)` 用 `CacheKeyFactory`
   固定缓存 key（签名 URL 刷新也能命中）；
5. `LocalPlayback.isCached`：改用 `ContentMetadata.getContentLength` + `cache.isCached(key,0,len)`，
   分块传输无长度时退化为“有数据即可试播”；新增 `prefetchToCache/cancelPrefetch`（单线程最低优先级、
   64KB 读循环、`cancelPrefetch` 切断读），并在 `ExoPlayback`（abstract）与 `MusicModule` 接线；
6. `react-native-exception-handler/android/build.gradle`：`jcenter()` → `mavenCentral()`（Gradle 9 移除 jcenter）。

## 4. android/ 原生层相对上游

| 文件 | 差异 | 内容 |
| --- | --- | --- |
| `android/build.gradle` | +5/−5 | buildTools 35→36、minSdk 21→24、NDK 26.1→27.1、Kotlin 1.9→2.1.20、AGP 8.6.1→8.12.0 |
| `android/gradle/wrapper/…properties` | +3/−3 | Gradle 8.8→9.3.1（腾讯镜像）、超时 10s→60s |
| `android/gradle.properties` | +11/−54 | 仅 arm64、`newArchEnabled=true`（上游 false）、`org.gradle.daemon=false`、单 worker、3G 堆 |
| `android/settings.gradle` | +3/−1 | 迁移到 RN 0.76+ 的 `ReactSettingsExtension` 自动链接 |
| `android/app/build.gradle` | +61/−17 | `autolinkLibrariesWithApp()`；ProGuard/分 ABI 开关关；`equalizer-lib` 加入 sourceSets；media3 全家 1.11.1；`wang.harlon.quickjs:wrapper-android` 2.4.0→3.2.3；debug 包 `.debug` 后缀且可与正式包共存；签名改为 keystore.properties 存在才读；`-PusePrebuiltBundle` 时禁用 Gradle 自带 bundle 任务（Termux 预生成 JS bundle）；`useLegacyPackaging` 恢复 .so 压缩 |
| `android/app/proguard-rules.pro` | +71/−12 | RN/RNN/QuickJS/自研模块/Hermes/OkHttp 整套 keep 规则 |
| `AndroidManifest.xml` | +2/−0 | 新增 `VIBRATE` 权限、`application largeHeap="true"` |
| `MainApplication.java` | +23/−15 | 实现 `getReactHost()`（`DefaultReactHost`，RNN 8 必需）；注册 `EqualizerPackage`；`getUseDeveloperSupport` 改读 `BuildConfig.USE_DEV_SUPPORT`；`OkHttpClientProvider.setOkHttpClientFactory(new NetworkClientFactory(this))`；移除 flipper/hermes 覆盖 |
| `lyric/LyricEvent.java`、`userApi/*`、`utils/UtilsEvent.java` | +2/−4 等 | 事件发送改 `reactContext.emitDeviceEvent`（bridgeless 下 `getJSModule` 弃用）；`UserApiModule.sendAction` 由 `boolean` 改 `void`（新架构桥不允许同步返回值） |
| `utils/UtilsModule.java` | +6 | 新增 `@ReactMethod setNetLogEnabled(boolean)` 开关网络日志 |
| `equalizer/` | 新增 | `EqualizerModule.java`（10KB）+ `EqualizerPackage.java` |
| `equalizer-lib/` | 新增 | 4 个 Java（BiquadFilter/SoftwareEqualizer/EqualizerAudioProcessor/EqRenderersFactory） |
| `net/` | 新增 | `Ipv4FirstDns`、`NetworkClientFactory`（连接/读超时、优先 IPv4）、`NetworkEventLogger`（分段耗时）、`NetworkLog`（写 `/sdcard/lx-app.log`，默认关） |
| `init.gradle` | 新增 | 统一 google/mavenCentral/jitpack 仓库 |
| `assets/script/user-api-preload.js` | +7/−5 | 自定义源支持音质放开到 hires/atmos/atmos_plus/master |
| `app/src/main/res/xml/file_paths.xml` | 无差异 | FileProvider 修复在 JS 侧（见 2.3） |

## 5. 与上游的取舍

### 5.1 被改掉的默认值/行为

- 新架构 `newArchEnabled=true`、仅打 arm64-v8a、关闭 ProGuard 与分 ABI 构建（上游：老架构、4 ABI、开 ProGuard）。
- 播放详情头部取消原生导航动画；通知栏/锁屏**去掉了“停止”按钮**；通知按钮顺序/数量调整；
  全量诊断日志默认关闭（新增 `common.isDiagnosticLog=false`），需要时在设置里开。
- 播放音质档位扩到 master/atmos；切换音质一律“暂停→重建资源→恢复”；版本号停在 1.9.2
  （不随分支功能递增），发布靠 `v1.9.2-<run>` tag/构建号。

### 5.2 新增开关（`src/config/defaultSetting.ts` 实测差异）
- `player.isSmartCache=true`、`player.cacheAheadCount=10`、`player.isSmartCacheBackgroundOnly=false`、
  `list.isShowMusicCover=true`、`common.isDiagnosticLog=false`。
- 另有均衡器（启用/预设/各频段/Preamp）、`player.isEnableAudioOffload`（沿用上游默认 false，
  但分支补齐了运行时开关链路）、播放倍速/音质选择等入口。

### 5.3 没跟进的上游部分

- 分叉后上游已到 `1.9.4`（`LyricPlayer`、`migrateSetting`、wy/songList 等修复），本地
  `src/config/migrateSetting.ts`、`lyric/LyricPlayer.java` 原与 v1.9.2 一致 → **2026-12-10 已同步 1.9.3/1.9.4**（见 `doc/notes/upstream-sync-1.9.4.md`）；
  音源脚本不入库，README 内容面向读屏用户重写，与上游完全不同。

## 6. 风险与待确认

1. **归因边界**：浅克隆导致 89 条提交之外的大量改动无 commit 可引（尤其 RN 0.85 升级、均衡器、
   音质档位），本文对这些只给文件/行为证据，不给 hash。
2. **RN 0.85 升级动机不明**：上游 tag 与 master 都仍是 RN 0.73.11，仓库只有 `PATCHES.md`
   提到 bridgeless 兼容改造，没有立项/说明文档 → 待作者确认。
3. **依赖补丁脆弱**：564 行字符串替换强耦合 RNTP/media3，升级 RNTP 必须重放（`PATCHES.md`
   已写“升级时需移植”）；`assertSingle` 只能兜底重复应用。
4. **包名/版本号冲突**：applicationId 仍是 `cn.toside.music.mobile`，versionCode 79 < 上游 81，
   从上游 1.9.4 覆盖安装会因降级失败，需先卸载（debug 包 `.debug` 后缀可共存）。
