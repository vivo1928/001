const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')

const build = () => loadModule('src/core/music/utils.ts', {
  '@/utils/musicSdk': { default: {}, findMusic: async() => [] },
  '@/utils/data': { getMusicUrl: async() => '', getPlayerLyric: async() => null },
  '@/utils': { langS2T: s => s, toNewMusicInfo: x => x, toOldMusicInfo: x => x },
  '@/utils/tools': { assertApiSupport: () => true },
  '@/store/setting/state': { setting: { 'common.apiSource': 'user_api_1', 'player.playQuality': '320k' }, default: { setting: { 'common.apiSource': 'user_api_1', 'player.playQuality': '320k' } } },
  '@/utils/message': { requestMsg: {} },
  'react-native-background-timer': { setTimeout: () => 0, clearTimeout: () => {} },
  '@/utils/musicSdk/api-source': { apis: () => ({}) },
  '@/utils/musicSdk/utils': { extendQualityTypes: () => {} },
})

global.lx = { qualityList: { tx: ['128k', '320k', 'flac', 'master'] } }

test('临时音质只对设置它的那首歌生效，不会泄漏到预取/其它歌', () => {
  const mod = build()
  const current = { id: 'songA', source: 'tx', meta: { _qualitys: {} } }
  const upcoming = { id: 'songB', source: 'tx', meta: { _qualitys: {} } }
  mod.setTempPlayQuality('128k', 'songA')
  assert.strictEqual(mod.getPlayQuality('320k', current), '128k', '当前歌保留降级后的临时音质')
  assert.strictEqual(mod.getPlayQuality('320k', upcoming), '320k', '其它歌必须按设置 320k，不能被带成 128k')
  mod.clearTempPlayQuality()
  assert.strictEqual(mod.getPlayQuality('320k', current), '320k')
})
