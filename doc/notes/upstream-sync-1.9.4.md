# 上游同步说明 · 1.9.2 → 1.9.4（2026-12-10）

> 目标：把本分支（`vivo1928/001`）从上游 **v1.9.2** 同步到上游最新 **v1.9.4**（2026-11-29 发布）。
> 依据：GitHub compare `v1.9.2...v1.9.4`（11 个提交 / 13 个文件）+ 上游 v1.9.4 源码包逐文件比对。
> 结果：**9 项变更，其中 6 项移植、1 项已自带、1 项有意外带结论、1 项不适用**；离线测试 66/66 通过。

## 1. 上游 1.9.3 / 1.9.4 到底改了什么

| 提交 | 上游说明 | 改动文件 | 本分支状态 |
|---|---|---|---|
| `e9ae9146` | 更新迁移设置逻辑，重命名迁移函数并修复音频卸载设置的处理 | `src/config/migrateSetting.ts`、`setting.ts` | 需移植（已适配） |
| `a9e769fb` | 修复歌词时间标签解析错误，lrc-file-parser → 2.5.0 | `LyricPlayer.java`、`package.json` | **同 bug 存在**，已移植 |
| `514be98f` | 修复处理子项时的唯一标识生成错误 | `src/utils/musicSdk/kg/musicSearch.js`（`item.` → `childItem.`） | **无此 bug**（本分支重写过去重） |
| `dfa893e7` | 修复 wy 歌单无法加载 | `src/utils/musicSdk/wy/songList.js` | **同 bug 存在**，已移植 |
| `1847bd04` | 修复获取在线歌词信息时的类型处理问题 | `src/core/music/utils.ts`（去掉 `as any`） | 已移植 |
| `5e349763` | eapiRequest 支持 cookie 参数、优化请求头 | `src/utils/musicSdk/wy/utils/index.js` | **同 bug 存在**，已移植 |
| `d0e74cfa` | 修复音频卸载在启动后被置为关闭（#1225） | `src/config/defaultSetting.ts`（version 2.1 → 2.2） | 已移植版本推进，**不采纳强制关闭**（见 §3） |
| 版本提交 | 1.9.3、1.9.4 发布 | `package.json`（1.9.4 / versionCode 81）、CHANGELOG、publish | 已同步版本与日志 |

一句话：**上游两次发版没有新功能，全是 6 个线上问题的修复**（歌词时间标签、wy 歌单、eapi cookie、设置迁移、kg 子项去重、音频卸载被重置）。

## 2. 逐项核查：我们这边有没有同样的问题

### 2.1 歌词时间标签解析错误 → 我们也有（已修）

- 位置：`android/app/src/main/java/cn/toside/music/mobile/lyric/LyricPlayer.java:208`。
- 原逻辑：`if (!isMsTime) msStr = padEnd(msStr, 3, '0')`，对 `[mm:ss.5]` 这类一位小数按 `500ms` 处理。
- 上游改为「一位小数 → `0d0`，两位小数补 `0`」，并同时把 JS 侧 `lrc-file-parser` 从 2.4.2 升到 2.5.0（该库自身也修了时间标签）。
- 本分支移植：Java 同步上述改动；`package.json` 依赖改 `^2.5.0`。`package-lock.json` 里实际已解析为 2.5.0（`^2.4.2` 时被新装到的），本次只同步了根依赖声明，锁文件无需换包。

### 2.2 wy 歌单无法加载 → 我们也有（已修）

- 我们仍在使用 `https://music.163.com/api/linux/forward` + `linuxapi()`（上游 v1.9.2 的写法），该转发接口失效后表现为「网易云歌单打不开/一直加载」。
- 上游改为 `eapiRequest('/api/v3/playlist/detail', {...}, this.cookie)`，走 `interface.music.163.com/eapi/batch`。
- 本分支移植：`wy/songList.js` 去掉 `linuxapi` 引用，改走 `eapiRequest`；并把我方 `eapiRequest` 增加可选 `cookie` 参数（`wy/utils/index.js`），同时补 `origin/referer`、`credentials: 'omit'`、`cache: 'default'`。
- 注意：我方 eapiRequest 原本就写死了 PC cookie / `https` 域名（比上游更硬），移植时保留了默认 cookie，仅在传入 `cookie`（导入本人歌单 token 时）才覆盖。

### 2.3 kg 子项唯一标识错误 → 我们没有这个问题

- 上游 bug：子项循环里仍用 `item.Audioid + item.FileHash` 生成 key，导致 `Grp` 子项被错误去重/漏项。
- 本分支在 `2803b87`（12-10）已经重写 `handleResult`：统一 `add(raw)`、按 `raw` 自己算 key 再按「歌名+歌手」合并，**不存在该 bug**，无需改动。
- 顺带确认：重写保留了「保留第一条 + 合并各副本音质」的行为，与上游目的（修复子项漏项）等价。

### 2.4 音频卸载启动后被关闭 → 我们不是同一形态，已按上游语义处理

- 上游过程：1.9.2 只在「旧存储导入」时迁移（新存储用户永远迁移不到）；1.9.3 改成每次启动都迁移，但 2.1 迁移会把 `player.isEnableAudioOffload` 强制设为 false，且迁移后版本号不推进（默认还是 2.1）→ **每次启动都重新关掉**（#1225）；1.9.4 把默认 version 提到 2.2 才修好。
- 我们这边：`src/config/setting.ts` 早已加了「仅当已存版本 < 默认版本才迁移」的守卫（注释里也写了“2.0→2.1 对新存储不可达”的问题），且迁移函数只处理 `version == '2.0'`，所以**不会每次启动重置**。
- 本次处理：
  1. 按上游结构拆成 `migrateOldSetting`（旧存储导入用）+ `migrateSetting`（版本内迁移）；
  2. `defaultSetting.version` 2.1 → **2.2**（与上游一致，保证迁移只跑一次）；
  3. **不采纳**上游 2.1 迁移里的「强制关闭音频卸载」——本分支默认值本来就是 false，且把音频卸载 / Atmos 直通作为可选能力保留给用户；如果照抄，升级后会把用户手动开的 Atmos 静默关掉。
- 代价/风险：如果上游的「关闭」是为了规避某类机型问题，本分支选择保留用户开关；用户开 offload 遇到播放异常时，仍需手动关掉（与之前一致）。
- 相关：`src/core/music/audioMode.ts` 的运行时开关不变。

### 2.5 歌词信息类型处理 → 已移植

- `src/core/music/utils.ts` 两处 `(musicSdk[...].getLyric(...) as any).promise` 去掉 `as any`，与上游一致（纯类型层，运行时不变）。

### 2.6 其余变更 → 不适用/已包含

- `package.json` 的 `react-native-track-player` 换 ref：不适用，本分支用仓库内 `third-party/react-native-track-player`（本地 fork），由 `dependencies-patch.js` 打补丁。
- `publish/version.json`、`publish/changeLog.md`：上游发布物，本分支不使用（检查更新写死上游，属已知问题）。
- 版本号：上游 1.9.4 = versionCode **81**；本分支取 **1.9.4 / versionCode 82**（高于上游，避免之后从上游包降级安装失败；也高于我们此前的 79）。

## 3. 本次改动清单

| 文件 | 改动 |
|---|---|
| `package.json` | version 1.9.2→**1.9.4**；versionCode 79→**82**；`lrc-file-parser` ^2.4.2→**^2.5.0** |
| `package-lock.json` | 根 version→1.9.4；根依赖声明 `lrc-file-parser: ^2.5.0`（锁内 2.5.0 不变） |
| `src/config/defaultSetting.ts` | `version: '2.1'`→**`'2.2'`** |
| `src/config/migrateSetting.ts` | 拆 `migrateOldSetting` / `migrateSetting`；2.0→2.1 推进；不强制关 offload（注释说明） |
| `src/config/setting.ts` | 旧存储导入调用 `migrateOldSetting`；版本内迁移仍走 `migrateSetting` |
| `src/utils/musicSdk/wy/songList.js` | 歌单详情改走 `eapiRequest`，移除失效的 `linuxapi` 转发 |
| `src/utils/musicSdk/wy/utils/index.js` | `eapiRequest(url, data, cookie)`；补 origin / credentials / cache |
| `src/core/music/utils.ts` | 两处去掉 `as any` |
| `android/.../lyric/LyricPlayer.java` | 一位小数毫秒补齐逻辑同步上游 |
| `CHANGELOG.md` | 补 1.9.2 / 1.9.3 / 1.9.4 条目 + 本分支同步说明 |
| `README.md` | 构建号示例 `v1.9.4-<构建号>` |
| `doc/更新文档.md`、`doc/HANDOFF.md`、`doc/项目总览.md` | 版本与待验证清单更新 |

未改：`src/utils/musicSdk/kg/musicSearch.js`（我们已正确）、`audioMode.ts`（保留用户开关）、`dependencies-patch.js`、`third-party/`。

## 4. 验证

- `npm run test:search`：**66/66 通过**（约 6.2 s），含 kg 子项去重回归、parsers 属性测试。
- JS 语法检查（`node --check`）通过：`wy/songList.js`、`wy/utils/index.js`。
- 无法在本机验证的部分（需装机/真机）：
  1. **网易云歌单加载**（需有网络 + 登录态）——建议在 App 里打开一个 wy 歌单复测；
  2. **歌词时间标签**——找一首带 `[mm:ss.x]` 标签的歌词确认不早/不晚；
  3. **音频卸载持久化**——设置里开「启用音频卸载」，杀进程重启后确认仍是开启；
  4. 构建：本机无 JDK/SDK，只能等 CI 出包。

## 5. 后续（上游还没跟进的）

- 上游 master 目前仍是 **1.9.4**（无 1.9.5），下次同步从这里继续。
- 上游 1.9.3 的「禁用音频卸载」如果将来被证实是某类机型的必要规避，需要在本分支单独做「机型/失败时可回退」而不是全局禁用。
- 本仓库浅克隆 + 无上游历史，后续同步建议沿用本次方式：compare API 拿文件清单 → 下载 tarball 逐文件比对 → 逐项适配，避免直接 merge。
