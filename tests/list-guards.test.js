const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8')

// 回归：Babel 把 const 降级成 var 后没有 TDZ，
// 若 useRecycler 在 rowList 之前引用 rowList.length 会得到 undefined.length 崩溃
test('Songlist：useRecycler 必须在 rowList 定义之后，且带非空守卫', () => {
  const src = read('src/screens/Home/Views/SongList/components/Songlist/List.tsx')
  const rowListAt = src.indexOf('const rowList = useMemo(')
  const useRecyclerAt = src.indexOf('const useRecycler =')
  assert.ok(rowListAt >= 0, '缺少 rowList 定义')
  assert.ok(useRecyclerAt >= 0, '缺少 useRecycler 定义')
  assert.ok(rowListAt < useRecyclerAt, 'useRecycler 不能早于 rowList 定义（会读 undefined.length）')
  const line = src.slice(useRecyclerAt).split('\n')[0]
  assert.match(line, /rowList\.length\s*>\s*0/, 'useRecycler 需要 rowList.length > 0 守卫')
})

test('OnlineList：useRecycler 带非空守卫，避免 RLV 空数据崩溃', () => {
  const src = read('src/components/OnlineList/List.tsx')
  const line = src.split('\n').find(l => l.includes('const useRecycler ='))
  assert.ok(line, '缺少 useRecycler 定义')
  assert.match(line, /currentList\.length\s*>\s*0/, 'useRecycler 需要 currentList.length > 0 守卫')
})

test('recyclerlistview 防御补丁在 dependencies-patch.js 中注册', () => {
  const src = read('dependencies-patch.js')
  assert.match(src, /recyclerlistview _setRelevantBounds guard/)
  assert.match(src, /recyclerlistview renderRow layout guard/)
})

test('我的收藏列表：读屏时关闭 maintainVisibleContentPosition 并加大窗口（防焦点粘连）', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/screens/Home/Views/Mylist/MusicList/List.tsx'), 'utf8')
  assert.match(src, /windowSize=\{screenReaderEnabled \? 8 : 5\}/, '读屏时窗口适度加大（8，原 12 导致滚动卡顿）')
  assert.match(src, /const handleScroll = [\s\S]*?now - lastSaveTimeRef.current < 200/, '滚动保存应节流，不能每帧 async 保存')
  assert.match(src, /maintainVisibleContentPosition=\{screenReaderEnabled \? undefined : \{ minIndexForVisible: 0, autoscrollToTopThreshold: 10 \}\}/, '读屏时不应启用位置修正')
})

test('我的列表抽屉：从子页面返回后先重排再打开（防抽屉失效）', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/screens/Home/Views/Mylist/index.tsx'), 'utf8')
  assert.match(src, /drawer\.current\?\.fixWidth\(\)[\s\S]*?drawer\.current\?\.openDrawer\(\)/, '打开抽屉前应先调用 fixWidth 重排')
  assert.match(src, /registerComponentDidAppearListener/, '返回首页时应触发重排')
})

test('抽屉无障碍：打开时同步显示状态，并有兜底避免整页隐藏', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/components/common/DrawerLayoutFixed.tsx'), 'utf8')
  assert.match(src, /openDrawer\(\) \{[\s\S]*?setDrawerOpened\(true\)/, 'openDrawer 应先置为打开')
  assert.match(src, /openFallbackRef/, '应有打开兜底定时器')
  assert.match(src, /renderNavigationView\(\)|importantForAccessibility=\{drawerOpened \? 'auto' : 'no-hide-descendants'\}/, '导航视图按打开状态显示')
})

test('播放取链：只发单条请求（与 iOS 一致），不再并发候选档位；智能预取对所有音频生效', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const online = fs.readFileSync(path.join(__dirname, '..', 'src/core/music/online.ts'), 'utf8')
  assert.ok(!/getMusicUrlConcurrent|buildCandidateQualities/.test(online), '不应再有并发候选档位取链')
  assert.match(online, /handleGetOnlineMusicUrl\(\{ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource \}\)/, '播放应走单次 handleGetOnlineMusicUrl')
  const cache = fs.readFileSync(path.join(__dirname, '..', 'src/core/cache/smartCache.ts'), 'utf8')
  assert.ok(!/isLongAudioTrack|reason: 'longAudio'/.test(cache), '智能预取不能跳过任何音频（长短音频都要预缓存）')
  assert.match(cache, /await prefetchOne\(item\.musicInfo, token\)/, '窗口内每首歌都走预取')
})

test('自动换源：匹配/档位协商对齐 iOS（长音频时长 10% 容差、候选不要求目标档位、串行尝试）', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const sdk = fs.readFileSync(path.join(__dirname, '..', 'src/utils/musicSdk/index.js'), 'utf8')
  assert.match(sdk, /isIntvOk/, '应有同歌手的时长宽容匹配')
  assert.match(sdk, /Math\.max\(fInterval, itemIntv\) \* 0\.1/, '同歌手时长容差应按 10% 放宽（有声书跨站时长差）')
  const utils = fs.readFileSync(path.join(__dirname, '..', 'src/core/music/utils.ts'), 'utf8')
  assert.match(utils, /pickCandidateQuality/, '换源候选应按可用档位协商')
  assert.ok(!/^\s*if \(!m\.meta\._qualitys\[q\]\) continue/m.test(utils), '不能因候选缺目标档位就过滤掉（有声书只有 128k）')
  assert.match(utils, /for \(const \{ musicInfo, itemQuality \} of candidates\)/, '换源候选应逐个串行尝试而非并发打多平台')
})
