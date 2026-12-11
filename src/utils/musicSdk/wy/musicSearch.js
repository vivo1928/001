import { httpFetch } from '../../request'
import { sizeFormate, formatPlayTime } from '../../index'
import { eapiRequest } from './utils/index'

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,
  musicSearch(str, page, limit) {
    const searchRequest = eapiRequest('/api/search/song/list/page', {
      keyword: str,
      needCorrect: '1',
      channel: 'typing',
      offset: limit * (page - 1),
      scene: 'normal',
      total: page == 1,
      limit,
    })
    return searchRequest.promise.then(({ body }) => body).then((body) => {
      // eapi 偶发返回 200 的短错误体（真机日志里约 81 字节，code != 200），
      // 此时走旧版 web 搜索接口兜底，避免整个搜索页「加载失败」
      if (body && body.code === 200) return body
      return this.legacyMusicSearch(str, page, limit)
    }).catch(() => this.legacyMusicSearch(str, page, limit))
  },
  // 旧版 web 搜索接口（无需 eapi 加密，实测可用），返回旧格式 { result: { songs, songCount } }
  legacyMusicSearch(str, page, limit) {
    const offset = limit * (page - 1)
    return httpFetch('https://music.163.com/api/search/get/web?csrf_token=&s=' + encodeURIComponent(str) + '&type=1&offset=' + offset + '&limit=' + limit, {
      method: 'get',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Referer: 'https://music.163.com/',
        Cookie: 'os=pc; appver=8.9.33',
      },
    }).promise.then(({ body }) => body)
  },
  // 把旧接口返回的 song 映射成 App 内部结构（旧接口没有音质档位信息，只给 128k/320k 兜底）
  handleLegacyResult(songs) {
    if (!Array.isArray(songs)) return []
    return songs.map((song) => {
      if (!song || !song.id) return null
      const types = [{ type: '128k', size: null }, { type: '320k', size: null }]
      return {
        id: 'wy_' + song.id,
        singer: (song.artists || []).map((s) => s.name).join('、'),
        name: song.name,
        albumName: song.album?.name ?? '',
        albumId: String(song.album?.id ?? ''),
        source: 'wy',
        interval: formatPlayTime((song.duration || 0) / 1000),
        songmid: song.id,
        img: song.album?.picUrl ?? null,
        lrc: null,
        types,
        _types: { '128k': { size: null }, '320k': { size: null } },
        typeUrl: {},
      }
    }).filter(Boolean)
  },
  getSinger(singers) {
    let arr = []
    singers.forEach(singer => {
      arr.push(singer.name)
    })
    return arr.join('、')
  },
  handleResult(rawList) {
    // console.log(rawList)
    if (!rawList) return []
    return rawList.map(item => {
      item = item.baseInfo?.simpleSongData
      if (!item) return null

      const privilege = item.privilege
      // 无版权/权限数据时跳过该歌曲
      if (!privilege) return null

      const types = []
      const _types = {}
      let size

      if (privilege.maxBrLevel == 'hires') {
        size = item.hr ? sizeFormate(item.hr.size) : null
        types.push({ type: 'flac24bit', size })
        _types.flac24bit = {
          size,
        }
      }
      switch (privilege.maxbr) {
        case 999000:
          size = item.sq ? sizeFormate(item.sq.size) : null
          types.push({ type: 'flac', size })
          _types.flac = {
            size,
          }
        case 320000:
          size = item.h ? sizeFormate(item.h.size) : null
          types.push({ type: '320k', size })
          _types['320k'] = {
            size,
          }
        case 192000:
        case 128000:
          size = item.l ? sizeFormate(item.l.size) : null
          types.push({ type: '128k', size })
          _types['128k'] = {
            size,
          }
      }

      types.reverse()

      return {
        id: 'wy_' + item.id,
        singer: this.getSinger(item.ar ?? []),
        name: item.name,
        albumName: item.al?.name ?? '',
        albumId: item.al?.id ?? '',
        source: 'wy',
        interval: formatPlayTime(item.dt / 1000),
        songmid: item.id,
        img: item.al?.picUrl,
        lrc: null,
        types,
        _types,
        typeUrl: {},
      }
    }).filter(Boolean)
  },
  search(str, page = 1, limit, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    if (limit == null) limit = this.limit
    return this.musicSearch(str, page, limit).catch(() => {
      // 网络错误（超时/连接失败等），通过延迟重试机制重试
      return this.delayRetry(str, page, limit, retryNum)
    }).then(result => {
      let list
      let total
      if (result?.result?.songs) {
        // 旧版 web 搜索兜底返回
        list = this.handleLegacyResult(result.result.songs)
        total = result.result.songCount || list.length
      } else if (result?.code === 200) {
        list = this.handleResult(result.data?.resources ?? [])
        total = result.data?.totalCount || 0
      } else return this.delayRetry(str, page, limit, retryNum)

      if (list == null) return this.delayRetry(str, page, limit, retryNum)

      this.total = total
      this.page = page
      // 用调用方传入的 limit 计算分页（this.limit 仅作默认值），避免请求量与返回值不一致导致翻页错位
      this.allPage = Math.ceil(this.total / limit)

      return {
        list,
        allPage: this.allPage,
        limit,
        total: this.total,
        source: 'wy',
      }
      // return result.data
    })
  },

  /** 带延迟的重试，避免立即重试仍失败 */
  delayRetry(str, page, limit, retryNum) {
    return new Promise(resolve => setTimeout(resolve, 300 * retryNum)).then(() => this.search(str, page, limit, retryNum))
  },
}
