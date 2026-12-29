const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')

const stub = {
  current: { id: 'A', source: 'kg' },
  pending: [],
  removed: [],
  urlsCleared: [],
  mappingsCleared: [],
  suppressedCleared: [],
  handler: null,
}
const playerState = { playMusicInfo: { musicInfo: stub.current } }
global.app_event = { on: (_, handler) => { stub.handler = handler } }

const buildModule = () => loadModule('src/core/cache/songCache.ts', {
  '@/store/player/state': playerState,
  '@/utils/userApiLog': { userApiLog: () => {} },
  '@/utils/data': {
    rotateSongCacheGeneration: async(musicInfo) => {
      const old = [{ source: musicInfo.source, id: musicInfo.id, keys: [`old:${musicInfo.source}:${musicInfo.id}`] }]
      stub.pending.push(...old)
      return { oldGeneration: 0, newGeneration: 1, oldKeys: old[0].keys }
    },
    getPendingSongCacheCleanups: () => stub.pending.map(x => ({ ...x, keys: [...x.keys] })),
    removePendingSongCacheCleanups: async(entries) => {
      for (const e of entries) stub.pending = stub.pending.filter(x => !(x.source === e.source && x.id === e.id))
    },
    clearMusicUrlByMusic: async(m) => { stub.urlsCleared.push(m.id) },
    clearQualityMappingByMusic: async(m) => { stub.mappingsCleared.push(m.id) },
    clearSongCacheSuppression: async(m) => { stub.suppressedCleared.push(m.id) },
  },
  '@/plugins/player/utils': {
    removeCacheKeys: async(keys) => { stub.removed.push(...keys); return keys.length },
  },
})

const setCurrent = (musicInfo) => {
  stub.current = musicInfo
  playerState.playMusicInfo.musicInfo = musicInfo
}

test('当前播放歌曲清缓存不立即删除音频，切换歌曲后才删除；暂停不触发', async() => {
  stub.pending = []; stub.removed = []; stub.urlsCleared = []; stub.mappingsCleared = []; stub.suppressedCleared = []
  setCurrent({ id: 'A', source: 'kg' })
  const mod = buildModule()
  mod.initSongCache()

  await mod.clearSongCache({ id: 'A', source: 'kg' })
  assert.deepStrictEqual(stub.removed, [])
  assert.deepStrictEqual(stub.urlsCleared, ['A'])
  assert.deepStrictEqual(stub.mappingsCleared, ['A'])
  assert.strictEqual(stub.pending.length, 1)

  // 暂停/恢复没有 musicToggled，不应清理或重新取链
  assert.strictEqual(stub.removed.length, 0)

  // 真正切到下一首（当前歌曲 ID 变化）才执行旧音频删除
  setCurrent({ id: 'B', source: 'kg' })
  stub.handler()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.deepStrictEqual(stub.removed, ['old:kg:A'])
  assert.strictEqual(stub.pending.length, 0)

  // 切回 A 时不会继续删除；由播放侧按新代次重新取链
  setCurrent({ id: 'A', source: 'kg' })
  stub.handler()
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.strictEqual(stub.removed.length, 1)
  assert.strictEqual(stub.pending.length, 0)

  // 非当前歌曲清缓存可以立即删除旧音频
  setCurrent({ id: 'B', source: 'kg' })
  await mod.clearSongCache({ id: 'C', source: 'kg' })
  assert.deepStrictEqual(stub.removed, ['old:kg:A', 'old:kg:C'])
  assert.strictEqual(stub.pending.length, 0)
})
