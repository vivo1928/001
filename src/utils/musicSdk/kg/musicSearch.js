import { httpFetch } from '../../request'
import { decodeName, formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '../utils'

export default {
  limit: 30,
  total: 0,
  page: 0,
  allPage: 1,
  musicSearch(str, page, limit) {
    const searchRequest = httpFetch(`https://songsearch.kugou.com/song_search_v2?keyword=${encodeURIComponent(str)}&page=${page}&pagesize=${limit}&userid=0&clientver=&platform=WebFilter&filter=2&iscorrection=1&privilege_filter=0&area_code=1`)
    return searchRequest.promise.then(({ body }) => body)
  },
  filterData(rawData) {
    const types = []
    const _types = {}
    if (rawData.FileSize !== 0) {
      let size = sizeFormate(rawData.FileSize)
      types.push({ type: '128k', size, hash: rawData.FileHash })
      _types['128k'] = {
        size,
        hash: rawData.FileHash,
      }
    }
    if (rawData.HQFileSize !== 0) {
      let size = sizeFormate(rawData.HQFileSize)
      types.push({ type: '320k', size, hash: rawData.HQFileHash })
      _types['320k'] = {
        size,
        hash: rawData.HQFileHash,
      }
    }
    if (rawData.SQFileSize !== 0) {
      let size = sizeFormate(rawData.SQFileSize)
      types.push({ type: 'flac', size, hash: rawData.SQFileHash })
      _types.flac = {
        size,
        hash: rawData.SQFileHash,
      }
    }
    if (rawData.ResFileSize !== 0) {
      let size = sizeFormate(rawData.ResFileSize)
      types.push({ type: 'flac24bit', size, hash: rawData.ResFileHash })
      _types.flac24bit = {
        size,
        hash: rawData.ResFileHash,
      }
    }
    return {
      id: 'kg_' + rawData.Audioid,
      singer: decodeName(formatSingerName(rawData.Singers, 'name')),
      name: decodeName(`${rawData.OriSongName}${rawData.Suffix ? ` ${rawData.Suffix}` : ''}`),
      albumName: decodeName(rawData.AlbumName),
      albumId: rawData.AlbumID,
      songmid: rawData.Audioid,
      source: 'kg',
      interval: formatPlayTime(rawData.Duration),
      _interval: rawData.Duration,
      img: null,
      lrc: null,
      otherSource: null,
      hash: rawData.FileHash,
      types,
      _types,
      typeUrl: {},
    }
  },
  handleResult(rawData) {
    const ids = new Set()
    // 同名同歌手的多个 hash（不同音质/不同音源拷贝）在酷狗搜索里会重复返回，
    // 之前只按 hash 去重，导致第一页大量「同一首歌」占满，看起来像乱序。
    // 这里按「歌名 + 歌手」再合并一次，并保留第一个（酷狗返回顺序本身就是热度）。
    const byName = new Map()
    const list = []
    const add = (raw) => {
      const hashKey = raw.Audioid + raw.FileHash
      if (ids.has(hashKey)) return
      ids.add(hashKey)
      const api = this.filterData(raw)
      const nameKey = api.name.toLowerCase() + '|' + api.singer.toLowerCase()
      const exist = byName.get(nameKey)
      if (exist) {
        // 合并音质选项：同一首歌的不同 hash 里可能有的带无损、有的只有 320k
        for (const t of api.types) {
          if (!exist._types[t.type]) {
            exist.types.push(t)
            exist._types[t.type] = t
          }
        }
        if (!exist.hash && api.hash) exist.hash = api.hash
        return
      }
      byName.set(nameKey, api)
      list.push(api)
    }
    rawData.forEach(item => {
      add(item)
      for (const childItem of item.Grp ?? []) add(childItem)
    })
    return list
  },
  search(str, page = 1, limit, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    if (limit == null) limit = this.limit
    // http://newlyric.kuwo.cn/newlyric.lrc?62355680
    return this.musicSearch(str, page, limit).catch(() => {
      // 网络错误（超时/连接失败等），通过延迟重试机制重试
      return this.delayRetry(str, page, limit, retryNum)
    }).then(result => {
      if (!result || result.error_code !== 0) return this.delayRetry(str, page, limit, retryNum)
      const list = this.handleResult(result.data?.lists ?? [])

      if (list == null) return this.delayRetry(str, page, limit, retryNum)

      this.total = result.data?.total ?? 0
      this.page = page
      this.allPage = Math.ceil(this.total / limit)

      return Promise.resolve({
        list,
        allPage: this.allPage,
        limit,
        total: this.total,
        source: 'kg',
      })
    })
  },

  /** 带延迟的重试，避免立即重试仍失败 */
  delayRetry(str, page, limit, retryNum) {
    return new Promise(resolve => setTimeout(resolve, 300 * retryNum)).then(() => this.search(str, page, limit, retryNum))
  },
}
