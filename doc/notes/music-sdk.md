# 音源体系（musicSdk + 自定义源）走读笔记

> 仓库：`/root/workspace/001`（LX Music 移动版第三方分支，基线 v1.9.2）。
> 本文只陈述代码/文件事实，推断处标注「推断」。行号取自 2026-12-10 的 main（HEAD bcb2ae2）。

## 0. 先给结论

- 内置的 5 个平台源（kw/kg/tx/wy/mg）在本仓库里**只提供元数据**：搜索、歌单、榜单、歌词、封面、评论，全部直连平台官方接口。播放取链统一走 `apis(source)`，而 `api-source-info.ts` 是**空数组**（`src/utils/musicSdk/api-source-info.ts:1-15`），`api-source.js` 里的内置 API 列表也全部被注释（`src/utils/musicSdk/api-source.js:19-35`），因此取链会抛 `Api is not found`（`api-source.js:47-54`）。
- 结论：**本分支能否播放完全取决于已导入并激活的自定义源**；默认设置 `common.apiSource` 为空串（`src/config/defaultSetting.ts:5`），新装/清数据后在线播放不可用，搜索仍可用。设置页的源列表只来自 `apiSourceInfo`（`Source.tsx:10-22`），该数组为空，所以页面只列出自定义源，没有"内置源"可选。
- 自定义源在安卓侧跑在独立的 `HandlerThread` 里，引擎是 QuickJS（`android/app/src/main/java/cn/toside/music/mobile/userApi/JavaScriptThread.java:15-45`、`QuickJS.java:26-40`），App 只做事件桥接与超时。
- 分支把"自定义源可声明的音质"放开到 master/atmos（`android/app/src/main/assets/script/user-api-preload.js:153-171`），并重写了切音质流程（暂停→换源→恢复，`QualitySelectPopup.tsx:107-163`）。
- kg/mg 搜索在分支里加了"按歌名+歌手合并重复项"，mg 还按 tags 播放档位算热度（提交 2803b87 / 65c42dc / 7be2388）。
- 仓库外的 `lx-src/xinglan-fast.js`（雨欣 4.0.3）与 `/sdcard/Download/DSH-Go/lx-sources/all/juhe-local.js` **字节完全相同**（md5 `824bf4c2ec9a663bfa9d656cb32732c3`），后者是部署副本；`lx-serve.py` 只是把这个目录以 no-store 方式暴露在 `127.0.0.1:8899`。

## 1. 目录结构与平台职责

平台注册表在 `src/utils/musicSdk/index.js:12-45`：kw=酷我、kg=酷狗、tx=QQ、wy=网易、mg=咪咕；bd（百度）被注释（`index.js:6`、`34-37`），不参与初始化和搜索。`init()` 会依次调用各平台的 `init`（多数平台没有），`supportQuality` 从 api-source 导出（`index.js:51-58`）。

各平台目录职责（同一套命名，按平台裁剪）：

| 文件 | 职责 |
| --- | --- |
| `index.js` | 平台出口：聚合下面各模块，暴露 `getMusicUrl/getLyric/getPic/getMusicDetailPageUrl`（kg `index.js:26-39`、kw `71-104`、tx `26-39`、wy `26-39`、mg `26-34`） |
| `musicSearch.js` | 单曲搜索 + 结果标准化（types/_types/interval/songmid） |
| `songList.js` | 歌单/专辑列表详情、分享链解析 |
| `leaderboard.js` | 排行榜列表与榜单歌曲 |
| `lyric.js` | 歌词（含 LRC/KRC/QRC 解码，tx 有 `qrcDecode.js`、kw 有 `decodeLyric.js`） |
| `pic.js` / `musicInfo.js` / `musicDetail.js` | 封面与详情补全（kg/mg 用 `musicInfo.js`，wy 用 `musicDetail.js`，tx 的 `musicInfo.js` 是默认导出函数） |
| `comment.js` / `hotSearch.js` / `tipSearch.js` | 评论、热搜、搜索联想（五个平台都有 `tipSearch.js`，但只有 kw 在 `index.js:2` 里真正引入，其余被注释） |
| `album*.js` / `singer*.js` | 专辑、歌手详情与搜索 |
| `temp/`、`vendors/`、`utils/` | 旧版/实验实现（kg `temp/musicSearch-new.js`、`songList-new.js`，mg `temp/leaderboard-old.js`）、第三方签名（kg `vendors/infSign.min.js`）、加密与咪咕 MRC（tx/wy `utils/crypto.js`、mg `utils/mrc.js`） |

公共设施：
- `index.js` 还实现**换源搜索**：`searchMusic` 并发搜所有其他源（`src/utils/musicSdk/index.js:106-117`），`findMusic` 用歌名/歌手/时长/版本词做强匹配并排序（`119-223`），统一由 `collectSearchResults` 做 2.5s 预算（`80-104`）。
- `utils.js` 定义音质常量、`extendQualityTypes`（补高品质）与 `getMusicType`（已无调用点，死代码）；`options.js` 是请求头/超时（`options.js:3-9`）；`versionChars.ts` 是版本标记词（伴奏/remix 等，用于换源匹配）。
- `api-source.js` 是"取链接口"的分发层：`apiSource` 以 `user_api` 开头时用 `global.lx.apis`，否则查内置 API 表（`api-source.js:47-54`）。

## 2. 搜索与去重排序（本分支改动）

### 2.1 搜索入口与缓存

- 搜索页签来自 `music.sources`，自动生成 kw/kg/tx/wy/mg + `all`（`src/store/search/music/state.ts:42-55`）。
- 单源/聚合搜索统一在 `src/core/search/music.ts`：
  - 结果短缓存：key 为 `源__页__关键词`，TTL 5 分钟、LRU 上限 60（`music.ts:24-53`），命中时直接 `setListInfo` 并打 `search:cache-hit`（`89-95`、`127-132`）。
  - 聚合模式每个源 3.5s 预算（`AGG_SOURCE_TIMEOUT`，`music.ts:23`；`withSourceBudget` `57-76`），已返回的源流式渲染（`105-111`）。
  - 单源并发去重：同一 `源+页+词` 的在途请求复用，避免连点触发限流（`music.ts:79-80`、`133-147`）。
  - 进搜索页预热 6 个源主机（`src/utils/searchWarmup.ts:5-14`、`Search/index.tsx:38`）。
- 跨源展示层只按 `id` 去重（`deduplicationList`，`src/utils/index.ts:163-170`），再按相似度排序（`store/search/music/action.ts:19-47`）；因此"同名不同源"不会被合并。

### 2.2 酷狗（kg）去重

- 接口仍是 `songsearch.kugou.com/song_search_v2`（`kg/musicSearch.js:11`），失败按 300ms×n 延迟重试，最多 3 次（`102-132`）。
- 分支改动（提交 2803b87）：先按 `Audioid+FileHash` 去重，再按 `歌名|歌手`（小写）合并；合并时把后者独有的音质档位补进第一条的 `types/_types`，补 `hash`，但**保留第一条**（注释说明酷狗返回顺序本身即热度）（`kg/musicSearch.js:68-101`）。
- 派生事实：合并后的条目音质列表可能跨多个 hash（不同 hash 的 320k/无损会拼在一起），后续取链依赖 `hash` 字段需谨慎（`filterData` 只写 `_types` 里的 hash，`14-48`）。

### 2.3 咪咕（mg）去重与热度排序

- 双接口并发竞速：v3（`jadeite.migu.cn`，字段全/含时长，常 5–15s）与 MIGUM2.0（`app.c.nf.migu.cn`，约 0.6s，无时长），各 4s 超时，先成功者胜（`mg/musicSearch.js:150-207`）；M2 结果会被 `normalizeM2Body` 成 v3 结构，但 `duration: 0`、无 tags（`19-48`、`40-41`）。
- 去重（提交 65c42dc）：先按 `copyrightId` 去重，再按 `歌名|歌手` 合并 copyrightId，合并时同样把缺失音质补进第一条（`mg/musicSearch.js:294-312`）。
- 热度（提交 7be2388）：`tags` 里匹配 `/播放([\d.]+)([wW万]|亿)/`：
  - `亿` ×10000；含「累积」取 `max(score, n)`，否则取 `max(score, n/1000)`（`212-226`）。
  - 写入 `_hotScore`（`290`），最后按 `_hotScore` 降序、同分按原顺序稳定排序（先记 `_order`，`313-315`）；无 tags 的条目得 0 分排后。M2 兜底路径没有 tags，全部 0 分，顺序即原顺序。

## 3. 音质档位模型

### 3.1 枚举与顺序

- 全局枚举：`128k|320k|flac|flac24bit|192k|ape|wav|64k|32k|hires|master|atmos|atmos_plus`（`src/types/common.d.ts:6`）；`QualityList = Partial<Record<Source, Quality[]>>`（同文件 `7`）。
- 播放详情弹窗顺序：`master, atmos_plus, atmos, flac24bit, hires, flac, ape, wav, 320k, 192k, 128k, 64k, 32k`（`QualitySelectPopup.tsx:30-33`）；中文标签 flac24bit=24bit、hires=Hi-Res、atmos=全景声、atmos_plus=杜比全景声、master=母带（`16-28`）。
- 设置页可选档位 `TRY_QUALITYS_LIST`（`core/music/utils.ts:238`），与 `QUALITYS`（`musicSdk/utils.js:10`，缺 `hires`）不一致；后者只被死函数 `getMusicType` 使用（`utils.js:33-42`）。
- 下载弹窗另有一套顺序与"可用档位"判定（`DownloadQualityModal/index.tsx:32`、`80-107`）。

### 3.2 各平台映射（搜索/详情里的 types 与 size）

| 平台 | 平台侧字段 → App 音质 | 依据 |
| --- | --- | --- |
| kw | `N_MINFO` 的 4000→flac24bit、10000→hires、11000→atmos、12000→master、2000→flac、320→320k、128→128k | `kw/musicSearch.js:43-91` |
| kg | `FileSize/FileHash`→128k、`HQFileSize`→320k、`SQFileSize`→flac、`ResFileSize`→flac24bit（详情接口用 `filesize*`/`hash*`） | `kg/musicSearch.js:14-48`、`kg/musicInfo.js:48-81` |
| tx | `size_128mp3/320mp3/flac`→128k/320k/flac，`size_hires`→flac24bit | `tx/musicSearch.js:78-104`、`tx/musicInfo.js:40-70` |
| wy | `maxBrLevel == 'hires'`→flac24bit；`maxbr` 999000→flac、320000→320k、128000→128k | `wy/musicSearch.js:50-78`、`wy/musicDetail.js:19-50` |
| mg | `formatType` PQ/HQ/SQ/ZQ24（详情里 ZQ）→128k/320k/flac/flac24bit | `mg/musicSearch.js:233-267`、`mg/musicInfo.js:32-64` |
| 自定义源 | 脚本声明即上限，preload 把支持表放开到 128k…master（不裁剪） | `user-api-preload.js:153-171` |

补充：`extendQualityTypes` 会把源 `qualityList` 里有、但歌曲 `_qualitys` 缺的高品质补进去（跳过 128k/192k/320k），保证 UI 与取链能选到母带/全景声（`musicSdk/utils.js:17-31`）。

### 3.3 回退链

- 选档：`getPlayQuality`（`core/music/utils.ts:240-288`）——自定义源直接信任脚本声明（245-253）；单歌临时音质优先（255-268）；首选档不可用则从设置档向下逐档（277-282）；完全不在列表时从最高向下（283-286）；全不可用回 128k。
- 播放取链：`getMusicUrl`（`core/music/online.ts:126-233`）——先磁盘 URL 缓存/整段缓存命中（`online.ts:141-172`）；未指定音质时并发请求"目标档+降级链"（`51-123`）；失败按磁盘旧链接兜底（`173-233`）。
- 换源：单源失败后 `findMusic` 找其他源并并发取链，首个成功者用（`core/music/utils.ts:290-358`）；`handleGetOnlineMusicUrl` 失败且允许换源时走 `getOtherSource`（`utils.ts:386-404`）。

### 3.4 手动切换音质的 App 流程

实现在 `src/screens/PlayDetail/components/SettingPopup/settings/QualitySelectPopup.tsx`：

1. 打开弹窗时后台把所有 `_qualitys` 可用档位各请求一次 URL 预热（`show()`，`61-70`），列表来自 `_qualitys` + 自定义源声明（`loadQualities`，`74-105`）。
2. 点档位后关闭列表弹窗，打开"正在切换音质"弹窗并 `AccessibilityInfo.announce` 播报（`107-119`）。
3. 从目标档向下组链（`order.slice(indexOf(q))`，`121-135`），逐档 `getMusicUrl`（先缓存、再 `isRefresh: true` 强刷），拿到有效 URL 即停。
4. 取不到 URL：清临时音质 + toast「切换音质失败：未获取到有效链接」（`136-142`）。
5. 成功：`setPause()`（确保播放器真正换源）→ `setTempPlayQuality(actual, id)` → `applyAudioModeForQuality(actual)` → `setResource(musicInfo, url, cacheKey, startPos)` → 1s 后 `setPlay()`（`144-155`）。
6. 临时音质只在切到别的歌时清除（`core/music/utils.ts:16-33`），避免重建资源被当成换歌而回退标签。
7. atmos/atmos_plus 需要用户开启 offload 开关才走硬件直通，否则 PCM 下混（`core/music/audioMode.ts:7-41`）。

## 4. 自定义源（userApi）机制

### 4.1 脚本接口约定

由 App 资源里的 preload 定义（`android/app/src/main/assets/script/user-api-preload.js`），脚本 `globalThis.lx` 提供：

- 版本/环境：`lx.version='2.0.0'`、`env='mobile'`（`525-526`）；`EVENT_NAMES = {request, inited, updateAlert}`（`143-147`）。
- 初始化：`send(EVENT_NAMES.inited, { sources })`，每个源 `{name, type:'music', actions, qualitys}`，只认 `kw/kg/tx/wy/mg` 与 `local`（`152`），actions 只放行 `musicUrl`（local 额外 `lyric/pic`），qualitys 与内置支持表求交集（`163-171`、`320-341`）。
- 取链：`on(EVENT_NAMES.request, ({source, action, info}) => Promise)`；`musicUrl` 返回值必须是 `http(s)` 字符串且 ≤2048 字符，`lyric` 必须 `{lyric,...}` 且长度受限，`pic` 同 URL 校验（`246-300`）。
- 其他：仅 `setTimeout/clearTimeout`（`529-530`，无 setInterval），`eval` 与 `Function` 构造被禁用（`547-560`），全局对象冻结（`593`），`lx.utils` 提供 md5/aes/rsa/buffer（`353-447`），`currentScriptInfo.rawScript` 可读脚本原文（`517-524`）。
- 脚本可用 `send(EVENT_NAMES.updateAlert,{log,updateUrl})` 弹更新提示，App 侧确认后打开 URL（`204-225`）。

### 4.2 加载与执行

- JS 侧 `loadScript` 通过 `NativeModules.UserApiModule`/TurboModule 调原生（`src/utils/nativeModules/userApi.ts:4-25`），首次取脚本内容来自持久化（`core/userApi.ts:8-24`）。
- 原生：`UserApiModule.loadScript` 每次先 `destroy()` 旧实例，再新建 `JavaScriptThread`（HandlerThread）并投递 INIT（`UserApiModule.java:48-70`）；线程内首次消息创建 QuickJS 并 `evaluate` 脚本，失败则回传 `INIT_FAILED`（`JavaScriptThread.java:29-67`）；引擎依赖 `wang.harlon.quickjs:wrapper-android:3.2.3`（`android/app/build.gradle:217`）。
- 脚本发起的网络请求：`lx.request` → 原生 action `request` → JS 用 RN `fetch` + AbortController（默认 13s、10MB 上限）执行（`src/core/init/userApi/request.js:81-136`）；App 侧另有 20s 超时并在 `apiSourceUpdated` 时 reject（`core/init/userApi/index.ts:46-73`）。
- 初始化回执：`handleStateChange` 把源/actions/qualitys 注册成 `global.lx.apis`、`global.lx.qualityList`，再广播 `apiSourceUpdated`（`core/init/userApi/index.ts:83-203`）；失败弹 `tipDialog`（`193-201`）。

### 4.3 错误与日志

- 脚本 `console.*` 以 action `log` 回传，写入 `userapi:script`，并按 info/warn/error 落 App 日志（`core/init/userApi/index.ts:246-262`）。
- 关键节点都带 `userapi:` 前缀：`loadScript`、`init`、`request`、`timeout`、`response`、`fetch ok/fail`、`play url`、`smartcache *`（`src/utils/userApiLog.ts:1-6`；`core/player/player.ts:146-151`；`userApi.ts`、`cache/smartCache.ts`）。
- 开关「记录自定义源日志」（`setting_other_log_user_api_log`，`src/lang/zh-cn.json:411`）控制 `global.lx.isEnableUserApiLog`，只影响脚本 log 是否进 App 日志（`core/userApi.ts:54-82`、`Log.tsx:70-88`）。
- 全量诊断日志写到 `/sdcard/lx-app.log`（4MB 轮转、脱敏、大字段只记长度），默认关闭（`src/utils/appLog.ts:1-57`）。

### 4.4 导入方式

- 本地：`ChoosePath` 过滤 `.js`（`constant.ts:115` 的 `USER_API_SOURCE_FILE_EXT_RXP`；`ScriptImportExport.tsx:40-53`），先检查文件大小 ≤50MB 再读（`UserApiEditModal/action.ts:7-26`）。
- 在线：输入 URL → `httpFetch` 取文本 → 超 9MB 拒绝 → 走同一个导入函数（`ScriptImportOnline.tsx:82-105`）；本地 HTTP 服务就是为这个入口服务的（见第 5 节）。
- 落库：必须有 `/* ... */` 文件头，从中解析 `@name/@version/@description/@author/@homepage`（缺失字段留空、按长度截断），生成 `user_api_<rand>_<ts>` id 并分两条存储（`src/utils/data.ts:598-644`）；最多 20 个源（`ImportBtn.tsx:34-37`）。
- 分支修复：下拉菜单与导入弹窗都是 Modal，改成菜单收起后 260ms 再弹，避免弹窗被吞/退回设置页（`ImportBtn.tsx:44-49`，提交 08b2417）。
- 删除/切换：`removeUserApi`、`setApiSource`（`core/apiSource.ts:17-55`），切回内置源会 `destroyUserApi` 并清空 `qualityList`（`21-33`）。

### 4.5 常见故障现象（代码可解释的部分）

| 现象 | 代码层原因 |
| --- | --- |
| 导入提示「无效的自定义源文件」 | 脚本开头没有 `/* ... */` 注释块，`addUserApi` 直接抛错（`data.ts:626-627`） |
| 选中后一直"初始化中"或失败 | 脚本没发 `inited`、抛异常或超时；失败会弹 `tipDialog`（`init/userApi/index.ts:193-201`） |
| 搜索有结果但所有歌不能播 | 当前 `apiSource` 非自定义源或脚本未声明该 source，`qualityList` 为空 → `assertApiSupport` 为 false、`apis()` 抛 `Api is not found`（`tools.ts:141-143`、`api-source.js:47-54`） |
| 部分歌"获取链接失败"、换源也失败 | 脚本后端 401/403/429、域名停用、单后端 4–10s 超时或 12s/15s 总预算耗尽；错误文案经 `response` 透传（`init/userApi/index.ts:74-125`，脚本内错误见第 6 节） |
| 选了母带/全景声实际放 320k | 脚本内部按档降级并返回真实 type，App 以返回值为准（`init/userApi/index.ts:115-120`）；或歌曲 `_qualitys` 缺该档（`getPlayQuality`，`utils.ts:240-288`） |
| 切音质弹"正在切换音质"后失败 | 逐档都拿不到 URL，清临时音质并 toast（`QualitySelectPopup.tsx:136-142`） |
| 日志里没有自定义源内容 | 未开启「记录自定义源日志」/「诊断日志」（`Log.tsx:70-88`） |

## 5. 仓库外音源文件与本地 HTTP 服务

- `/root/workspace/lx-src/xinglan-fast.js` 头部：`@name 雨欣`、`@version 4.0.3`（文件 `1-7` 行），92,277 字节，md5 `824bf4c2ec9a663bfa9d656cb32732c3`。
- `/sdcard/Download/DSH-Go/lx-sources/all/juhe-local.js` 与它 md5 相同、`diff` 为空 → **同一份文件的部署副本，只是改名为"juhe-local"**（聚合风格命名，便于在 App 列表里识别）。改源流程应是：改 `lx-src/xinglan-fast.js` → 覆盖到 `all/juhe-local.js` → 在 App 里重新在线导入。
- 仓库内 `sources/xinglan-4.0.2-fast.js` 是上一代「星澜聚合音源 (StellarWave) v4.0.2-fast」（文件 `1-8` 行），md5 与 `lx-src/xinglan-4.0.2.js`（非 fast）不同；`sources/` 整个目录被 `.gitignore:78` 忽略（提交 7febdda 把音源移出版本库），当前两份脚本只是本地残留，不随仓库分发。
- `/root/workspace/lx-serve.py`（12 行）：`os.chdir('/sdcard/Download/DSH-Go/lx-sources/all')`（`2`），给所有响应加 `Cache-Control: no-store/no-cache/must-revalidate/max-age=0`、`Pragma: no-cache`、`Expires: 0`（`4-8`），关闭访问日志（`9`），监听 `127.0.0.1:8899`（`11-12`）。
  - 用途：把 sdcard 的音源目录变成可在线导入的 URL，例如 `http://127.0.0.1:8899/juhe-local.js?v=<时间戳>`（见 `doc/HANDOFF.md` 的"本地音源"节）。加时间戳是绕开 WebView/HTTP 缓存的常规做法（`no-store` 已在服务端兜底）。
  - 用法：`python3 /root/workspace/lx-serve.py`，保持前台运行；只监听回环，必须与 App 同设备。本次任务只读源码，未启动服务（与约束一致）。
- `lx-sources` 目录结构：`all/` 29 个 js（含多版本 xinghai、helloworld、hyw、杰翔、墨澜、聚合等 + `juhe-local.js`）、`picked/` 4 个（helloworld、molan-2.3.8、qingliang、xinglan-4.0.2）、`megasource.js`、`stellarwave.js`。`lx-serve.py` 只 serve `all/`，所以新脚本必须放 `all/` 才能被导入。

## 6. 实际数据源与"容易失效"清单

### 6.1 内置源（搜索/元数据）——全部直连平台，无中转

| 源 | 主要接口 | 依据 |
| --- | --- | --- |
| kw | `search.kuwo.cn/r.s`（搜索）、`www.kuwo.cn/api/www/*`（详情/专辑） | `kw/musicSearch.js:18`、`kw/album.js:65` |
| kg | `songsearch.kugou.com/song_search_v2`、`msearch.kugou.com`、`mobilecdnbj.kugou.com`、`gateway.kugou.com` | `kg/musicSearch.js:11`、`kg/leaderboard.js:67-78`、`kg/musicInfo.js:25` |
| tx | `u.y.qq.com/cgi-bin/musicu.fcg`，失败兜底 `c.y.qq.com/soso/fcgi-bin/client_search_cp` | `tx/musicSearch.js:139-163` |
| wy | `interface.music.163.com/eapi/batch`（eapi），`music.163.com` weapi | `wy/utils/index.js:4-24`、`wy/musicInfo.js:6` |
| mg | `jadeite.migu.cn/.../v3/searchAll` 与 `app.c.nf.migu.cn/MIGUM2.0/...` 双接口竞速 | `mg/musicSearch.js:154-184` |

- 这些只负责列表/歌词/封面；**没有任何内置播放取链实现**（见结论），所以"内置源"本身不会去请求第三方中转。
- 易失效点都是平台反爬：kw 搜索依赖固定 query 参数（`kw/musicSearch.js:18`）；kg 部分接口要签名与 `with_res_tag`；tx musicu 字段/签名变化时靠 legacy soso 兜底（`tx/musicSearch.js:139-163`）；wy eapi 用硬编码 Cookie/deviceId，并有 `directRequest` 直连兜底（`wy/utils/index.js:4-33`）；mg v3 常挂起、靠 M2 兜底但缺时长/tags（`mg/musicSearch.js:32-48`、`280-281`）。失败时搜索页表现为空列表/错误态，可重试。

### 6.2 自定义源（雨欣 4.0.3）——播放链 100% 依赖第三方中转

脚本把每个平台做成"后端池 + 对冲"，池定义位置：QQ `869` 起、网易 `1065` 起、酷我 `1165` 起、酷狗 `1282` 起、咪咕 `1393` 起、汽水 `1448` 起；额外公共接口 `1646` 起；星海 v3.2.23 令牌后端 `1552-1644`。

- 当前实际会被请求的（脚本里未拉黑的）：`api.vkeys.cn`（落月 QQ，双线路）、`103.79.184.97`（HYWmusic，带 key，`275-276` 与 `300-340`）、`yy.kxwa.top`（星海令牌 + 汽水两线路）、`tang.api.s01s.cn`（QQ，无 key，`1696-1714`）、`api.qijieya.cn`（网易 meting，`1716-1720`）、`oiapi.net`（咪咕溯音，`1681-1697`）、`interface3.music.163.com`（网易官方 eapi，脚本内混淆）、`music.migu.cn`/`app.c.nf.migu.cn`（咪咕官方）、`mobi.kuwo.cn`（酷我官方）。
- **脚本自己列入死域名黑名单**（`DEAD_HOST_RE`，`102-104`，命中即 0 等待失败，`109-112`）：`api.ygking.cn`、`api.liuyunidc.cn`、`api.317ak.cn`、`ffapi.cn`、`music.gdstudio.xyz`、`music.nxinxz.com`、`musicserver.haitangw.cc`、`qt.haitangw.net`、`music-dl.sayqz.com`、`source.shiqianjiang.cn`、`c.wwwweb.top`、`yy.zddyr.top`、`175.27.166.236`、`api.xinghai.com`、`api.bileizhen.top`。注意「云记(海堂)」的两台主机都在黑名单里（`HTS_API_HOSTS`，`595-598`），对应后端实际是快速失败。
- 抗失效机制（脚本事实，不是 App 侧）：
  - 后端冷却：网络类失败后 10 分钟内跳过该后端（`BACKEND_COOLDOWN`，`372`、`1826`）；
  - URL 缓存关闭（`CACHE_TTL=0`，`371`），避免缓存到错误页/伪链接；
  - 限流 16 次/秒、等待上限 2.5s（`375-377`、`1498-1515`）；
  - 对冲：首后端失败 40ms 后补位、最多 12 路并发，先到先用（`resolveFromBackends`，`1768-1832`）；
  - 假链接/有损冒充无损校验（`1862-1864`、`1917-1934`），拒绝占位 URL 与 `q/quality/level=320k` 之类的假无损；
  - 多档降级 + 总预算：普通 12s、长音频 15s，超过 5s 跳过更高无损档（`1882-1945`）。
  - 脚本用 `_u()` 把接口域名按字符 +5 混淆（`17`、如 `1033` 行），并支持文件头 `@tx_cookie/@wy_cookie` 注入会员 Cookie（`24-44`）。
- 另一个接口不匹配：脚本声明并 `send` 了 `qs`（汽水，`MUSIC_QUALITY` 与 `SOURCE_NAMES` 里都有），但 App 的 preload 白名单是 `kw/kg/tx/wy/mg/local`（`user-api-preload.js:152`），`supportQualitys` 也没有 `qs`（`153-163`）→ **qs 在 App 端会被静默丢弃，无法选用**（脚本自带的 `qs` 后端池只能等 App 补白名单）。
- 结论：**在线播放的可用性等于"这些第三方中转今天的可用性"**；任一后端停服/限流/要 key，表现就是"获取链接失败/换源失败/一直获取链接中"。排查顺序：`lx-app.log` 里 `userapi:play url`、`quality:switch:*`、`userapi:request/response`，再对照脚本 `DEAD_HOST_RE` 与 `console` 输出的后端名。

## 7. 读代码时的注意点（避免误判）

1. `musicSdk.supportQuality` 由空的 `apiSourceInfo` 生成，所以内置源模式下 `global.lx.qualityList` 恒为 `{}`；看到"搜索正常但 `assertApiSupport` false"不是 bug，而是设计取舍。
2. `getMusicType`、`TRY_QUALITYS_LIST` 之外还有多套音质顺序（弹窗/下载/脚本），改音质逻辑时要对齐，否则会出现"列表有、选中却降级"。
3. mg 的 `filterData` 同时承担去重、热度排序与 `_order` 清理（`294-315`），新增逻辑不要破坏"稳定排序 + 删除临时字段"。
4. 自定义源的 `_qualitys` 由脚本声明驱动，App 用 `extendQualityTypes` 补齐；不要假设 `_qualitys` 一定来自平台接口。
