const { eapiRequest } = require('./utils/index')
const { httpFetch } = require('../../request')

const filterData = (rawList) => {
  if (!rawList || !Array.isArray(rawList)) return []
  return rawList.map(item => ({
    id: String(item.id),
    name: item.name || '',
    img: item.picUrl || item.img1v1Url || item.cover || '',
    source: 'wy',
    song_count: item.musicSize || 0,
    album_count: item.albumSize || 0,
    alias: (item.alias || []).join('、')
  }))
}

const searchOld = async (str, page = 1, limit = 20, retryNum = 0) => {
  if (retryNum > 2) return { list: [], allPage: 0, limit, total: 0, source: 'wy' }

  try {
    const requestObj = eapiRequest('/api/cloudsearch/pc', {
      s: str,
      type: 100, // 100: 歌手
      limit,
      total: page == 1,
      offset: limit * (page - 1),
    })
    const resp = await requestObj.promise
    const result = resp.body

    if (!result || result.code !== 200) {
      return searchOld(str, page, limit, retryNum + 1)
    }

    const rawList = result.result ? (result.result.artists || []) : []
    const list = filterData(rawList)
    const total = result.result ? (result.result.artistCount || 0) : 0
    const allPage = Math.ceil(total / limit)

    if (!list.length && retryNum < 2) return searchOld(str, page, limit, retryNum + 1)

    return { list, allPage, limit, total, source: 'wy' }
  } catch (err) {
    return searchOld(str, page, limit, retryNum + 1)
  }
}

// iOS 新接口优先：普通 GET cloudsearch/pc（失败回退旧 eapi）
const search = async (str, page = 1, limit = 20) => {
  try {
    const qs = `s=${encodeURIComponent(str)}&type=100&limit=${limit}&total=${page == 1}&offset=${limit * (page - 1)}`
    const { body } = await httpFetch('https://music.163.com/api/cloudsearch/pc?' + qs, {
      timeout: 6000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
        Referer: 'https://music.163.com/',
        Origin: 'https://music.163.com',
      },
    }).promise
    if (!body || body.code !== 200 || !body.result) throw new Error('wy singer plain invalid')
    const list = filterData(body.result.artists || [])
    const total = body.result.artistCount || 0
    if (!list.length && page == 1) throw new Error('wy singer plain empty')
    return { list, allPage: Math.ceil(total / limit), limit, total, source: 'wy' }
  } catch (err) {
    console.log('[wy singerSearch] plain GET failed, fallback eapi:', err?.message ?? String(err))
    return searchOld(str, page, limit)
  }
}

module.exports = { search }