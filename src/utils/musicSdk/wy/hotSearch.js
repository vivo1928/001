import { eapiRequest } from './utils/index'
import { httpFetch } from '../../request'
import { withNewFirst } from '../fallback'

export default {
  _requestObj: null,
  async getList(retryNum = 0) {
    if (this._requestObj) this._requestObj.cancelHttp()
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    // iOS 新接口优先：普通 GET search/chart/detail；失败回退旧 eapi
    return withNewFirst('wy hotword', async() => {
      const { body, statusCode } = await httpFetch('https://music.163.com/api/search/chart/detail?id=' + encodeURIComponent('HOT_SEARCH_SONG#@#'), {
        timeout: 6000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
          Referer: 'https://music.163.com/',
          Origin: 'https://music.163.com',
        },
      }).promise
      if (statusCode != 200 || !body || body.code !== 200 || !body.data || !Array.isArray(body.data.itemList)) throw new Error('wy hotword new invalid')
      return { source: 'wy', list: this.filterList(body.data.itemList) }
    }, async() => {
      const _requestObj = eapiRequest('/api/search/chart/detail', { id: 'HOT_SEARCH_SONG#@#' })
      const { body, statusCode } = await _requestObj.promise
      if (statusCode != 200 || body.code !== 200) throw new Error('获取热搜词失败')
      return { source: 'wy', list: this.filterList(body.data.itemList) }
    }, r => !r.list.length)
  },
  filterList(rawList) {
    return rawList.map(item => item.searchWord)
  },
}
