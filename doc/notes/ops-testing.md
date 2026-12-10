# 构建、发版、测试与交付链路（ops-testing）

> 只读梳理，仓库 `/root/workspace/001`（HEAD `bcb2ae2`，2026-12-10）。所有结论标注 `file:line`；标注「API 实测」的是本次用 GitHub REST 只读查到的线上状态，未推送、未触发 CI、未装包。

## 0. 一句话结论

- **发版是完全自动的**：push `main` → 三条 workflow 同时跑 → `Build Release APK` 打出签名 APK 并建 tag `v1.9.2-<run_number>` + 覆盖固定 `latest`（`.github/workflows/build-release.yml:3-7,93-114`）。
- **构建号只存在于 tag / 文件名里，APK 内部完全一样**：`versionName=1.9.2`、`versionCode=79` 是 `package.json` 的静态值（`package.json:3-4` → `android/app/build.gradle:104-105,124-125`），实测 581/582/600/640/660/668 六个包的 `versionCode` 全是 79、`versionName` 全是 1.9.2 → **「装完看版本号确认装的是哪一版」这条路不可行**。
- **本地（本机 Ubuntu proot）无法出包**：没有 JDK、没有 Android SDK、没有 gradle、没有 `node_modules`；仓库里的本地构建脚本是给 **Termux** 写的（`scripts/termux-build.sh:1,68-72`）。可用的验证手段只有离线测试 `npm run test:search` 和 CI。
- **测试能在这台机器上跑通**：`npm run test:search` 实测 66/66 通过、6.2 s，不需要 `npm ci`（`tests/helpers/loadModule.js:6-11` 有全局 typescript 回落）。
- **CI 不跑测试**：四条 workflow 里没有任何 test 步骤（grep `.github/workflows/` 无匹配），66 个回归用例只靠人工本地执行。

## 1. CI：四条 workflow

### 1.1 触发矩阵

| workflow | 触发 | 产物去向 | 依据 |
|---|---|---|---|
| `Build Release APK` | push `main` + 手动 | GitHub Release（tag `v1.9.2-<run>`）+ 覆盖 `latest` | `build-release.yml:3-7,93-114` |
| `Build Debug APK` | push `main` + 手动 | Actions artifact `app-debug` | `build-debug.yml:3-7,79-83` |
| `Build` | push `main`/`master` + 手动 | Actions artifact（复用上游 action） | `release.yml:3-8,56-59` |
| `Publish NPM Version Info` | `release: published` + 手动 | 向**上游** `lyswhut/lx-music-mobile-version-info` dispatch | `publish-version-info.yml:4-16` |

三条构建 workflow 都设了 `concurrency: cancel-in-progress`（`build-release.yml:12-14` 等），所以同一 commit 的旧运行会被取消——601 之前的 60 次运行里仅有的 2 次非 success 就是被它取消的（`LXMusic-功能实测报告-20261127.md:345`）。

### 1.2 `Build Release APK` 逐步（唯一真正发版的流水线）

1. checkout → Node（`.nvmrc` = `v22`，`setup-node` 读 `node-version-file`）→ Java `microsoft` 17 + gradle 缓存（`build-release.yml:22-35`）。
2. `node_modules` 缓存 key 覆盖 `package-lock.json` + `dependencies-patch.js` + `third-party/react-native-track-player/**`（`build-release.yml:37-44`）；命中就跳过 `npm ci`。这个 key 是本 fork 修的（上游 `Build` 只哈希 lock，`.github/actions/setup/action.yml:24`），因为补丁脚本要改 track-player 原生源码。
3. `node dependencies-patch.js`（`build-release.yml:50-51`）：把 `android/equalizer-lib/*.java` 拷进 `node_modules/react-native-track-player/...`、把 track-player 的 media3 从 1.8.0 抬到 1.11.1、汉化通知栏按键（`dependencies-patch.js:11-70`）。它同时是 `postinstall`（`package.json:7`），所以 `npm ci` 会再跑一次——脚本对已打过补丁的仓库会识别并跳过（`dependencies-patch.js:45-53`）。
4. Gradle 堆改 8 GB（`build-release.yml:53-55`）。
5. 解码签名：`secrets.KEYSTORE_STORE_FILE_BASE64` → `android/app/keystore.jks`（`build-release.yml:57-61`），四个 secret 分别是 base64 密钥库、`KEYSTORE_KEY_ALIAS`、`KEYSTORE_PASSWORD`、`KEYSTORE_KEY_PASSWORD`（`:68-71`）。构建后 `if: always()` 删掉（`:74-76`）。
6. `./gradlew assembleRelease --init-script init.gradle -PMYAPP_* ...`（`:63-72`）；`init.gradle` 只是补 jitpack 仓库（`android/init.gradle:1-7`）。
7. 版本号取 `package.json.version`（`:78-81`）、`md5sum *.apk` 打日志（`:83-86`）。
8. **重命名**：把 `lx-music-mobile-v1.9.2-universal.apk` 复制成 `...-arm64-v8a-release.apk`（`:88-91`）。因为 `enableSeparateBuildPerCPUArchitecture=false`（`app/build.gradle:67`）时只产 universal 名字的包，但 ABIs 被 `reactNativeArchitectures` 限制成 arm64-v8a（`android/gradle.properties:6`）——实测 668 包内只有 `lib/arm64-v8a`，所以名字虽然换过，内容确实是 arm64-only。
9. 建 Release：`tag_name: v$version-${{ github.run_number }}`，`prerelease: true`，`make_latest: false`（`build-release.yml:93-100`）。
10. 固定下载：把包复制成 `lx-music-mobile-latest.apk`，`gh release create latest` 一次、之后 `gh release upload latest ... --clobber`（`build-release.yml:102-114`）。

### 1.3 `Build Debug APK` 的差异

- 多了「先用纯 Node 预生成 JS bundle」一步（`build-debug.yml:54-57`），其余大体相同；gradle 堆 4 GB（`:50-52`）。
- 产物进 artifact，不发 Release（`:79-83`）。
- debug 变体的包名带 `.debug` 后缀（`app/build.gradle:173-179`），包名因此变成 `cn.toside.music.mobile.debug`，可与正式包**同时安装**、互不覆盖；debug 也直接用 release 签名（`app/build.gradle:178`），所以后续升级 debug 包不受签名限制。

### 1.4 `Build`（上游残留，重复劳动）

走复合 action 安装环境（`release.yml:25-26` → `.github/actions/setup/action.yml`），`DISABLE_SVG=1`，产物只上传 artifact（`release.yml:36-59`）。它上传的两条路径里 `...-arm64-v8a.apk` **根本不存在**（`upload-artifact/action.yml:7-12`），只有 universal 那条命中（`:14-20`）；`PACKAGE_TYPE` 从未设置，两个 `if` 都恒真。历史上每次 push 都白跑一次 release 构建（约 285 s，见 `LXMusic-功能实测报告-20261127.md:348`）。

### 1.5 发版约定里的三个坑（都有线上证据）

- **tag 形如 `v1.9.2-<run_number>`，run_number 是 `Build Release APK` 自己的计数器**（不是全局）。API 实测：HEAD `bcb2ae2` 同时触发 run 669（release）/617（debug）/507（Build），三者编号互不相干。
- **Release 标题被 YAML 注释吃掉**：`name: v1.9.2 (build #${{ github.run_number }})`（`build-release.yml:97`）里 ` #` 之后是 YAML 注释，所以线上 67 个 release 的 `name` 全是截断的 `v1.9.2 (build`（API 实测）。想显示构建号必须给整串加引号。
- **`latest` 的 tag 指向旧 commit**：只有第一次 `gh release create latest` 时定了 target，之后只 `upload --clobber` 换文件（`build-release.yml:108-114`），所以文件永远最新、页面显示的源码 commit 停在创建时刻。
- 死链：`publish-version-info.yml:9-16` 用 `secrets.PAT`（仓库没有）向**上游**仓库 dispatch，唯一一次运行即失败，建议删除。

### 1.6 构建号 vs versionName / versionCode（决定验收方式）

- 构建号 = CI 的 `github.run_number`，只出现在 tag、Release 标题（被截断）、下载文件名里，**不进 APK**。
- `versionName=1.9.2` / `versionCode=79` 来自 `package.json:3-4`，`android/app/build.gradle:104-105` 直接读、`:124-125` 直接用；`versionCode` 全仓只被改过一次（commit `e14ff5e`「版本号升至 1.9.2 / versionCode 79」，见 `doc/更新文档.md` 末节），此后 582→669 再没动过。
- 本机实测（读 APK 二进制 `AndroidManifest.xml`）：`lx-music-mobile-v1.9.2-581.apk`、`lxmusic-582/600/640/660/668.apk` **六个包全部 `versionCode=79`、`versionName=1.9.2`、`package=cn.toside.music.mobile`**。
- 推论：
  1. 系统安装器的「版本 1.9.2 → 1.9.2」看起来没变化，安装器不提示是新版本；
  2. App 内版本取自同源静态值（`src/config/globalData.ts:6-11`），「关于」页连 versionCode 都不显示（`LXMusic-功能实测报告-20261127.md:339`）；
  3. 验收只能靠 **APK sha256 / 文件大小 / 下载文件名 / `lx-app.log` 里的新日志行**，不能靠版本号；
  4. 想把 run_number 塞进 versionName 要注意 `src/utils/request.js:144-145` 会按 `-` 拆 `process.versions.app` 拼 UA，改格式会连带改请求头。
- 同签名同 versionCode 的后果：覆盖安装永远"成功"（不校验新旧），**跨签名包必然报「签名不一致」**（`LXMusic-功能实测报告-20261127.md:180`），universal 包还可能报「无法降级」（上游 CHANGELOG 1.1.0 条目）。

## 2. 本地构建

### 2.1 npm scripts（实际入口）

`test:search`、`test:search:live`、`bundle-android`、`pack:android`（`cd android && ./gradlew assembleRelease`）、`pack:android:debug`、`clear`、`postinstall`（`package.json:6-27`）。注意 `pack` 指向 `pack:android`、但 README 里写的 `pnpm run build:android` **不存在**（`README.md:52-59`）——按 README 敲会失败。

### 2.2 `scripts/termux-build.sh`（唯一成体系的本地构建脚本，给 Termux 用）

- 环境写死 Termux：shebang `#!/data/data/com.termux/...`（`:1`）、`JAVA_HOME=$PREFIX/lib/jvm/java-17-openjdk`（`:68`）、SDK `~/android/android-sdk`（`:6`）、NDK r29（`:7`）、产物落 `/sdcard/Download`（`:8`）。
- 四种模式 + 中文菜单：`release/debug/all/sync`（`:9-66`）；`sync` 只同步代码。同步用 `git fetch --depth 1` + `git reset --hard origin/HEAD` + `git clean`，并**保留** `local.properties`/`keystore.properties`/`app/*.keystore`（`:104-107`）。
- 自动对齐工具链：按本机实际安装的 build-tools / NDK 重写 `android/build.gradle`（`:122-173`），给 SDK 造 NDK 软链、把 SDK 的 cmake 复制成 3.22.1 兼容目录（`:175-182`）。
- Termux 专属绕坑：把 `aapt2` 换成 Android 版 ELF 二进制（含"command -v 指向包装脚本"的识别，`:184-245`）；磁盘 <2 GB 直接失败（`:248-256`）。
- **绕过 hermesc**：Termux 是 arm64、跑不了桌面版 hermesc，所以 `react-native bundle` 预生成纯 JS bundle，并校验魔数不是 `c61fbc03`（`:258-277`），再覆盖 Gradle 的 `build/generated/assets/...` 防止打进旧 dev bundle（`:279-287`）；构建时用 `-PusePrebuiltBundle` 关掉 Gradle 自带的 bundle 任务（`app/build.gradle:232-248`）。
- 签名自给自足：首次 `keytool` 生成 `android/app/my-release.keystore`，**密码写死在脚本里**（`KS_PASS="lxmusic-release-2026"`，`:293-315`），并备份到 `/sdcard/Download/lx-music-signing-backup`（`:319-326`）。
- 构建序号：`~/.lx-build-count`，四位补零、`10#` 强制十进制（`:402-409`）；APK 命名 `lx-music-mobile-v1.9.2-<NNNN>-<release|debug>.apk`（`:366-368`）。注意这是**和 CI run_number 无关的另一套编号**，两者不能混用。

### 2.3 gradle / 原生层关键配置

- 应用标识：`applicationId "cn.toside.music.mobile"`（`app/build.gradle:121`）、`namespace` 同值（`:114`）——**fork 没有改名**，所以与上游/其他修改版同包名，只能靠签名区分。
- ABI：`reactNativeArchitectures=arm64-v8a`（`android/gradle.properties:6`），splits 关闭但 `universalApk true`（`app/build.gradle:137-144`）→ 每次只出一个 arm64-only 的 universal 文件。
- 签名：优先 `-PMYAPP_UPLOAD_*`（CI 用），否则读 `android/keystore.properties`（Termux 用），debug 用内置 `android/app/debug.keystore`（`app/build.gradle:145-171`）。
- SDK 版本：compileSdk 36 / targetSdk **29** / minSdk 24 / NDK 27.1.12297006 / AGP 8.12.0（`android/build.gradle:5-22`）；`gradle-wrapper` 走腾讯镜像的 **Gradle 9.3.1**（`android/gradle/wrapper/gradle-wrapper.properties:3`）；`kotlin.incremental=false`、单 worker、串行（`android/gradle.properties:2-4,12-13`）——都是为手机端省内存。
- 均衡器源码直接在 `app` 的 `sourceSets` 里引（`app/build.gradle:128-135`），配合 `dependencies-patch.js` 往 track-player 里拷同一批文件。
- `.gitignore` 只忽略 `*.keystore`、**没忽略 `*.jks`**（`.gitignore:44-46`），而 CI 恰好把密钥库写成 `keystore.jks`——本地手滑拷进仓库不会被拦。

### 2.4 本机（Ubuntu proot）实测：跑不了本地构建

| 依赖 | 实测结果 |
|---|---|
| JDK | `which java` 空、`/usr/lib/jvm` 不存在 → **无** |
| Android SDK / NDK | `/root/workspace`、`/opt`、`/root` 下均无 android-sdk → **无**；`android/local.properties` 也不存在 |
| gradle | 无系统 gradle，只有 `android/gradlew`（需 JDK） |
| node_modules | 不存在（`npm ci` 未跑） |
| Node | v24.22.1（仓库 `.nvmrc` 是 v22，`engines` 只要求 ≥18，跑测试无碍） |

结论：**本机不能 `assembleRelease/Debug`**，本地构建能力只存在于 Termux 手机端或 CI。要补齐需 `apt install openjdk-17-jdk` + cmdline-tools + `platforms;android-36` + `build-tools;36.0.0` + `ndk;27.1.12297006`，再加 `npm ci`（约 1 GB 级）与 ≥2 GB 余量——本任务范围内未安装。

### 2.5 `scripts/dev-test.js` 名不副实

内容是一份网易 eapi 加密的手工草稿（`scripts/dev-test.js:116-126` 只做 AES 双次加密并 `console.log` base64），**不驱动任何测试框架、npm scripts 里也没人引用它**。真正的等价实现落在 `tests/tx-sign.test.js` 与 `tests/live-regression.js:16-25`。把它当"本地测试脚本"会误判测试覆盖。

## 3. 交付链路

### 3.1 CI → 下载 → 落盘

- 线上产物命名：Release 资产固定叫 `lx-music-mobile-v1.9.2-arm64-v8a-release.apk`（约 24.1 MB，API 实测 668/669 都是 24,130,545 B），`latest` 里的叫 `lx-music-mobile-latest.apk`。
- 落盘规则：`/sdcard/Download/DSH-Go/lxmusic-<run>.apk`，`<run>` 就是 release tag 的尾号。实测目录里已有 **59 个** `lxmusic-<run>.apk`（582…668，缺号是那几次没下或构建号跳过），合计约 **1.4 GB**；更早的 `lx-music-mobile-v1.9.2-581.apk` 是直接用资产原名的例外。
- 注意：`run_number` 只在**单个 workflow 内**单调递增，跨 workflow 同号不同义（669 是 release 的第 669 次，debug 才到 617）；`lxmusic-<run>.apk` 里的 `<run>` 必须理解为「`Build Release APK` 的 run_number」，要映射到 commit 只能查 `actions/runs` 的 `head_sha` 或本地 `git log`。

### 3.2 四个下载脚本（都在 `/root/workspace`，`/root/workspace/scripts` 目录不存在）

- `dl-fast.py`：**代理竞速**。先对 5 个源（GitHub API + gh-proxy/ghfast/ghproxy.net/llkk）各拉 512 KB 探速（`:8-25`），按耗时排序逐个整包下载，校验 `下载字节数 == asset.size` 且 `zipfile.testzip()` 通过才退出 0（`:41-43`）。TAG/OUT 写死在文件头（`:4`），所以每发一版就复制成 `dl-<run>.py` 改两行——这就是 `/root/workspace` 里躺着 18 个 `dl-641.py … dl-668.py` 的原因（`diff dl-fast.py dl-668.py` 只差这两行）。
- `dl-direct.py`：**夜间直连**兜底。`TAG` 从 argv 取，输出名取 tag 尾段（`:2-3`），直接 `github.com/.../releases/download/<tag>/lx-music-mobile-v1.9.2-arm64-v8a-release.apk`（`:4`）；只打印进度和字节数，**不做哈希校验**（`:6-12`）。
- `lx-auto-release.py`：正规工具。`--sha` 等这个提交的 release 构建完成（`:62-81`）、`--tag` 直下（`:10-12`），下载后比对 asset `digest` 的 sha256 与字节数（`:99-112`），落盘 `lxmusic-<run>.apk`（`:95`），并明确"安装确认需要用户在手机上点一下"（`:14-15`）。**日常发版优先用它，而不是手改 `dl-*.py`**。
- `dl-race.py`：8 并发分块下载（`WM=8`，`:6`），弱网抢带宽用；TAG/OUT 同样写死（`:4-5`）。
- token 都来自 `/tmp/gh.py` 或 `/root/.git-credentials`（`/tmp/gh.py:3-8`），只读 API 用；推代码另有 `git-push-mirror.py`（直连失败则用 REST API 建 blob/tree/commit，`:1-13`）。

### 3.3 手装机流程的坑（这一节多数没有仓库依据，如实标注）

1. **版本号显示相同**：「1.9.2 → 1.9.2」，安装器/覆盖提示看不出差别（`LXMusic-测试报告-20261121.md:211` 记录 586 装机的「1.9.2 → 1.9.2 覆盖成功」）。判断是否真换了包只能看 sha256 或 App 内新行为。
2. **签名不一致**：只要手机上是上游或其他修改版，覆盖安装必失败（`LXMusic-功能实测报告-20261127.md:180`）；换签名只能卸载重装（会丢本地数据）。
3. **universal 包可能报「无法降级」**：上游 CHANGELOG 1.1.0 条目明确 universal 包有此问题，应装 arm64-v8a 包；本 fork 的包虽是 universal 命名，内容已 arm64-only（见 1.2 第 8 条），实际不触发。
4. **系统安装器的增强防护 / 单次安装授权 / 指纹验证**：小米 HyperOS 的 `com.miui.packageinstaller` 在装非商店来源 APK 时，需要用户逐次点「继续安装」并过指纹/锁屏验证，且可能被「增强防护」拦下要求关闭或授权。**仓库里没有任何文档记录这条**（`grep 增强防护|单次安装|指纹` 全仓无匹配），依据只来自手机端的安装流程技能（`phone-install-build-and-check-version`、`phone-install-repaired-package` 等均为 trial 状态、尚未成功走通过完整流程），以及 `lx-auto-release.py:14-15` 的判断「触发 Android 安装器需要系统级权限（adb/pm），Ubuntu 环境里没有……安装确认需要用户在手机上点一下」。
5. 因此**交付链路的终点是"包已就绪、sha256 已校验"，安装成功与否、以及装好后版本/功能是否对，必须由人（或带确认的手机操控）在设备上复核**；`doc/HANDOFF.md:28-30` 也把"手机操控被上次任务中断状态卡住"列为已知阻塞。

## 4. 测试体系

### 4.1 用例分布（`npm run test:search` = `node --test tests/*.test.js`，`package.json:14`）

| 文件 | 用例 | 覆盖 |
|---|---|---|
| `tests/parsers-property.test.js` | 6 | 四平台 `handleResult` 对缺字段条目不抛异常的属性测试；kg Grp 子键去重回归 |
| `tests/kw-search.test.js` | 5 | 酷我搜索失败重试有限收敛、空结果 |
| `tests/tx-search.test.js` | 4 | 企鹅搜索重试/旧接口兜底/格式化 |
| `tests/tx-sign.test.js` | 4 | 企鹅 `zzc` 签名形状与 1-based 参考算法一致 |
| `tests/offline-fallback.test.js` | 10 | 取链失败/离线走缓存兜底、占位 URL + cacheKey 推导、已缓存免解析起播 |
| `tests/smart-cache.test.js` | 11 | 预取队列（list/listLoop/random/稍后播放）、滑动窗口、invalidate、导出面回归 |
| `tests/random-queue.test.js` | 6 | 随机模式预抽队列无放回、作废、失效条目剔除 |
| `tests/play-context.test.js` | 3 | 带/不带列表上下文点播的装载与定位 |
| `tests/download-flow.test.js` | 10 | 下载进度/取消/`.part` 清理、批量失败重试、音质降级改名、体积不符告警 |
| `tests/cover-cache.test.js` | 7 | 封面解析缓存、并发去重（上限 2）、负缓存、磁盘缓存 |

合计 **66 个用例**（`node --test` 统计）。

### 4.2 本机实跑结果（本次执行）

```
ℹ tests 66  ℹ pass 66  ℹ fail 0   duration_ms ≈ 6238
```

- 为什么没有 `node_modules` 也能跑：`tests/helpers/loadModule.js:6-11` 先 `require('typescript')`，失败就回落到 `/usr/local/lib/node_modules/typescript`（本机 5.9.3），把 `src/` 真实 TS 源码即时转译成 CommonJS；RN 依赖靠 `tests/helpers/mocks.js:7-16` 注入替身，**被测逻辑始终是真实源码**（`:44-46`）。
- 输出里的 `N_MINFO is undefined, skipping item` 和 `[DownloadManager] download failed: ...` 是被测代码自己 `console.log` 的，不是失败信号；看最后的 `fail 0` 即可。
- 需要的只有 Node（≥18，`.nvmrc` 建议 v22；本机 v24 通过）和全局 typescript。

### 4.3 `npm run test:search:live`（本轮未跑）

`node tests/live-regression.js`（`package.json:15`）：用真实 `fetch` 替身打**真实网络**，对 kg/wy/kw/tx/mg 五源搜「起风了」，逐源打印 `PASS/FAIL`、条数、首条歌名，最后按失败数 `process.exit`（替身在 `tests/live-regression.js:28-58`，源列表 `:75-99`，判定与退出在 `:101-末尾`）。它是接口冒烟，受音源服务端行为影响，不适合放 CI 定时跑；本轮按要求只跑离线套件。

### 4.4 覆盖缺口

- CI 完全不跑测试（见 0 节），回归靠人工。
- 无 UI/导航/无障碍用例（README 主打 TalkBack，但这块只能真机点）。
- 原生层（TrackPlayer、均衡器 Java、`dependencies-patch.js` 的补丁结果）完全没有自动化验证——补丁只在 CI 构建时被"编译能不能过"间接检验。
- 自定义源脚本（`sources/`、`lx-src/xinglan-fast.js`）不进仓库、不在测试里（`.gitignore:78`）。

## 5. 文档资产脉络

| 文件 | 最新日期 | 用途 |
|---|---|---|
| `/sdcard/Download/DSH-Go/LXMusic-001-架构与CI说明.md` | 2026-11-21 18:48 | 最早的全局说明：推送/触发矩阵、secrets 清单、运行时架构与音源层；历史价值大，CI 细节已被后来的核查补充 |
| `/sdcard/Download/DSH-Go/LXMusic-测试报告-20261121.md` | 2026-11-21 21:54 | 581–588 轮次：搜索/歌单/排行榜延迟测量、咪咕超时定位、自动翻页根因与多轮修复复测 |
| `/sdcard/Download/DSH-Go/LXMusic-功能实测-原始记录.md` | 2026-11-27 19:40 | 601 的逐模块（1–9）原始勾选记录，58 项口径的来源 |
| `/sdcard/Download/DSH-Go/LXMusic-功能实测报告-20261127.md` | 2026-11-27 19:48 | **运维最该读的一份**：功能矩阵 + P0–P3 问题 + 第 6 节「构建与发布链路核查」（版本一致性、CI 健康度、签名、Releases、建议） |
| `/sdcard/Download/DSH-Go/001-开发文档.md` | 2026-11-29 09:24 | 21 章工程文档（工程结构、启动、状态、播放、取链、缓存、下载、无障碍、均衡器链路） |
| `/sdcard/Download/DSH-Go/001-代码走读报告.md` | 2026-11-29 09:26 | 代码规模/分层/关键模块走读 + 风险建议 + 「新人阅读路线」（`:258`） |
| `doc/HANDOFF.md` | 2026-12-10 22:12 | 当前交接：已修/待验证/本地音源/已知阻塞，最短路径 |
| `README.md` | 2026-12-10 | 对外介绍（已精简掉修复清单）；`v1.9.2-<构建号>` 约定写在 `:50` |
| `doc/更新文档.md` | 2026-12-09（内容停在 11-21） | fork 侧功能更新日志，按主题分节；末节记录「版本号升至 1.9.2 / versionCode 79」。**582 之后没再维护**，查不到近期改动 |
| `CHANGELOG.md` | 上游，最后条目 1.9.1（2026-09-19） | 上游正式 changelog，本 fork 未续写；发版日志实际靠 commit message |
| `/root/workspace/发布链路检查.md` | 2026-11-27 | 601 时的独立发布链路核查（结论表 + 可复现命令），是实测报告第 6 节的底稿 |

**建议阅读顺序**：`doc/HANDOFF.md` → `README.md` → `001-代码走读报告.md` 第 13 节阅读路线 → `001-开发文档.md` 对应章节 → `LXMusic-功能实测报告-20261127.md` 第 6 节（运维）→ `LXMusic-功能实测-原始记录.md`（要细节时）→ `LXMusic-001-架构与CI说明.md` + `LXMusic-测试报告-20261121.md`（补历史）。

## 6. 已知问题与待验证清单

### 6.1 待验证（`doc/HANDOFF.md:17-19`，最新状态）

- **668**：咪咕搜索热度排序（commit `7be2388` 按 tags 播放档位算热度）、酷狗去重（`2803b87`）、自定义源导入弹窗（`08b2417`）——装好后搜「周杰伦 / 王力宏」看顺序与重复。
- **网易云母带 / Hi-Res 声明是否显示**：音源已改，需装机确认列表标识与下载弹窗档位。
- 我这边只看到 HEAD 已是 `bcb2ae2`（669，纯文档），**上述 668 的验证结论仍未回写**到任何文档。

### 6.2 未闭环问题（按对发版/验收的影响排序）

1. **版本号无法区分构建**（本次实测确认 79/1.9.2 六个包全同）：装机核对、更新判断、问题反馈定位全部失效；建议 versionName 带 run_number（注意 `src/utils/request.js:144-145` 的 `-` 拆分）或在「关于/软件更新」页显示 CI tag。
2. **应用内「检查更新」在 fork 上必然失效 + 无总超时**：地址由 `package.json` 的 `author.name`/`name` 拼成上游仓库（`src/utils/version.js:15-24`），8 镜像 × 3 重试 × 10 s，实测挂 16 分钟无错误态（`LXMusic-功能实测报告-20261127.md:172-185`）；`publish/version.json` 也是上游内容（`publish/version.json:1`），`publish/index.js` 目前只改 changelog（`:15-16`）。
3. **Release 堆积已明显恶化**：11-27 是 15 个 / 344.74 MiB（报告 6.5），今天 API 实测 **67 个 release / 约 1541 MB**，每个包≈24 MB 且内容只差几十 KB。`lx-clean-releases.py` 已改成动态保留 + dry-run（`:3-22,118-144`，默认 `--keep 2`），但**还没执行过**；且 `latest` 的 tag 指向旧 commit（见 1.5）。
4. **CI 重复劳动与死链**：`Build` 每次 push 白跑一次 release 构建、上传两条里有一条永远空跑（1.4）；`publish-version-info.yml` 缺 `PAT` 且向外部仓库 dispatch（1.5）；`release.yml:42-44` 的 `rm -f app/keystore.jks` 缺 `if: always()`。
5. **下载失败路径把普通失败记成一次崩溃**：`src/core/download/manager.ts:188-250`、`src/core/music/download.ts:43`，日志出现 `crash JS crash undefined undefined` 并自动开 10 分钟全量诊断（`LXMusic-功能实测报告-20261127.md:155-170`）。
6. **自定义源鉴权错误不透传**（P1-3）：星海源拒绝本客户端时只报内部错误、预缓存空转重试；`src/core/init/userApi/index.ts:24-160`、`src/core/music/online.ts:126-235`（报告 3.4）。用户侧表现为「几乎所有歌起播失败/一直停在加载」，这也是手机端 `phone-check-music-source` 流程要排查的场景。
7. **P2 体验项仍未修**：三个「全部」搜索无单源预算导致 15 s 长加载（`src/core/search/songlist.ts:20-57` 等）、播放模式按钮读屏不播报、播放设置里的「下载」按钮无反应、下载任务无管理入口（报告 3.5）。
8. **`build:android` 脚本不存在**（`README.md:54-57` vs `package.json:6-27`）：照 README 从源码构建会直接失败；`.gitlab-ci.yml` 是上游残留（本仓库不用 GitLab）。
9. **签名卫生**：`.gitignore` 不忽略 `*.jks`（`.gitignore:44-46`）而 CI 产物正叫 `keystore.jks`；Termux 脚本把密钥库口令硬编码在仓库文件里（`scripts/termux-build.sh:293-295`）——这属于"设备本地便利"与"仓库卫生"的冲突，至少要在文档里提示不要提交。
10. **构建号双轨制**：CI `run_number` 与 Termux `~/.lx-build-count` 两套编号互不相关，`lxmusic-601.apk`（CI）和 `lx-music-mobile-v1.9.2-0007-release.apk`（Termux）混在同一目录时无法判断先后；建议下载目录只放 CI 包。

## 7. 给后续会话的最小操作清单

- 查「最新构建到底对应哪个 commit」：`gh api repos/vivo1928/001/releases/tags/v1.9.2-<run>` 看 `target_commitish` **不可靠**（见 1.5），要用 `actions/runs?per_page=5` 的 `head_sha` 或本地 `git log`。
- 取包：优先 `python3 /root/workspace/lx-auto-release.py --sha <sha>`（等 CI + sha256 校验 + 落 `/sdcard/Download/DSH-Go/lxmusic-<run>.apk`）；代理不通再 `dl-fast.py`；夜间直连用 `dl-direct.py v1.9.2-<run>`。
- 验收：`sha256sum` 对 Release 页面值 + 看 `lx-app.log` 的新日志行（`doc/HANDOFF.md:30`），**不要**指望版本号。
- 回归：`npm run test:search`（66 例，约 6 s，无需装依赖）；接口冒烟另跑 `npm run test:search:live`。
- 产物核对（无 aapt2 时的替代）：用 `zipfile` 读 `AndroidManifest.xml` 的二进制 XML 拿 `versionCode/versionName/package`，用 `namelist()` 看 `lib/<abi>` 与 `assets/index.android.bundle` 是否存在。
