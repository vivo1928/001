const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')

const store = new Map()
const storage = {
  getData: async(key) => store.get(key),
  saveData: async(key, value) => { store.set(key, value) },
  removeData: async(key) => { store.delete(key) },
  removeDataMultiple: async(keys) => { for (const key of keys) store.delete(key) },
  getDataMultiple: async(keys) => keys.map(key => [key, store.get(key)]),
  saveDataMultiple: async(pairs) => { for (const [key, value] of pairs) store.set(key, value) },
  getAllKeys: async() => [...store.keys()],
}
const settingState = { setting: { 'common.apiSource': 'user_api_a', 'player.playQuality': '320k' } }
const prefix = new Proxy({}, { get: (_, key) => `${String(key)}_` })

const buildData = () => loadModule('src/utils/data.ts', {
  '@/plugins/storage': storage,
  '@/config/constant': {
    DEFAULT_SETTING: {},
    LIST_IDS: new Proxy({}, { get: (_, key) => String(key) }),
    storageDataPrefix: prefix,
  },
  './common': { throttle: (fn) => fn },
  '../../package.json': { version: '1.9.7', versionCode: 110 },
  '@/store/setting/state': settingState,
})

const musicInfo = { id: 'song-1', source: 'kg', name: 'N', singer: 'S', meta: {} }

test('lx2 缓存 key 与版本/自定义源解耦，清理时只递增歌曲代次并挂起预取', async() => {
  store.clear()
  const data = buildData()
  await data.initSongCacheState()
  const base = data.getPlayCacheKey(musicInfo, '320k')
  assert.strictEqual(base, 'lx2:kg:320k:song-1:g0')
  assert.ok(!base.includes('1.9.7') && !base.includes('user_api_a'))

  const rotated = await data.rotateSongCacheGeneration(musicInfo)
  assert.strictEqual(rotated.oldGeneration, 0)
  assert.strictEqual(rotated.newGeneration, 1)
  assert.ok(rotated.oldKeys.includes('lx2:kg:320k:song-1:g0'))
  assert.ok(rotated.oldKeys.includes('lx2:kg:128k:song-1:g0'))
  assert.strictEqual(data.getPlayCacheKey(musicInfo, '320k'), 'lx2:kg:320k:song-1:g1')
  assert.strictEqual(data.isSongCacheSuppressed(musicInfo), true)
  assert.strictEqual(data.getPendingSongCacheCleanups().length, 1)

  await data.clearSongCacheSuppression(musicInfo)
  assert.strictEqual(data.isSongCacheSuppressed(musicInfo), false)
  const pending = data.getPendingSongCacheCleanups()
  await data.removePendingSongCacheCleanups(pending)
  assert.strictEqual(data.getPendingSongCacheCleanups().length, 0)
})

test('音质映射按自定义源隔离，可被单曲清理删除', async() => {
  store.clear()
  const data = buildData()
  await data.initSongCacheState()
  settingState.setting['common.apiSource'] = 'user_api_a'
  await data.saveQualityMapping(musicInfo, '320k', '128k')
  assert.strictEqual(await data.getQualityMapping(musicInfo, '320k'), '128k')
  settingState.setting['common.apiSource'] = 'user_api_b'
  assert.strictEqual(await data.getQualityMapping(musicInfo, '320k'), null)
  await data.clearQualityMappingByMusic(musicInfo)
  settingState.setting['common.apiSource'] = 'user_api_a'
  assert.strictEqual(await data.getQualityMapping(musicInfo, '320k'), null)
})

test('用户修改默认音质后旧的请求→实际映射立即失效', async() => {
  store.clear()
  const data = buildData()
  await data.initSongCacheState()
  settingState.setting['common.apiSource'] = 'user_api_a'
  settingState.setting['player.playQuality'] = '320k'
  await data.saveQualityMapping(musicInfo, '320k', '128k')
  assert.strictEqual(await data.getQualityMapping(musicInfo, '320k'), '128k')
  settingState.setting['player.playQuality'] = 'flac'
  assert.strictEqual(await data.getQualityMapping(musicInfo, '320k'), null)
})
