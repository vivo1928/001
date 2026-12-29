const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')

// 可控桩：模拟解析失败/成功
const stub = {
  resolveImpl: null, // () => Promise<{url, quality}> 或抛错
  calls: [],
  tempQualities: [],
  isCachedImpl: async() => false,
  savedUrls: [],
  savedMetas: [], // getMusicUrlMetas 返回
  meta: { url: '', ts: 0, expired: true },
  qualityMapping: null,
}

const buildModule = () => loadModule('src/core/music/online.ts', {
  '@/utils/data': {
    saveLyric: async() => {},
    saveMusicUrl: async(m, q, u) => { stub.savedUrls.push({ q, u }) },
    getMusicUrl: async() => '',
    getMusicUrlMeta: async() => stub.meta,
    getMusicUrlMetas: async() => stub.savedMetas,
    getPlayCacheKey: (m, q) => `lx:${m.source}:${q}:${m.id}`,
    getQualityMapping: async() => stub.qualityMapping,
    saveQualityMapping: async() => {},
    clearSongCacheSuppression: async() => {},
    allQualityNames: ['128k', '320k', 'flac'],
  },
  '@/core/list': { updateListMusics: async() => {} },
  '@/store/setting/state': { setting: { 'player.playQuality': '320k' } },
  '@/utils/userApiLog': { userApiLog: () => {} },
  '@/utils/message': {
    isOfflineError: (err) => {
      const msg = err instanceof Error ? err.message : String(err ?? '')
      return msg === '请求超时' || msg === '无法连接到服务器' || /network request failed|offline/i.test(msg)
    },
  },
  'react-native-track-player': { isCached: async(key) => stub.isCachedImpl(key) },
  './utils': {
    buildLyricInfo: () => ({}),
    getPlayQuality: () => '320k',
    setTempPlayQuality: (q, id) => { stub.tempQualities.push({ q, id }) },
    handleGetOnlineLyricInfo: async() => ({}),
    handleGetOnlineMusicUrl: async(args) => {
      // 与真实实现一致：未显式指定 quality 时用 getPlayQuality（这里桩为 320k）；
      // 真实脚本会在自身档位链里降级并把真实档位放到返回的 quality 里
      const q = args.quality ?? '320k'
      stub.calls.push(q)
      const r = await stub.resolveImpl(args.musicInfo, q)
      return { musicInfo, isFromCache: false, ...r }
    },
    handleGetOnlinePicUrl: async() => ({ url: '', musicInfo: {}, isFromCache: false }),
    getCachedLyricInfo: () => null,
  },
  './audioMode': { applyAudioModeForQuality: async() => {} },
})

const musicInfo = { id: 'song1', source: 'kg', name: 'N', singer: 'S' }
global.lx = { qualityList: { kg: ['128k', '320k', 'flac'] } }
global.i18n = { t: (k) => k }

test('A1: 非离线中文错误（获取链接失败）在播放场景也走缓存兜底', async() => {
  stub.resolveImpl = () => Promise.reject(new Error('获取链接失败'))
  stub.savedMetas = [{ quality: 'flac', url: 'https://old.example/a.flac', ts: 0, expired: true }]
  stub.isCachedImpl = async(key) => key == 'lx:kg:flac:song1'
  stub.meta = { url: '', ts: 0, expired: true }
  global.i18n = { t: (k) => k }
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  // 目标的 320k 没有缓存、也没有质量映射；走错误兜底时才允许用旧链接/旧音质。
  assert.strictEqual(result.url, 'https://old.example/a.flac')
  assert.strictEqual(result.cacheKey, 'lx:kg:flac:song1')
})

test('A2: isRefresh 失败后同样允许兜底（断网刷新重试不再是死结）', async() => {
  stub.resolveImpl = () => Promise.reject(new Error('network request failed'))
  stub.savedMetas = [{ quality: 'flac', url: 'https://old.example/b.flac', ts: 0, expired: true }]
  stub.isCachedImpl = async(key) => key == 'lx:kg:flac:song1'
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: true, forPlayback: true })
  assert.strictEqual(result.url, 'https://old.example/b.flac')
  assert.strictEqual(result.cacheKey, 'lx:kg:flac:song1')
})

test('A4: URL 记录全部丢失时用占位 URL + 推导 cacheKey 兜底', async() => {
  stub.resolveImpl = () => Promise.reject(new Error('获取链接失败'))
  stub.savedMetas = []
  stub.isCachedImpl = async(key) => key == 'lx:kg:128k:song1'
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  assert.ok(result.url.includes('lx-cache-hit.invalid'), `占位 URL 异常: ${result.url}`)
  assert.strictEqual(result.cacheKey, 'lx:kg:128k:song1')
})

test('A1 边界: 非播放场景且非离线错误保持原有失败语义', async() => {
  stub.resolveImpl = () => Promise.reject(new Error('获取链接失败'))
  stub.savedMetas = [{ quality: '320k', url: 'https://old.example/a.mp3', ts: 0, expired: true }]
  stub.isCachedImpl = async() => true
  const mod = buildModule().getMusicUrl
  await assert.rejects(() => mod({ musicInfo, isRefresh: false, forPlayback: false }), /获取链接失败/)
})

test('A5: 离线且无任何缓存时抛友好提示', async() => {
  stub.resolveImpl = () => Promise.reject(new Error('network request failed'))
  stub.savedMetas = []
  stub.isCachedImpl = async() => false
  const mod = buildModule().getMusicUrl
  await assert.rejects(() => mod({ musicInfo, isRefresh: false, forPlayback: true }), /player__offline_no_cache/)
})

test('新鲜链接直接返回，不触发兜底与网络解析', async() => {
  stub.resolveImpl = () => { throw new Error('不应被调用') }
  stub.meta = { url: 'https://fresh.example/f.mp3', ts: Date.now(), expired: false }
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  assert.strictEqual(result.url, 'https://fresh.example/f.mp3')
  assert.strictEqual(result.cacheKey, 'lx:kg:320k:song1')
  stub.meta = { url: '', ts: 0, expired: true }
})

test('B1: URL 记录丢失但目标音质已缓存时免解析直起播（不调自定义音源）', async() => {
  stub.resolveImpl = () => { throw new Error('不应被调用') }
  stub.savedMetas = []
  stub.isCachedImpl = async(key) => key == 'lx:kg:320k:song1'
  stub.meta = { url: '', ts: 0, expired: true }
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  assert.ok(result.url.includes('lx-cache-hit.invalid'), `占位 URL 异常: ${result.url}`)
  assert.strictEqual(result.cacheKey, 'lx:kg:320k:song1')
})

test('B2: 非播放场景（预取）即使已缓存也走解析，保留真实链接语义', async() => {
  let called = false
  stub.resolveImpl = () => {
    called = true
    return Promise.resolve({ url: 'https://new.example/n.mp3', quality: '320k', musicInfo, isFromCache: false })
  }
  stub.savedMetas = []
  stub.isCachedImpl = async(key) => key == 'lx:kg:320k:song1'
  stub.meta = { url: '', ts: 0, expired: true }
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: false })
  assert.strictEqual(called, true)
  assert.strictEqual(result.url, 'https://new.example/n.mp3')
  assert.strictEqual(result.cacheKey, 'lx:kg:320k:song1')
})

test('B3: isRefresh 强制刷新不短路，已缓存也重新解析', async() => {
  let called = false
  stub.resolveImpl = () => {
    called = true
    return Promise.resolve({ url: 'https://new.example/refresh.mp3', quality: '320k', musicInfo, isFromCache: false })
  }
  stub.savedMetas = []
  stub.isCachedImpl = async(key) => key == 'lx:kg:320k:song1'
  stub.meta = { url: '', ts: 0, expired: true }
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: true, forPlayback: true })
  assert.strictEqual(called, true)
  assert.strictEqual(result.url, 'https://new.example/refresh.mp3')
})


test('C1: 目标音质未缓存且无质量映射时，不任意回退到旧低音质缓存', async() => {
  stub.resolveImpl = () => { throw new Error('不应被调用') }
  stub.isCachedImpl = async(key) => key == 'lx:kg:flac:song1'
  stub.qualityMapping = null
  // 目标音质 320k 有新鲜链接，但磁盘缓存是 320k 预取降级前的 flac
  stub.meta = { url: 'https://fresh.example/f.mp3', ts: Date.now(), expired: false }
  stub.savedMetas = []
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  // 没有“请求 320k→实际 flac”的持久映射，不能拿旧 flac 缓存冒充目标音质
  assert.strictEqual(result.url, 'https://fresh.example/f.mp3')
  assert.strictEqual(result.cacheKey, 'lx:kg:320k:song1')
  stub.qualityMapping = null
  stub.meta = { url: '', ts: 0, expired: true }
})

test('C1b: 有请求音质→实际音质映射时，可直接命中对应实际音质缓存', async() => {
  stub.resolveImpl = () => { throw new Error('不应被调用') }
  stub.isCachedImpl = async(key) => key == 'lx:kg:flac:song1'
  stub.qualityMapping = 'flac'
  stub.meta = { url: 'https://fresh.example/f.mp3', ts: Date.now(), expired: false }
  stub.savedMetas = []
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  assert.ok(result.url.includes('lx-cache-hit.invalid'))
  assert.strictEqual(result.cacheKey, 'lx:kg:flac:song1')
  assert.strictEqual(result.quality, 'flac')
  stub.qualityMapping = null
  stub.meta = { url: '', ts: 0, expired: true }
})

test('C2: 目标音质已缓存时优先占位 URL，不走网络也不使用新鲜链接', async() => {
  stub.resolveImpl = () => { throw new Error('不应被调用') }
  stub.isCachedImpl = async(key) => key == 'lx:kg:320k:song1'
  stub.meta = { url: 'https://fresh.example/f.mp3', ts: Date.now(), expired: false }
  stub.savedMetas = []
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  assert.ok(result.url.includes('lx-cache-hit.invalid'))
  assert.strictEqual(result.cacheKey, 'lx:kg:320k:song1')
  stub.meta = { url: '', ts: 0, expired: true }
})

test('C3: 预取场景（forPlayback=false）不做播放侧缓存短路', async() => {
  stub.resolveImpl = async() => {
    throw new Error('获取链接失败')
  }
  stub.isCachedImpl = async() => true
  stub.meta = { url: '', ts: 0, expired: true }
  stub.savedMetas = []
  const mod = buildModule().getMusicUrl
  await assert.rejects(() => mod({ musicInfo, isRefresh: false, forPlayback: false }), /获取链接失败/)
})

test('D1: 降级顺序按固定档位表，不依赖自定义源声明数组的写法', () => {
  global.lx = { qualityList: { kg: ['flac24bit', '128k', 'master', '320k', 'flac', 'hires', 'atmos'] } }
  const mod = buildModule()
  assert.deepStrictEqual(
    mod.buildQualityFallbackOrder('master', musicInfo),
    ['master', 'atmos', 'hires', 'flac24bit', 'flac', '320k', '128k'],
  )
  assert.deepStrictEqual(
    mod.buildQualityFallbackOrder('flac', musicInfo),
    ['flac', '320k', '128k'],
  )
  // 不升档：目标 320k 时高位的 flac/hires 不进入降级链
  assert.deepStrictEqual(
    mod.buildQualityFallbackOrder('320k', musicInfo),
    ['320k', '128k'],
  )
  global.lx = { qualityList: { kg: ['128k', '320k', 'flac'] } }
})

test('E1: 播放自动降级时把实际档位写入本曲临时音质（界面显示真实档位）', async() => {
  stub.tempQualities = []
  stub.resolveImpl = async() => ({ url: 'https://cdn.example/a.mp3', quality: '128k' })
  stub.isCachedImpl = async() => false
  stub.savedMetas = []
  stub.meta = { url: '', ts: 0, expired: true }
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo, isRefresh: false, forPlayback: true })
  assert.strictEqual(result.cacheKey, 'lx:kg:128k:song1')
  assert.strictEqual(result.quality, '128k')
  assert.deepStrictEqual(stub.tempQualities, [{ q: '128k', id: 'song1' }])
})

test('F1: 播放取链只向音源发一条请求（与 iOS 一致，不再并发候选档位）', async() => {
  const mi = { ...musicInfo, meta: { _qualitys: { '320k': { size: 1 }, '128k': { size: 1 } } } }
  stub.isCachedImpl = async() => false
  stub.savedMetas = []
  stub.meta = { url: '', ts: 0, expired: true }
  stub.tempQualities = []
  stub.calls = []
  stub.resolveImpl = (m, q) => Promise.resolve({ url: 'https://cdn.example/' + q, quality: q })
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo: mi, isRefresh: false, forPlayback: true })
  assert.deepStrictEqual(stub.calls, ['320k'], '一次播放只发一条取链请求（目标档位）')
  assert.strictEqual(result.cacheKey, 'lx:kg:320k:song1', '目标档位能拿到就用目标档位')
})

test('F2: 脚本在自身链路降档时，App 按回包的真实档位记录与缓存', async() => {
  const mi = { ...musicInfo, meta: { _qualitys: { '320k': { size: 1 }, '128k': { size: 1 } } } }
  stub.isCachedImpl = async() => false
  stub.savedMetas = []
  stub.meta = { url: '', ts: 0, expired: true }
  stub.tempQualities = []
  stub.calls = []
  // 模拟 4.2.9 脚本：请求 320k，但实际只拿到 128k，并在回包里上报真实档位
  stub.resolveImpl = () => Promise.resolve({ url: 'https://cdn.example/128k.mp3', quality: '128k' })
  const mod = buildModule().getMusicUrl
  const result = await mod({ musicInfo: mi, isRefresh: false, forPlayback: true })
  assert.deepStrictEqual(stub.calls, ['320k'])
  assert.strictEqual(result.cacheKey, 'lx:kg:128k:song1')
  assert.strictEqual(result.quality, '128k')
  assert.deepStrictEqual(stub.tempQualities, [{ q: '128k', id: 'song1' }])
})

test('G1: 手动切换音质弹窗用真实结果档位，不把降级结果显示成目标档', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/screens/PlayDetail/components/SettingPopup/settings/QualitySelectPopup.tsx'), 'utf8')
  assert.match(src, /actual = \(result as any\)\.quality \?\? target/, '必须用 getMusicUrl 返回的真实 quality')
  assert.doesNotMatch(src, /if \(result\?\.url\) \{ actual = target; break \}/, '不能直接用 target 覆盖 actual')
})
