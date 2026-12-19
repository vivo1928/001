import { signRequest } from './utils'

const COMM = {
  _channelid: '0',
  _os_version: '6.2.9200-2',
  ct: '19',
  cv: '2151',
  guid: '1F70E520B2EAA7D25E11760783C53CA9',
  patch: '118',
  psrf_access_token_expiresAt: 0,
  psrf_qqaccess_token: '',
  psrf_qqopenid: '',
  psrf_qqunionid: '',
  tmeAppID: 'qqmusic',
  tmeLoginType: 0,
  uin: '0',
  wid: '7223299733393904640',
}

const getSearchId = () => {
  let guid = ''
  for (let i = 0; i < 32; i++) guid += Math.floor(Math.random() * 16).toString(16)
  return guid.toUpperCase() + String(Math.floor(Math.random() * 100000)).padStart(5, '0')
}

/**
 * iOS 同款：签名 musics.fcg + SearchCgiService.DoSearchForQQMusicDesktop。
 * 返回 req.data（含 body.<section>.list 与 meta.sum）；失败抛错由调用方回退旧接口。
 */
export const signedQqSearch = async(type, str, page, limit) => {
  const payload = {
    comm: COMM,
    req: {
      module: 'music.search.SearchCgiService',
      method: 'DoSearchForQQMusicDesktop',
      param: {
        query: str,
        num_per_page: limit,
        page_num: page,
        search_type: type,
        grp: 1,
        remoteplace: 'txt.newclient.top',
        searchid: getSearchId(),
      },
    },
  }
  const { body } = await signRequest(payload)
  if (!body || body.code !== 0 || !body.req || body.req.code !== 0) {
    throw new Error(`qq signed search invalid (code=${body?.code}, req=${body?.req?.code})`)
  }
  return body.req.data
}
