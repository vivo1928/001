import { httpFetch } from '../../request'
import { withNewFirst } from '../fallback'

export default {
  _requestObj: null,
  async getList(retryNum = 0) {
    if (this._requestObj) this._requestObj.cancelHttp()
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    // iOS 新接口优先：https jadeite v3 hotword；失败回退旧 :7090 接口
    return withNewFirst('mg hotword', async() => {
      const { body, statusCode } = await httpFetch('https://jadeite.migu.cn/music_search/v3/search/hotword', {
        timeout: 6000,
        headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://m.music.migu.cn/', channel: '0146921' },
      }).promise
      if (statusCode != 200 || !body || body.code !== '000000' || !body.data || !Array.isArray(body.data.hotwords)) throw new Error('mg hotword new invalid')
      return { source: 'mg', list: this.filterList(body.data.hotwords[0]?.hotwordList || []) }
    }, async() => {
      const _requestObj = httpFetch('http://jadeite.migu.cn:7090/music_search/v3/search/hotword')
      const { body, statusCode } = await _requestObj.promise
      if (statusCode != 200 || body.code !== '000000') throw new Error('获取热搜词失败')
      return { source: 'mg', list: this.filterList(body.data.hotwords[0].hotwordList) }
    }, r => !r.list.length)
  },
  filterList(rawList) {
    return rawList.filter(item => item.resourceType == 'song').map(item => item.word)
  },
}
