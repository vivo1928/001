const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')

const build = (overrides = {}) => {
  const state = {
    picCalls: [],
    saved: [],
    disk: {},
    resolveImpl: async() => 'https://img.example/cover.jpg',
  }
  const mod = loadModule('src/core/music/coverCache.ts', {
    '@/utils/appLog': { appLog: () => {} },
    '@/plugins/storage': {
      getData: async(key) => state.disk[key] ?? null,
      saveData: async(key, value) => { state.saved.push([key, value]); state.disk[key] = value },
    },
    '@/core/music/online': {
      getPicUrl: async(opts) => {
        state.picCalls.push(opts)
        return state.resolveImpl(opts)
      },
    },
    ...overrides,
  })
  return { mod, state }
}

const music = (id, extra = {}) => ({
  id: `tx_${id}`,
  source: 'tx',
  name: '晴天',
  singer: '周杰伦',
  meta: { picUrl: '' },
  ...extra,
})

test('已有 picUrl 时直接返回且不发请求', async() => {
  const { mod, state } = build()
  const info = music('1')
  info.meta.picUrl = 'https://img.example/direct.jpg'
  assert.strictEqual(await mod.getCoverUrl(info), 'https://img.example/direct.jpg')
  assert.strictEqual(state.picCalls.length, 0)
})

test('首次解析后写内存与磁盘缓存，二次不再请求', async() => {
  const { mod, state } = build()
  const info = music('2')
  const url = await mod.getCoverUrl(info)
  assert.strictEqual(url, 'https://img.example/cover.jpg')
  assert.strictEqual(info.meta.picUrl, url)
  assert.ok(state.saved.length >= 1)
  const again = await mod.getCoverUrl(music('2'))
  assert.strictEqual(again, url)
  assert.strictEqual(state.picCalls.length, 1)
})

test('并发请求同一首歌只发起一次解析', async() => {
  const { mod, state } = build({
    '@/core/music/online': {
      getPicUrl: async(opts) => {
        state.picCalls.push(opts)
        await new Promise(r => setTimeout(r, 20))
        return 'https://img.example/once.jpg'
      },
    },
  })
  const results = await Promise.all([mod.getCoverUrl(music('3')), mod.getCoverUrl(music('3')), mod.getCoverUrl(music('3'))])
  assert.deepStrictEqual(results, ['https://img.example/once.jpg', 'https://img.example/once.jpg', 'https://img.example/once.jpg'])
  assert.strictEqual(state.picCalls.length, 1)
})

test('解析失败返回 null 并进入负缓存，短时间内不再重试', async() => {
  const { mod, state } = build({
    '@/core/music/online': {
      getPicUrl: async(opts) => { state.picCalls.push(opts); throw new Error('no pic') },
    },
  })
  assert.strictEqual(await mod.getCoverUrl(music('4')), null)
  assert.strictEqual(await mod.getCoverUrl(music('4')), null)
  assert.strictEqual(state.picCalls.length, 1)
})

test('磁盘缓存命中时不再请求网络', async() => {
  const disk = { 'music_cover:tx:tx_5': { url: 'https://img.example/disk.jpg', ts: Date.now() } }
  const mod = loadModule('src/core/music/coverCache.ts', {
    '@/utils/appLog': { appLog: () => {} },
    '@/plugins/storage': { getData: async(key) => disk[key] ?? null, saveData: async() => {} },
    '@/core/music/online': { getPicUrl: async() => { throw new Error('should not call') } },
  })
  assert.strictEqual(await mod.getCoverUrl(music('5')), 'https://img.example/disk.jpg')
})

test('缺少歌手/歌名或本地歌曲时不发起请求', async() => {
  const { mod, state } = build()
  assert.strictEqual(await mod.getCoverUrl(music('6', { singer: '' })), null)
  assert.strictEqual(await mod.getCoverUrl(music('7', { source: 'local' })), null)
  assert.strictEqual(state.picCalls.length, 0)
})

test('并发上限为 2', async() => {
  let active = 0
  let maxActive = 0
  const { mod } = build({
    '@/core/music/online': {
      getPicUrl: async() => {
        active++
        maxActive = Math.max(maxActive, active)
        await new Promise(r => setTimeout(r, 15))
        active--
        return 'https://img.example/x.jpg'
      },
    },
  })
  await Promise.all([1, 2, 3, 4, 5].map(i => mod.getCoverUrl(music(`c${i}`))))
  assert.ok(maxActive <= 2, `并发应不超过 2，实际 ${maxActive}`)
})
