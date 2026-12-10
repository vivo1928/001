# 核心架构（src 应用层）

> 适用版本：仓库 HEAD（`v1.9.2`，构建号 79）。范围只有 `src/` 应用层；原生层、CI、音源脚本细节不在本文。
> 依据均写成 `文件:行号`，行号以当前工作区为准。

## 0. 总体分层与一句话结论

```
UI 层   src/screens（页面）+ src/components（组件）
业务层  src/core（领域逻辑）+ src/plugins（播放器/存储/歌词/同步适配）
状态层  src/store（模块级单例 state + action + hook）
通道    src/event（四套事件总线）+ global.lx 全局对象
持久化  src/plugins/storage ↔ src/utils/data / listManage
```

- 项目 README 仍写着 Redux，但依赖里已没有 redux；`src/store/index.ts:3` 只剩一个空的 `useGetter`，`src/store/Provider/index.ts:1` 导出的 `Provider` 实际是 `ThemeProvider`（`src/store/Provider/ThemeProvider.tsx:6`）。**当前状态管理是"模块单例 + action 改值 + state_event 广播 + hook 订阅"**，不是 Redux。
- 业务分层很清晰：页面不直接碰 TrackPlayer/AsyncStorage，而是调 `src/core` / `src/plugins`；跨模块通信统一走 `src/event` 与 `global.*`。

## 1. 启动链路

### 1.1 入口 index.js → app.ts

- `index.js:3-5` 依次 import `./shim`、`./src/utils/consoleLog`、`./src/app`，没有使用 React Native 默认的 App 注册。
- `src/app.ts:4` 先加载 `@/config/globalData`：建立 `global.lx` 全局运行时（`src/config/globalData.ts:24`），并创建四套事件总线挂到 `global.app_event / list_event / dislike_event / state_event`（`globalData.ts:76-79`）。
- `src/app.ts:32` 先 `initScreenReaderState()` 缓存读屏开关；`:33` `listenLaunchEvent()` 注册 RNN（react-native-navigation）的 launched / componentDidAppear 监听（`src/navigation/regLaunchedEvent.ts:8-20`），每次进页写 `appLog('screen', …)`，便于还原操作路径。
- `src/app.ts:35` 等 `getFontSize()` 与 `windowSizeTools.init()` 完成后写 `global.lx.fontSize`；随后动态 import `@/navigation`，`initNavigation(callback)`（`app.ts:69-71`）。
- 回调里先 `await handleInit()`（动态 import `src/core/init`，`app.ts:50-56`），初始化成功后才 `pushHomeScreen()`（`app.ts:76`）；失败则弹 `tipDialog` 并退出。注释掉的 `cryptoTest` 说明这里还留过原生自检入口。

### 1.2 core/init：真正的应用初始化

`src/core/init/index.ts:40` 的 default 函数按固定顺序执行：

1. `initSetting()`（`index.ts:47`）→ 读 `@setting_v1`、合并默认值、做版本迁移（`src/config/setting.ts:80-116`）；
2. `initTheme`（`:54`）→ 应用主题/自动深色/状态栏样式（`src/core/init/theme.ts:10-24`）；
3. `initI18n`（`:56`）→ `global.i18n` 与语言设置（`src/core/init/i18n.ts:7-22`）；
4. `initUserApi`（`:60`）→ 绑定原生自定义源脚本的动作通道（`src/core/init/userApi/index.ts:12`、`:227`）；
5. `setApiSource`（`:64`）→ 选择内置音源/自定义源；
6. `registerPlaybackService()`（`:67`）→ 注册前台服务播放回调（`src/plugins/player/service.ts:254`）；
7. `initPlayer`（`:70`）→ 见下；
8. `dataInit`（`:74`）→ 初始化 musicSdk、用户列表、不喜欢列表、上次导航页、清理临时文件（`src/core/init/dataInit.ts:25-36`）；
9. `initCommonState`（`:78`）→ 动态背景图与播放封面联动（`src/core/init/common.ts:28-69`）；
10. `initSync`（`:82`，未 await）→ 仅 `sync.enable` 时连服务器（`src/core/init/sync.ts:6-15`）。

`initPlayer` 本身又把播放链路拆成 9 个初始化器（`src/core/init/player/index.ts:11-21`）：player 实例、歌词、播放信息恢复、播放状态、播放器事件/重试、列表监听、进度保存、下一首预加载、智能缓存。初始化完成后返回 `handlePushedHomeScreen`：首次进首页做 `cheatTip`，未同意协议则弹协议弹窗，否则初始化 deeplink；自动更新检查已被刻意关闭（`src/core/init/index.ts:24-36`）。

### 1.3 事件总线

- 基类 `src/event/Event.ts:24-40`：`on/off/emit/offAll`，`emit` 先调用 `global.lxLogEvent` 写日志，再用 `setImmediate` 异步派发，避免监听方阻塞发射方。
- `src/app.ts:15-25` 定义 `lxLogEvent`，过滤 `playProgressChanged` 等高频事件后写入 `appLog`；`AppState` 变化也记入日志（`app.ts:27-29`）。
- 四类总线：`AppEvent`（命令/UI 广播，如 `play/pause/musicToggled/setProgress/searchTypeChanged`，`src/event/appEvent.ts:22-209`）、`StateEvent`（状态镜像通知，如 `configUpdated/playProgressChanged/navActiveIdUpdated`，`src/event/stateEvent.ts:19-125`）、`ListEvent`（列表增删改，落盘后广播，`src/event/listEvent.ts:35`、`:64`）、`DislikeEvent`（不喜欢规则）。

## 2. 页面与导航

### 2.1 导航骨架

- 使用 `react-native-navigation` 8.9（`package.json`），单一 stack，根就是 Home（`src/navigation/navigation.ts:25-90`）；其余页面都由 `push*` 函数压栈。
- 屏幕名集中在 `src/navigation/screenNames.ts:1-13`；注册在 `src/navigation/registerScreens.tsx:36-58`，每个屏幕用 `Provider`（ThemeProvider）包一层。注册的只有 Home、PlayDetail、SonglistDetail、SingerDetail、AlbumDetail、AlbumIntro、JumpingScreen、Comment 八个屏幕，加上 VersionModal/PactModal/SyncModeModal 三个 overlay。
- 每个 `push*` 负责 statusBar 透明、背景色、转场与 shared element：播放详情 `pushPlayDetailScreen`（`navigation.ts:92-194`）、歌单详情（`:195`）、歌手详情（`:299`）、专辑详情（`:352`）、专辑介绍（`:405`）、跳转过渡（`:458`）、评论（`:492`）；overlay 弹窗封装在 `src/navigation/utils.ts`。
- `src/navigation/index.ts:11-31` 完成注册、默认选项、`registerScreenPoppedListener` 回收 componentId，并保证 `onAppLaunched` 回调只执行一次。

### 2.2 首页（src/screens/Home）

- `Home/index.tsx:17-37`：按窗口比例选择 `Vertical`/`Horizontal` 布局，注册 componentId，若设置开启则启动后自动压入播放详情页。
- 竖屏结构：`Vertical/Content.tsx:36-51` 用 `DrawerLayoutFixed` 包 `Header + Main`，抽屉里是 `DrawerNav`；`Vertical/index.tsx:4-10` 在内容下方固定 `PlayerBar`。
- `Vertical/Main.tsx` 用 `PagerView` 承载 5 个页签：`nav_search / nav_songlist / nav_top / nav_love / nav_setting`（`:181-188`）；未激活页设 `importantForAccessibility="no-hide-descendants"`（`:294-306`），切页时播报页名（`:236`）。页签定义也在 `src/config/constant.ts:103-111`（"下载"页已注释）。
- 各页职责：
  - **搜索** `Views/Search/index.tsx:28-120`：支持 music/songlist/album/singer 四种类型，源选择、搜索建议、历史/热搜；搜索结果聚合在 `src/store/search/{music,album,singer,songlist}`，进入页面先 `warmupSearchHosts()` 预热连接。
  - **歌单** `Views/SongList/index.tsx:14`：标签抽屉 + 排序 + 歌单列表，点开进入 `SonglistDetail` 屏幕。
  - **排行榜** `Views/Leaderboard/index.tsx`：榜单列表 + 榜单歌曲（`Vertical`/`Horizontal` 两套布局）。
  - **我的列表** `Views/Mylist/index.tsx:14`：左侧 `MyList`（默认/收藏/自建列表）抽屉 + 右侧 `MusicList`；支持多选、拖拽排序、导入导出、去重、列表内搜索（`MusicList/ListMenu.tsx` 等）。
  - **设置** `Views/Setting/index.tsx:13`：不是独立 RNN 页面，而是首页的一个 pager 页；`Setting/Main.tsx:14-25` 列出 10 个分区（basic/player/lyric_desktop/search/list/sync/backup/other/version/about）。返回键逻辑在 `Setting/index.tsx:15-23`。

### 2.3 其他页面

- **播放详情** `PlayDetail/index.tsx:12-29`：竖/横布局；竖屏 `Vertical/index.tsx:31-99` 内层再一个 `PagerView`（封面页 / 歌词页），歌词页挂载后常亮屏幕；底部是播放控制 `Player`，`SettingPopup` 提供音质、均衡器、音量、倍速、歌词字号/对齐、下载、跳歌手/专辑等（`PlayDetail/components/SettingPopup/index.tsx:6-16`）。
- **歌单/歌手/专辑详情**：各自 `index.tsx` 只负责注册组件、加载数据、拼 `Header + MusicList + PlayerBar`（如 `SonglistDetail/index.tsx:13-41`），列表与下载流程复用 `components/OnlineList` 与 `useDownloadFlow`。
- **评论** `Comment/index.tsx`、**专辑介绍** `AlbumIntro/index.tsx`、**跳转过渡** `JumpingScreen`（全屏 overlay，用于"正在跳转"和读屏播报，`JumpingScreen/index.tsx:54`、`:83`）。

## 3. 状态层与持久化

### 3.1 store 清单

`src/store/` 下每个目录基本是 `state.ts`（可变单例）+ `action.ts`（改值并 emit）+ `hook.ts`（订阅 state_event）：

- **player**：播放音乐信息、播放状态、进度、已播放列表、稍后播放列表、歌词当前行（`store/player/state.ts:41-84`）。
- **list**：`allMusicList` Map、默认/收藏/临时/用户列表、activeListId（`store/list/state.ts:21-45`）。
- **setting**：唯一 `setting: LX.AppSetting`（`store/setting/state.ts:8-10`），默认值来自 `config/defaultSetting.ts`。
- **common**：字号、状态栏高度、componentIds、navActiveId、背景图（`store/common/state.ts:4-24`）。
- **theme**：主题对象 + `ThemeContext`（`store/theme/state.ts:285`）。
- **search**（含 music/album/singer/songlist 子 state）、**songlist**、**leaderboard**、**hotSearch**、**dislikeList**、**singerDetail**、**sync**、**userApi**、**version**、**Provider**（ThemeProvider）。

action → hook 的典型链路：`state_event.playProgressChanged`（`event/stateEvent.ts:67`）→ `useProgress` 更新（`store/player/hook.ts:70-85`）。设置更新先经 `config/setting.ts:16-78` 做"只合并变化的原始类型字段"，再由 `store/setting/action.ts:15-19` 广播 `configUpdated(keys, setting)`，所以监听方只关心自己那几把 key。

### 3.2 持久化

- **存储底座** `src/plugins/storage.ts`：AsyncStorage 包装；单条 JSON 超过 500000 字符时按数组分片（`:9`、`:22-36`），读时拼接（`:48-55`）；`saveData` 先删旧分片再写（`:57-69`）。批量接口有 `getDataMultiple/saveDataMultiple`（`:144`、`:168`）。
- **键前缀** 集中在 `config/constant.ts:42-84`（`@setting_v1`、`@list__`、`@music_url__`、`@lyric__`、`@play_info`、`@user_list`、`@view_prev_state` 等）；旧前缀在 `:86-98` 仅用于迁移。
- **设置**：`utils/data.ts` 不存设置，设置由 `core/common.ts:21-23` 的节流 `saveData(storageDataPrefix.setting, …)` 写；启动时 `initSetting` 读取并迁移。
- **列表数据**：`src/event/listEvent.ts:35-39` 在列表变更后把内存 `allMusicList` 写入 `saveListMusics`；`utils/listManage.ts:14-15` 是内存态 `userLists` + `allMusicList`，初始化时 `getUserLists()`/`getListMusics()` 回填（`dataInit.ts:31-32`、`core/list.ts:160`）；落盘函数在 `utils/data.ts:282-330`。
- **播放进度/恢复**：`core/init/player/playInfo.ts:6-18` 启动时按列表 id + index 恢复；进度由 `playProgress.ts:15-25` 节流 2s 写 `@play_info`（`utils/data.ts:505-513`）。
- **URL / 缓存元数据**：每首歌每个音质一条 `@music_url__{id}_{quality}`，带时间戳与 TTL（内置 30 分钟、自定义源 5 分钟，`utils/data.ts:355-395`）；稳定缓存 key 为 `lx:{source}:{quality}:{id}`（`utils/data.ts:347`）。
- **歌词**：`@lyric__{id}` 与编辑版 `_edited`（`utils/data.ts:430-437`）；"其他源/元缓存"记录在 `getMetaCache`（`:489`）。
- **其他**：搜索设置/历史、歌单与排行榜筛选、上次导航页、用户主题、同步 host/key 都在 `utils/data.ts`。
- **下载**：没有持久化下载队列。`core/download/manager.ts:105` 的 `DownloadManager` 是内存队列（每个 `useDownloadFlow` 实例新建一个，`useDownloadFlow.ts:99-101`），文件落到 `外部存储/音乐下载`（`manager.ts:60`）；因此"下载列表"页被注释、`Home/Views/Download/index.js` 只是占位。

## 4. 播放内核

### 4.1 播放器封装（react-native-track-player）

- 依赖是仓库内 fork：`"react-native-track-player": "file:third-party/react-native-track-player"`（`package.json`），外壳代码在 `src/plugins/player/`。
- `plugins/player/index.ts:19-59` 首次播放时 `setupPlayer`：缓存大小、`minBuffer/maxBuffer/playBuffer/backBuffer`、`handleAudioFocus`、`audioOffload: false`、`autoUpdateMetadata: false`，再应用音量/倍速。
- `plugins/player/utils.ts` 是传输层：`setResource`（`:161`）、`setPlay/setPause/setStop/setCurrentTime`（`:165-179`）、`isCached/getCacheSize/clearCache/migratePlayerCache`（`:206-221`）、通知栏能力（`:273-317`）、`onStateChange` 事件映射（`:231-264`）。
- `plugins/player/playList.ts` 负责"歌 → track"：`buildTracks`（`:101`）为当前歌建两条 track——真实 URL（带 `cacheKey`）和 `defaultUrl` 占位曲（用作结束/失效哨兵）；`getPlayHeaders`（`:51`）按音频 URL 域名/音源补 Referer，自定义源复用解析时的请求头。`handlePlayMusic`（`:214`）add→skip→play，队列只保留末两条；`playMusic`（`:259`）用递增 actionId 丢弃过期请求；`initTrackInfo`（`:205`）用于恢复播放。
- `plugins/player/service.ts:32` 注册前台播放服务：RemotePlay/Pause/Next/Previous/Stop/Seek/Jump、`PlaybackError`→`app_event.error()`、`PlaybackState` 映射为 app 事件（`:124-158`）、`PlaybackTrackChanged` 更新 `global.lx.playerTrackId`。`isPlayedStop` 为真时直接退出应用（`:153`）。

### 4.2 核心编排（src/core/player/player.ts）

- **播放/暂停**：`play`（`:608`）在播放器为空时重新解析 URL，否则 `setPlay`；`pause`（`:621`）、`togglePlay`（`:640`）、`stop`（`:629`）。
- **切歌**：`playList`/`playListById`（`:306`、`:290`）设置列表与当前曲后 `handlePlay`；`playNext`（`:417`）/`playPrev`（`:520`）的分支优先级为：稍后播放 → 已播放历史（回退/前进）→ 随机预抽队列 → 按播放模式计算；模式含 `listLoop/random/list/singleLoop/none`（`constant.ts:117-131`）。
- **播放前处理** `handlePlay`（`:247-283`）：播放器未初始化则申请通知权限并 `playerInitial`；恢复上次进度；`setStop()` 后进入 200ms 防抖的 `debouncePlay`（`:217`），后者并行解析 URL、封面、歌词。
- **防串台**：`diffCurrentMusicInfo` + `global.lx.gettingUrlId`（`:65-75`）保证异步解析结果只落到当前歌曲；`setMusicUrl`（`:140`）在解析失败时调换源提示、播报错误并 5s 后自动下一首。
- **重试**：`getMusicPlayUrl`（`:99`）遇到限流走 `delayRetry`（`:78`），普通失败重试一次，仍失败抛错；`core/init/player/playerEvent.ts` 在加载 15s 超时后刷新 URL，普通歌最多 2 次、长音频最多 5 次（`:34-43`、`:45-70`），耗尽后 `playNext(true)`。
- **随机队列** `core/player/randomQueue.ts:7-60`：把未来若干首一次性无放回抽成确定序列，预取与 `playNext` 消费同一队头，保证"预取到的就是实际会播的"。
- **其他**：已播放列表/稍后播放列表的薄封装（`playedList.ts`、`tempPlayList.ts`）；`timeoutExit.ts` 用 BackgroundTimer 做定时退出；`utils.ts` 的 `filterList` 过滤已播/不喜欢/无效项。

### 4.3 URL 解析、音质与缓存

- 统一入口 `core/music/index.ts:23-47`：按 `progress`（已下载）/`local`/在线分派到 `download.ts`、`local.ts`、`online.ts`；封面、歌词同构（`:49`、`:69`）。
- `core/music/online.ts:126-234` 是在线播放的核心：
  - 先查新鲜 URL（`getMusicUrlMeta`），新鲜则直接返回并带 `getPlayCacheKey`；
  - 过期但整首已在磁盘缓存时继续用旧 URL，避免刷新后 cacheKey 变化；
  - 播放场景若目标音质已完整缓存，用占位 URL `https://lx-cache-hit.invalid/...` + cacheKey 直接起播，跳过音源解析；
  - 解析失败先找"历史已缓存音质"兜底（`:173-191`），离线且无缓存才报错；
  - 未指定音质时并发请求候选音质取最快成功者（`:83-123`），实际音质决定最终 cacheKey。
- 音质选择 `core/music/utils.ts:240-288`：自定义源直接信任脚本声明的 `qualityList`；内置源按设置档位向下找到 `_qualitys` 可用的档；单歌临时音质覆盖（`setTempPlayQuality`，`:20`）优先，切歌才清空。
- 音源初始化 `core/init/userApi/index.ts:92-191` 把脚本声明的 `musicUrl/lyric/pic` action 映射成 `global.lx.apis`，音质表写 `global.lx.qualityList`；请求有 20s 超时（`:59-65`）。
- `core/music/audioMode.ts:36-44`：仅 `atmos/atmos_plus` 且用户允许时开硬件 offload，其余走 PCM（均衡器可用），并用 Promise 链串行化避免乱序。

### 4.4 预取与智能缓存

- `core/init/player/preloadNextMusic.ts:11` 在距结尾 30s 预测下一首，`getNextPlayMusicInfo` 保证预测与实播一致；解析后用 `cacheKey` 判断是否已缓存，未缓存再 HEAD 探活（`:24-53`）。
- `core/cache/smartCache.ts` 是"滑动窗口"预取：`getUpcomingPlayMusicInfos`（`:49`）按稍后播放/随机队列/列表顺序算出未来 N 首；`prefetchOne`（`:98`）复用播放同一条解析链路，再调原生 `TrackPlayerModule.prefetchToCache(url, cacheKey, headers)`；`runWindow`（`:157`）受 `player.cacheAheadCount` 控制，`isSmartCacheBackgroundOnly` 时只后台预取；切歌/改设置时 `invalidatePrefetch` 取消在途任务（`:208-213`）。
- 缓存命中判定、播放器的 `cacheKey`、窗口预取共同构成"边播边存 + 下一首预热"，这也是本分支最核心的播放稳定性改动。

### 4.5 下载、本地歌曲、歌词

- 下载：`core/download/manager.ts`（队列、3 次重试、60s 超时、音质降级提示、下载后大小校验 `:379-400`）+ `core/download/useDownloadFlow.ts`（权限、音质弹窗、进度/失败弹窗、批量一次重试）。
- 本地歌曲：`core/music/local.ts:69-100` 先取本地文件路径，失败再走"同名在线源/文件名拆歌名歌手"换源；`local.ts:138` 解析歌词；封面/元数据走 `utils/localMediaMetadata.ts` 原生模块；下载歌曲走 `core/music/download.ts`。
- 歌词：`plugins/lyric.ts` 用 `lrc-file-parser`，`core/lyric.ts` 把逐行播放同步给桌面歌词、蓝牙歌词（`updateNowPlayingTitles`）；`core/init/player/lyric.ts:58-63` 把 app 事件接到歌词播放/暂停/切歌。

## 5. 无障碍相关基础设施

只列代码中真实存在的：

- **读屏状态缓存** `src/utils/a11y.ts:1-20`：启动时 `AccessibilityInfo.isScreenReaderEnabled()` 查询一次并监听 `screenReaderChanged`，供列表组件同步取初值，避免先渲染 FlatList 再切换造成二次挂载。
- **列表组件切换** `components/OnlineList/List.tsx:21-23`、`:86`：读屏开启时用 `RecyclerListView`（cell 回收、重渲染少），否则 FlatList；并监听读屏状态变化（`:419-423`）。
- **主动播报** `AccessibilityInfo.announceForAccessibility`：加载更多（`OnlineList/List.tsx:443`）、在线列表动作（`OnlineList/index.tsx:112`）、首页切页（`Home/Vertical/Main.tsx:236`）、歌曲加载/失败（`Home/Views/Leaderboard/MusicList.tsx:35,47`）、跳转过渡（`JumpingScreen/index.tsx:54,83,109`）、音质切换（`QualitySelectPopup.tsx:118`）、进度条调节（`common/Slider.tsx:40`）。
- **页面/子页无障碍可见性**：`importantForAccessibility` 在首页 `PagerView`（`Main.tsx:291-306`）、播放详情 `PagerView`（`PlayDetail/Vertical/index.tsx:81-88`）、抽屉菜单（`DrawerNav.tsx:81-102`）等用于隐藏非当前页/装饰文本；`accessibilityViewIsModal` 用于弹窗（`common/Modal.tsx:101-102`）。
- **弹窗过渡期的焦点保护**：`Modal` 提供 `setAccessibilityHidden`（`common/Modal.tsx:81-83`），`Popup` 透传（`common/Popup.tsx:91-98`）；播放设置弹窗关闭/原地跳转时先对读屏隐藏内容（`PlayDetail/components/SettingPopup/index.tsx:36-60`），避免 TalkBack 把焦点送回已关闭弹窗标题。
- **状态栏高度兜底**：`common/SizeView.tsx:8-14`、`:30-32` 测出状态栏高度写 `commonState`；播放详情头部在高度为 0 时用原生 `StatusBar.currentHeight` 兜底（`PlayDetail/Vertical/components/Header.tsx:38-44`、`:55`），并写 `appLog('playDetail:header:mount')`。
- **标签与角色**：101 个 `.tsx` 文件使用 `accessibilityLabel`/`accessibilityRole`（如 `PlayerBar/components/ControlBtn.tsx:24-49`、`DrawerNav.tsx` 菜单项、列表项"更多"按钮 `OnlineList/ListItem.tsx:164`）。
- **字号缩放**：`common/Text.tsx:32-53` 的 `size` 经 `setSpText`（`utils/pixelRatio.ts:53-55`）乘 `global.lx.fontSize`，并除以系统 `fontScale`；设置里的字号调节即改这个全局值。
- 说明：代码里没有自定义的焦点管理栈、朗读事件广播总线或无障碍手势工具；焦点顺序主要依赖 RN 原生树 + `importantForAccessibility`、`accessibilityViewIsModal` 与上述播报。

## 6. 组件层（src/components）

- **页面骨架** `PageContent.tsx:18-79`：统一背景、动态封面模糊背景、`SizeView` 状态栏测量，几乎所有屏幕外层都用它。
- **播放栏** `player/PlayerBar/index.tsx:15-40`：封面 + 标题 + 播放信息 + 控制按钮，键盘弹出且开启自动隐藏时整体隐去；子组件 `Pic/Title/PlayInfo/ControlBtn`。进度条 `player/Progress.tsx` 与 `ProgressBar.tsx`。
- **在线列表** `OnlineList/`：`index.tsx` 负责数据、菜单、多选、下载流程；`List.tsx` 负责滚动/分页/读屏；`ListItem.tsx` 是行渲染（deps 比较、封面懒加载）；`listAction.ts` 播放/加列表等动作。
- **基础组件** `common/`：`Text`、`Icon`、`Button`、`Input`、`Slider`、`CheckBox`、`Loading`、`Menu`、`Dialog`、`Popup`、`Modal`、`ConfirmAlert`、`DrawerLayoutFixed`、`Image/ImageBackground`、`StatusBar`、`Toast`（旧版遗留，实际提示多走 `utils/tools.ts` 的 `toast/tipDialog/confirmDialog`）。
- **领域弹窗**：`DownloadQualityModal`（音质列表，自定义源显示母带/全景声，部分场景显示文件大小）、`DownloadProgressModal`、`DownloadFailedModal`、`MusicAddModal` / `MusicMultiAddModal`（加入列表）、`MetadataEditModal`（本地歌曲标签/封面编辑）、`RangeSelectModal`、`TimeoutExitEditModal`、`SourceSelector`（音源选择）。
- **主题**：`store/theme/state.ts` 维护主题 token（`c-primary`、`c-font`、`c-content-background` 等），`ThemeProvider` 通过 context 下发，组件统一用 `useTheme()`（`store/theme/hook.ts:38`）；主题实现与背景图在 `src/theme/themes/`。

## 7. 维护提示

- 播放链路文件大且注释多：`core/player/player.ts`（683 行）、`core/download/manager.ts`（638 行）、`navigation/navigation.ts`（776 行），改动时优先找导出函数入口，别被注释掉的旧 Redux 代码误导。
- `src/store/index.ts`、`src/screens/Home/Views/Download/index.js`、`src/screens/index.ts:9-12` 的注释行都是死代码/预留位，不代表能力存在。
- 新增页面要同时改 `screenNames.ts` 与 `registerScreens.tsx`，并决定是否需要 `setComponentId`（`core/common.ts:76`）参与 `usePageVisible`。
- 与播放稳定性相关的改动（cacheKey、音质、预取、重试）需要同时看 `core/music/online.ts`、`plugins/player/{playList,utils}.ts`、`core/cache/smartCache.ts` 四处，任何一处 cacheKey 不一致都会导致"有缓存却重新下载"。
- 无障碍改动集中在 `utils/a11y.ts`、`components/OnlineList/List.tsx`、各弹窗的 `accessibilityHidden`、`importantForAccessibility` 与 `announceForAccessibility`；改完需真机 TalkBack 复测。
