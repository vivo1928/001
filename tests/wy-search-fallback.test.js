const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')
const { indexMock, makeHttpFetchMock } = require('./helpers/mocks')

// 主路径：eapi 返回短错误体（真机日志里约 81 字节、code != 200）时，应回落到旧版 web 搜索
const eapiFail = () => ({ promise: Promise.resolve({ body: { code: 400, msg: 'eapi error' } }) })

const loadSearch = (eapiImpl, legacyImpl) => {
  const httpFetch = makeHttpFetchMock(legacyImpl)
  const mod = loadModule('src/utils/musicSdk/wy/musicSearch.js', {
    '../../request': { httpFetch },
    '../../index': indexMock,
    './utils/index': { eapiRequest: eapiImpl },
  }).default
  return { mod, httpFetch }
}

test('eapi 搜索返回错误体时回落旧接口，并映射成 App 可用结构', async() => {
  const legacySongs = [{
    id: 3469027121,
    name: '我不难过',
    duration: 298106,
    artists: [{ id: 4292, name: '李荣浩' }],
    album: { id: 413624179, name: '我不难过' },
  }]
  const { mod, httpFetch } = loadSearch(eapiFail, () => ({
    statusCode: 200,
    body: { code: 200, result: { songs: legacySongs, songCount: 1 } },
  }))
  const result = await mod.search('我不难过 李荣浩', 1, 30)
  assert.equal(httpFetch.calls.length, 1)
  assert.match(httpFetch.calls[0].url, /api\/search\/get\/web/)
  assert.equal(result.source, 'wy')
  assert.equal(result.list.length, 1)
  assert.equal(result.list[0].name, '我不难过')
  assert.equal(result.list[0].singer, '李荣浩')
  assert.equal(result.list[0].songmid, 3469027121)
  assert.deepEqual(result.list[0].types.map(t => t.type), ['128k', '320k'])
  assert.equal(result.total, 1)
})

test('eapi 网络异常时同样回落旧接口', async() => {
  const { mod } = loadSearch(
    () => ({ promise: Promise.reject(new Error('network down')) }),
    () => ({ statusCode: 200, body: { code: 200, result: { songs: [{ id: 1, name: 'A', duration: 60000, artists: [{ name: 'B' }], album: { name: 'C' } }], songCount: 1 } } }),
  )
  const result = await mod.search('A B', 1, 30)
  assert.equal(result.list.length, 1)
  assert.equal(result.list[0].id, 'wy_1')
})

test('eapi 正常时不做旧接口兜底，仍按原结构解析', async() => {
  const { mod, httpFetch } = loadSearch(
    () => ({
      promise: Promise.resolve({
        body: {
          code: 200,
          data: {
            totalCount: 3,
            resources: [{
              baseInfo: {
                simpleSongData: {
                  id: 42,
                  name: '歌',
                  dt: 180000,
                  ar: [{ name: '歌手' }],
                  al: { id: 7, name: '专辑', picUrl: 'http://x/a.jpg' },
                  privilege: { maxbr: 320000, maxBrLevel: 'exhigh' },
                  h: { size: 1024 },
                  l: { size: 512 },
                },
              },
            }],
          },
        },
      }),
    }),
    () => { throw new Error('不应该调用旧接口') },
  )
  const result = await mod.search('歌 歌手', 1, 30)
  assert.equal(httpFetch.calls.length, 0)
  assert.equal(result.list.length, 1)
  assert.equal(result.list[0].name, '歌')
  assert.equal(result.total, 3)
})
