import { getData, saveData, getAllKeys, removeDataMultiple, saveDataMultiple, removeData, getDataMultiple } from '@/plugins/storage'
import { DEFAULT_SETTING, LIST_IDS, storageDataPrefix, type NAV_ID_Type } from '@/config/constant'
import { throttle } from './common'
import { versionCode } from '../../package.json'
import settingState from '@/store/setting/state'
// import { gzip, ungzip } from '@/utils/nativeModules/gzip'
// import { readFile, writeFile, temporaryDirectoryPath, unlink } from '@/utils/fs'
// import { isNotificationsEnabled, openNotificationPermissionActivity, shareText } from '@/utils/nativeModules/utils'
// import { i18n } from '@/plugins/i18n'
// import musicSdk from '@/utils/musicSdk'

const fontSizeKey = storageDataPrefix.fontSize
const themeKey = storageDataPrefix.theme
const playInfoStorageKey = storageDataPrefix.playInfo
const userListKey = storageDataPrefix.userList
const viewPrevStateKey = storageDataPrefix.viewPrevState
const listScrollPositionKey = storageDataPrefix.listScrollPosition
const listUpdateInfoKey = storageDataPrefix.listUpdateInfo
const ignoreVersionKey = storageDataPrefix.ignoreVersion
const ignoreVersionFailTipTimeKey = storageDataPrefix.ignoreVersionFailTipTimeKey
const searchSettingKey = storageDataPrefix.searchSetting
const searchHistoryListKey = storageDataPrefix.searchHistoryList
const songListSettingKey = storageDataPrefix.songListSetting
const leaderboardSettingKey = storageDataPrefix.leaderboardSetting
const listPrevSelectIdKey = storageDataPrefix.listPrevSelectId
const syncAuthKeyPrefix = storageDataPrefix.syncAuthKey
const syncHostPrefix = storageDataPrefix.syncHost
const syncHostHistoryPrefix = storageDataPrefix.syncHostHistory
const listPrefix = storageDataPrefix.list
const dislikeListPrefix = storageDataPrefix.dislikeList
const userApiPrefix = storageDataPrefix.userApi
const openStoragePathPrefix = storageDataPrefix.openStoragePath
const selectedManagedFolderPrefix = storageDataPrefix.selectedManagedFolder

// const defaultListKey = listPrefix + 'default'
// const loveListKey = listPrefix + 'love'

let listPosition: LX.List.ListPositionInfo
let listPrevSelectId: string
let listUpdateInfo: LX.List.ListUpdateInfo

let searchSetting: typeof DEFAULT_SETTING['search']
let songListSetting: typeof DEFAULT_SETTING['songList']
let leaderboardSetting: typeof DEFAULT_SETTING['leaderboard']
let searchHistoryList: string[]

const saveListPositionThrottle = throttle(() => {
  void saveData(listScrollPositionKey, listPosition)
}, 1000)
const saveSearchSettingThrottle = throttle(() => {
  void saveData(searchSettingKey, searchSetting)
}, 1000)
const saveSearchHistoryThrottle = throttle(() => {
  void saveData(searchHistoryListKey, searchHistoryList)
}, 1000)
const saveSongListSettingThrottle = throttle(() => {
  void saveData(songListSettingKey, songListSetting)
}, 1000)
const saveLeaderboardSettingThrottle = throttle(() => {
  void saveData(leaderboardSettingKey, leaderboardSetting)
}, 1000)
const saveViewPrevStateThrottle = throttle((state) => {
  void saveData(viewPrevStateKey, state)
}, 1000)

export const getFontSize = async() => (await getData<number>(fontSizeKey) ?? 1)
export const saveFontSize = async(size: number) => {
  await saveData(fontSizeKey, size)
}

export const getUserTheme = async() => (await getData<LX.Theme[]>(themeKey) ?? [])
export const saveUserTheme = async(themes: LX.Theme[]) => {
  await saveData(themeKey, themes)
}


const initPosition = async() => {
  // eslint-disable-next-line require-atomic-updates
  listPosition ??= await getData(listScrollPositionKey) ?? {}
}
export const getListPosition = async(id: string): Promise<number> => {
  await initPosition()
  return listPosition[id] ?? 0
}
export const saveListPosition = async(id: string, position?: number) => {
  await initPosition()
  listPosition[id] = position ?? 0
  saveListPositionThrottle()
}
export const removeListPosition = async(id: string) => {
  await initPosition()
  delete listPosition[id]
  saveListPositionThrottle()
}
export const overwriteListPosition = async(ids: string[]) => {
  await initPosition()
  const removedIds = []
  for (const id of Object.keys(listPosition)) {
    if (ids.includes(id)) continue
    removedIds.push(id)
  }
  for (const id of removedIds) delete listPosition[id]
  saveListPositionThrottle()
}

const saveListPrevSelectIdThrottle = throttle(() => {
  void saveData(listPrevSelectIdKey, listPrevSelectId)
}, 200)
export const getListPrevSelectId = async() => {
  // eslint-disable-next-line require-atomic-updates
  listPrevSelectId ??= await getData(listPrevSelectIdKey) ?? LIST_IDS.DEFAULT
  return listPrevSelectId || LIST_IDS.DEFAULT
}
export const saveListPrevSelectId = (id: string) => {
  listPrevSelectId = id
  saveListPrevSelectIdThrottle()
}

const saveListUpdateInfoThrottle = throttle(() => {
  void saveData(listUpdateInfoKey, listUpdateInfo)
}, 1000)

const initListUpdateInfo = async() => {
  // eslint-disable-next-line require-atomic-updates
  listUpdateInfo ??= await getData(listUpdateInfoKey) ?? {}
}
export const getListUpdateInfo = async() => {
  await initListUpdateInfo()
  return listUpdateInfo
}
export const saveListUpdateInfo = async(info: LX.List.ListUpdateInfo) => {
  await initListUpdateInfo()
  listUpdateInfo = info
  saveListUpdateInfoThrottle()
}
export const setListAutoUpdate = async(id: string, enable: boolean) => {
  await initListUpdateInfo()
  const targetInfo = listUpdateInfo[id] ?? { updateTime: 0, isAutoUpdate: false }
  targetInfo.isAutoUpdate = enable
  listUpdateInfo[id] = targetInfo
  saveListUpdateInfoThrottle()
}
export const setListUpdateTime = async(id: string, time: number) => {
  await initListUpdateInfo()
  const targetInfo = listUpdateInfo[id] ?? { updateTime: 0, isAutoUpdate: false }
  targetInfo.updateTime = time
  listUpdateInfo[id] = targetInfo
  saveListUpdateInfoThrottle()
}
// export const setListUpdateInfo = (id, { updateTime, isAutoUpdate }) => {
//   listUpdateInfo[id] = { updateTime, isAutoUpdate }
//   saveListUpdateInfo()
// }
export const removeListUpdateInfo = async(id: string) => {
  await initListUpdateInfo()
  delete listUpdateInfo[id]
  saveListUpdateInfoThrottle()
}
export const overwriteListUpdateInfo = async(ids: string[]) => {
  await initListUpdateInfo()
  const removedIds = []
  for (const id of Object.keys(listUpdateInfo)) {
    if (ids.includes(id)) continue
    removedIds.push(id)
  }
  for (const id of removedIds) delete listUpdateInfo[id]
  saveListUpdateInfoThrottle()
}

let ignoreVersion: string | null
export const saveIgnoreVersion = (version: string | null) => {
  ignoreVersion = version
  if (version == null) {
    void removeData(ignoreVersionKey)
  } else {
    void saveData(ignoreVersionKey, version)
  }
}
// 获取忽略更新的版本号
export const getIgnoreVersion = async() => {
  // eslint-disable-next-line require-atomic-updates
  if (ignoreVersion === undefined) ignoreVersion = (await getData<string | null>(ignoreVersionKey)) ?? null
  return ignoreVersion
}

let ignoreVersionFailTipTime: number | null
export const saveIgnoreVersionFailTipTime = (time: number | null) => {
  ignoreVersionFailTipTime = time
  if (time == null) {
    void removeData(ignoreVersionFailTipTimeKey)
  } else {
    void saveData(ignoreVersionFailTipTimeKey, time)
  }
}
// 获取忽略更新的版本号
export const getIgnoreVersionFailTipTime = async() => {
  // eslint-disable-next-line require-atomic-updates
  if (ignoreVersionFailTipTime === undefined) ignoreVersionFailTipTime = (await getData<number | null>(ignoreVersionFailTipTimeKey))
  return ignoreVersionFailTipTime ?? 0
}

let openStoragePath: string | null = ''
export const saveOpenStoragePath = async(path: string) => {
  if (path) {
    openStoragePath = path
    await saveData(openStoragePathPrefix, path)
  } else {
    if (!openStoragePath) return
    openStoragePath = null
    await removeData(openStoragePathPrefix)
  }
}
// 获取上次打开的存储路径
export const getOpenStoragePath = async() => {
  if (openStoragePath === '') {
    // eslint-disable-next-line require-atomic-updates
    openStoragePath = await getData<string | null>(openStoragePathPrefix)
  }
  return openStoragePath
}

export const getSearchSetting = async() => {
  // eslint-disable-next-line require-atomic-updates
  searchSetting ??= await getData(searchSettingKey) ?? { ...DEFAULT_SETTING.search }
  return { ...searchSetting }
}
export const saveSearchSetting = async(setting: Partial<typeof DEFAULT_SETTING['search']>) => {
  if (!searchSetting) await getSearchSetting()
  let requiredSave = false
  if (setting.source && searchSetting.source != setting.source) requiredSave = true
  if (setting.type && searchSetting.type != setting.type) requiredSave = true
  if (setting.temp_source && searchSetting.temp_source != setting.temp_source) requiredSave = true

  if (!requiredSave) return
  searchSetting = Object.assign(searchSetting, setting)
  saveSearchSettingThrottle()
}

export const getSearchHistory = async() => {
  // eslint-disable-next-line require-atomic-updates
  searchHistoryList ??= await getData(searchHistoryListKey) ?? []
  return [...searchHistoryList]
}
export const saveSearchHistory = async(historyList: typeof searchHistoryList) => {
  // if (!searchHistoryList) await getSearchHistory()
  searchHistoryList = historyList
  saveSearchHistoryThrottle()
}

export const getSongListSetting = async() => {
  // eslint-disable-next-line require-atomic-updates
  songListSetting ??= await getData(songListSettingKey) ?? { ...DEFAULT_SETTING.songList }
  return { ...songListSetting }
}
export const saveSongListSetting = async(setting: Partial<typeof DEFAULT_SETTING['songList']>) => {
  if (!songListSetting) await getSongListSetting()
  songListSetting = Object.assign(songListSetting, setting)
  saveSongListSettingThrottle()
}

export const getLeaderboardSetting = async() => {
  // eslint-disable-next-line require-atomic-updates
  leaderboardSetting ??= await getData(leaderboardSettingKey) ?? { ...DEFAULT_SETTING.leaderboard }
  return { ...leaderboardSetting }
}
export const saveLeaderboardSetting = async(setting: Partial<typeof DEFAULT_SETTING['leaderboard']>) => {
  if (!leaderboardSetting) await getLeaderboardSetting()
  leaderboardSetting = Object.assign(leaderboardSetting, setting)
  saveLeaderboardSettingThrottle()
}

export const getViewPrevState = async() => {
  return (await getData<{ id: NAV_ID_Type }>(viewPrevStateKey)) ?? { ...DEFAULT_SETTING.viewPrevState }
}
export const saveViewPrevState = (state: { id: NAV_ID_Type }) => {
  saveViewPrevStateThrottle(state)
}


const idFixRxp = /\.0$/
/**
 * 获取用户列表
 */
export const getUserLists = async(): Promise<LX.List.UserListInfo[]> => {
  const list = await getData<LX.List.UserListInfo[]>(userListKey) ?? []
  for (const info of list) {
    // 兼容v2.3.0之前版本PC端插入数字类型的ID导致其意外在末尾追加 .0 的问题
    if (info.sourceListId?.endsWith?.('.0')) {
      info.sourceListId = info.sourceListId.replace(idFixRxp, '')
    }
  }
  return list
}

/**
 * 保存用户列表
 * @param listInfo
 */
export const saveUserList = async(listInfo: LX.List.UserListInfo[]) => {
  await saveData(userListKey, listInfo)
}

/**
 * 获取列表内歌曲
 * @param listId 列表id
 * @returns
 */
export const getListMusics = async(listId: string): Promise<LX.Music.MusicInfo[]> => {
  const list = await getData<LX.Music.MusicInfo[]>(listPrefix + listId)
  return list ?? []
}

/**
 * 保存列表内歌曲
 * @param listData 列表数据
 */
export const saveListMusics = async(listData: Array<{ id: string, musics: LX.Music.MusicInfo[] }>) => {
  if (listData.length > 1) {
    await saveDataMultiple(listData.map(list => ([listPrefix + list.id, list.musics])))
  } else {
    const list = listData[0]
    await saveData(listPrefix + list.id, list.musics)
  }
}

/**
 * 移除歌曲列表
 * @param ids
 */
export const removeListMusics = async(ids: string[]): Promise<void> => {
  if (ids.length > 1) {
    await removeDataMultiple(ids.map(id => {
      // delete global.lx.listScrollPosition[id]
      // delete global.lx.listSort[id]
      return listPrefix + id
    }))
  } else {
    await removeData(listPrefix + ids[0])
  }
  // await saveData(listSortPrefix, global.lx.listSort)
  // delaySaveListScrollPosition(global.lx.listScrollPosition)
}


// 播放链接缓存/音质映射的命名空间：app 版本 + 当前激活的自定义源 id。
// 音频缓存不再使用它；音频缓存只按歌曲身份、音质和歌曲缓存代次生成。
export const getPlayCacheNamespace = () => {
  const apiSource = String(settingState.setting['common.apiSource'] || '')
  return 'v' + versionCode + '_' + encodeURIComponent(apiSource)
}

interface SongCacheCleanupEntry {
  source: string
  id: string
  keys: string[]
}
interface SongCacheState {
  generations: Record<string, number>
  pending: SongCacheCleanupEntry[]
  /** 清理后暂停自动预取的歌曲；只有用户真正切换到它时才解除。 */
  suppressed: string[]
}

const SONG_CACHE_STATE_KEY = 'lx2_song_cache_state'
let songCacheState: SongCacheState = { generations: {}, pending: [], suppressed: [] }
let songCacheStateLoaded = false
let songCacheStateSaveChain: Promise<void> = Promise.resolve()

const getSongCacheId = (musicInfo: LX.Music.MusicInfo) => `${musicInfo.source}:${musicInfo.id}`
export const initSongCacheState = async() => {
  if (songCacheStateLoaded) return
  try {
    const saved = await getData<Partial<SongCacheState>>(SONG_CACHE_STATE_KEY)
    if (saved && typeof saved === 'object') {
      if (saved.generations && typeof saved.generations === 'object') {
        const generations: Record<string, number> = {}
        for (const [key, value] of Object.entries(saved.generations)) {
          const n = Number(value)
          if (Number.isFinite(n) && n >= 0) generations[key] = Math.floor(n)
        }
        songCacheState.generations = generations
      }
      if (Array.isArray(saved.pending)) {
        songCacheState.pending = saved.pending
          .filter(item => item && typeof item.source === 'string' && typeof item.id === 'string' && Array.isArray(item.keys))
          .map(item => ({
            source: item.source,
            id: item.id,
            keys: item.keys.filter((key: unknown) => typeof key === 'string'),
          }))
      }
      if (Array.isArray(saved.suppressed)) {
        songCacheState.suppressed = saved.suppressed.filter((key: unknown): key is string => typeof key === 'string')
      }
    }
  } catch (err) {
    console.log('[cache] load song cache state failed:', (err as Error)?.message)
  }
  songCacheStateLoaded = true
}
const persistSongCacheState = () => {
  const snapshot: SongCacheState = {
    generations: { ...songCacheState.generations },
    pending: songCacheState.pending.map(item => ({ source: item.source, id: item.id, keys: [...item.keys] })),
    suppressed: [...songCacheState.suppressed],
  }
  songCacheStateSaveChain = songCacheStateSaveChain
    .then(() => saveData(SONG_CACHE_STATE_KEY, snapshot))
    .catch((err) => {
      console.log('[cache] save song cache state failed:', (err as Error)?.message)
    })
  return songCacheStateSaveChain
}

export const getSongCacheGeneration = (musicInfo: LX.Music.MusicInfo) =>
  songCacheState.generations[getSongCacheId(musicInfo)] || 0

const buildPlayCacheKey = (musicInfo: LX.Music.MusicInfo, quality: LX.Quality, generation: number) =>
  ['lx2', encodeURIComponent(musicInfo.source), encodeURIComponent(quality), encodeURIComponent(musicInfo.id), 'g' + generation].join(':')

// 音频缓存 key：只跟歌曲身份、实际音质和"本歌曲的清理代次"有关。
// 不包含 app 版本、自定义源 id、签名 URL；升级/换源后继续命中。
// 清理当前歌曲时只递增该歌曲代次：当前播放继续使用旧代次文件，切回来时查新代次而重新取链。
export const getPlayCacheKey = (musicInfo: LX.Music.MusicInfo, quality: LX.Quality) =>
  buildPlayCacheKey(musicInfo, quality, getSongCacheGeneration(musicInfo))

export const rotateSongCacheGeneration = async(musicInfo: LX.Music.MusicInfo) => {
  const cacheId = getSongCacheId(musicInfo)
  const oldGeneration = songCacheState.generations[cacheId] || 0
  const newGeneration = oldGeneration + 1
  songCacheState.generations[cacheId] = newGeneration
  // 一次性清掉该歌曲所有音质的旧代次；待切歌后再交给原生删除，避免打断当前播放。
  const oldKeys = allQualityNames.map(q => buildPlayCacheKey(musicInfo, q, oldGeneration))
  songCacheState.pending.push({
    source: String(musicInfo.source),
    id: String(musicInfo.id),
    keys: oldKeys,
  })
  if (!songCacheState.suppressed.includes(cacheId)) songCacheState.suppressed.push(cacheId)
  await persistSongCacheState()
  return { oldGeneration, newGeneration, oldKeys }
}

export const isSongCacheSuppressed = (musicInfo: LX.Music.MusicInfo) =>
  songCacheState.suppressed.includes(getSongCacheId(musicInfo))

export const clearSongCacheSuppression = async(musicInfo: LX.Music.MusicInfo) => {
  const cacheId = getSongCacheId(musicInfo)
  if (!songCacheState.suppressed.includes(cacheId)) return
  songCacheState.suppressed = songCacheState.suppressed.filter(key => key !== cacheId)
  await persistSongCacheState()
}

export const getPendingSongCacheCleanups = (): SongCacheCleanupEntry[] =>
  songCacheState.pending.map(item => ({ source: item.source, id: item.id, keys: [...item.keys] }))

export const removePendingSongCacheCleanups = async(entries: SongCacheCleanupEntry[]) => {
  if (!entries.length) return
  const removeSet = new Set(entries.map(item => `${item.source}|${item.id}|${item.keys.join(',')}`))
  songCacheState.pending = songCacheState.pending.filter(item => !removeSet.has(`${item.source}|${item.id}|${item.keys.join(',')}`))
  await persistSongCacheState()
}

// 音质映射：请求音质 → 实际音质。按 app 版本、当前自定义源、默认播放音质隔离：
// 升级、换源、用户在设置里改默认音质后都会重新验证目标音质，不再被旧的 320→128 映射锁死。
const getQualityMapBaseKey = (musicInfo: LX.Music.MusicInfo) =>
  `lx2_quality_map_${encodeURIComponent(musicInfo.source)}_${encodeURIComponent(musicInfo.id)}_`
const getQualityMapStorageKey = (musicInfo: LX.Music.MusicInfo) =>
  `${getQualityMapBaseKey(musicInfo)}${encodeURIComponent(String(settingState.setting['player.playQuality'] || ''))}_${encodeURIComponent(getPlayCacheNamespace())}`
const getCurrentApiSource = () => String(settingState.setting['common.apiSource'] || '')
const qualityMappingMemory = new Map<string, LX.Quality | null>()
const qualityMappingMemoryKey = (key: string, requested: LX.Quality) => `${key}|${requested}`
export const getQualityMapping = async(musicInfo: LX.Music.MusicInfo, requested: LX.Quality): Promise<LX.Quality | null> => {
  const key = getQualityMapStorageKey(musicInfo)
  const memKey = qualityMappingMemoryKey(key, requested)
  if (qualityMappingMemory.has(memKey)) return qualityMappingMemory.get(memKey) ?? null
  try {
    const map = await getData<Record<string, Record<string, string>>>(key)
    const actual = map?.[getCurrentApiSource()]?.[requested]
    const value = actual && actual !== requested && qualityNameSet.has(actual) ? actual as LX.Quality : null
    if (qualityMappingMemory.size > 500) qualityMappingMemory.clear()
    qualityMappingMemory.set(memKey, value)
    return value
  } catch (err) {
    return null
  }
}
export const saveQualityMapping = async(musicInfo: LX.Music.MusicInfo, requested: LX.Quality, actual: LX.Quality) => {
  if (!actual) return
  const key = getQualityMapStorageKey(musicInfo)
  const memKey = qualityMappingMemoryKey(key, requested)
  try {
    const map = await getData<Record<string, Record<string, string>>>(key) || {}
    const apiSource = getCurrentApiSource()
    if (!map[apiSource]) map[apiSource] = {}
    if (requested === actual) {
      // 源重新拿到了目标音质，删除旧的降级映射，避免以后缓存淘汰时又回退到旧档。
      if (map[apiSource][requested] === undefined) {
        qualityMappingMemory.set(memKey, null)
        return
      }
      delete map[apiSource][requested]
      qualityMappingMemory.set(memKey, null)
    } else {
      map[apiSource][requested] = actual
      if (qualityMappingMemory.size > 500) qualityMappingMemory.clear()
      qualityMappingMemory.set(memKey, actual)
    }
    await saveData(key, map)
  } catch (err) {}
}
export const clearQualityMappingByMusic = async(musicInfo: LX.Music.MusicInfo) => {
  const base = getQualityMapBaseKey(musicInfo)
  const keys = (await getAllKeys()).filter(key => key.startsWith(base))
  if (keys.length) await removeDataMultiple(keys)
  qualityMappingMemory.clear()
}

// cacheKey 由 getMusicUrl 随解析结果显式返回并沿播放链路（setResource → playMusic →
// handlePlayMusic → buildTracks）传递，不再经内存 Map 侧信道取用：
// 侧信道会被防抖窗口内的其他解析（预加载/切音质）覆盖，导致 track.cacheKey 与实际链接错配。

// URL 缓存 TTL：播放链接是短时签名 URL，过期后 CDN 返回 403 导致缓冲中
const musicUrlTTL = 30 * 60 * 1000
// 自定义音源（user_api_）返回的链接签名更短（酷狗/咪咕/QQ 等依赖自定义源），5 分钟内才可信
const musicUrlTTLUserApi = 5 * 60 * 1000
const getMusicUrlTTL = (musicInfo: LX.Music.MusicInfo) =>
  musicInfo.source.startsWith('user_api_') ? musicUrlTTLUserApi : musicUrlTTL

// 播放链接缓存同样按 app 版本 + 当前自定义源隔离，避免旧签名链接在源更新后继续命中
const getMusicUrlStoragePrefix = (musicInfo: LX.Music.MusicInfo) =>
  `${storageDataPrefix.musicUrl}${getPlayCacheNamespace()}_${musicInfo.id}_`
const getMusicUrlStorageKey = (musicInfo: LX.Music.MusicInfo, type: LX.Quality) =>
  `${getMusicUrlStoragePrefix(musicInfo)}${type}`

/**
 * 读取缓存的播放链接及其元信息（不做过期过滤）。
 * 过期链接不删除而是保留：离线时可用旧链接去命中 ExoPlayer 磁盘缓存继续播放。
 * 旧格式纯字符串没有 ts，视为已过期但保留 url 供离线兜底。
 */
export const getMusicUrlMeta = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality): Promise<{ url: string, ts: number, expired: boolean }> => {
  const data = await getData<{ url: string, ts: number } | string>(getMusicUrlStorageKey(musicInfo, type))
  if (!data) return { url: '', ts: 0, expired: true }
  if (typeof data === 'string') return { url: data, ts: 0, expired: true }
  const ts = data.ts ?? 0
  return { url: data.url || '', ts, expired: !data.url || Date.now() - ts > getMusicUrlTTL(musicInfo) }
}

export const getMusicUrl = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality) => {
  // 只返回新鲜链接；过期/旧格式返回空串，触发上层重新获取
  const meta = await getMusicUrlMeta(musicInfo, type)
  return meta.expired ? '' : meta.url
}
export const removeMusicUrl = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality) => {
  await removeData(getMusicUrlStorageKey(musicInfo, type))
}
export const saveMusicUrl = async(musicInfo: LX.Music.MusicInfo, type: LX.Quality, url: string) => {
  await saveData(getMusicUrlStorageKey(musicInfo, type), { url, ts: Date.now() })
}
export const clearMusicUrl = async(keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicUrl))
  await removeDataMultiple(keys)
}

// LX.Quality 全部合法音质名（与 types/common.d.ts 的 Quality 联合类型一致）。
// URL 记录 key 为 `${id}_${音质}`，歌曲 id 本身含 `_` 时会与其他歌的 key 前缀重叠，
// 枚举时按合法音质名过滤，排除误匹配到其他歌曲的记录。
const qualityNameSet = new Set<string>(['128k', '320k', 'flac', 'flac24bit', '192k', 'ape', 'wav', '64k', '32k', 'hires', 'master', 'atmos', 'atmos_plus'])
// 供离线兜底等场景枚举推导稳定 cacheKey 使用
export const allQualityNames = [...qualityNameSet] as LX.Quality[]

/**
 * 枚举该歌曲已记录的全部播放链接（含过期、换源/其他音质留下的记录）。
 * 供离线兜底遍历所有可能命中磁盘缓存的音质，不局限于当前音源声明的 qualityList。
 */
export const getMusicUrlMetas = async(musicInfo: LX.Music.MusicInfo): Promise<Array<{ quality: LX.Quality, url: string, ts: number, expired: boolean }>> => {
  const prefix = getMusicUrlStoragePrefix(musicInfo)
  const keys = (await getAllKeys()).filter(key => key.startsWith(prefix))
  const metas: Array<{ quality: LX.Quality, url: string, ts: number, expired: boolean }> = []
  for (const key of keys) {
    const quality = key.slice(prefix.length) as LX.Quality
    if (!quality || !qualityNameSet.has(quality)) continue
    const meta = await getMusicUrlMeta(musicInfo, quality)
    if (meta.url) metas.push({ quality, ...meta })
  }
  return metas
}

export const qualitys = ['128k', '320k', 'flac', 'flac24bit']
export const hasMusicUrlByMusic = async(musicInfo: LX.Music.MusicInfo) => {
  return getDataMultiple(qualitys.map(q => getMusicUrlStorageKey(musicInfo, q))).then((urls) => {
    return urls.some(([, data]) => {
      if (!data) return false
      // 过期链接仍可用于离线命中缓存，也算"有缓存"
      if (typeof data === 'string') return !!data
      const item = data as { url: string, ts: number }
      return !!item.url
    })
  })
}
export const clearMusicUrlByMusic = async(musicInfo: LX.Music.MusicInfo) => {
  await removeDataMultiple(allQualityNames.map(q => getMusicUrlStorageKey(musicInfo, q)))
}

export const getLyric = async(musicInfo: LX.Music.MusicInfo) => getData<LX.Music.LyricInfo>(`${storageDataPrefix.lyric}${musicInfo.id}`).then(lrcInfo => lrcInfo ?? { lyric: '' })
export const saveLyric = async(musicInfo: LX.Music.MusicInfo, lyricInfo: LX.Music.LyricInfo) => saveData(`${storageDataPrefix.lyric}${musicInfo.id}`, lyricInfo)
export const clearLyric = async(keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.lyric))
  await removeDataMultiple(keys)
}
export const saveEditedLyric = async(musicInfo: LX.Music.MusicInfo, lyricInfo: LX.Music.LyricInfo) => saveData(`${storageDataPrefix.lyric}${musicInfo.id}_edited`, lyricInfo)
export const clearEditedLyric = async() => {
  let keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.lyric) && key.endsWith('_edited'))
  await removeDataMultiple(keys)
}
export const getPlayerLyric = async(musicInfo: LX.Music.MusicInfo): Promise<LX.Player.LyricInfo> => {
  return getDataMultiple([
    `${storageDataPrefix.lyric}${musicInfo.id}`,
    `${storageDataPrefix.lyric}${musicInfo.id}_edited`,
  ]).then(([lrcInfo, lrcInfo_edited]) => {
    const lyricInfo: LX.Music.LyricInfo = lrcInfo_edited[1] as LX.Music.LyricInfo | null ?? {
      lyric: '',
    }
    let rawLyricInfo: LX.Music.LyricInfo = lrcInfo[1] as LX.Music.LyricInfo | null ?? {
      lyric: '',
    }
    return lyricInfo.lyric ? {
      ...lyricInfo,
      rawlrcInfo: rawLyricInfo,
    } : {
      ...rawLyricInfo,
      rawlrcInfo: rawLyricInfo,
    }
  })
}

export const getOtherSource = async(id: string) => getData<LX.Music.MusicInfoOnline[]>(`${storageDataPrefix.musicOtherSource}${id}`).then((url) => url ?? [])
export const saveOtherSource = async(id: string, sourceInfo: LX.Music.MusicInfoOnline[]) => saveData(`${storageDataPrefix.musicOtherSource}${id}`, sourceInfo)
export const clearOtherSource = async(keys?: string[]) => {
  if (!keys) keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicOtherSource))
  await removeDataMultiple(keys)
}

/**
 * 获取不喜欢列表信息
 * @returns 不喜欢列表信息
 */
export const getDislikeListRules = async() => {
  return await getData<string>(dislikeListPrefix) ?? ''
}
/**
 * 保存列表信息
 * @param rules 规则信息
 */
export const saveDislikeListRules = async(rules: string) => {
  await saveData(dislikeListPrefix, rules)
}

// export const clearMusicUrlAndLyric = async() => {
//   let keys = (await getAllKeys()).filter(key => key.startsWith(storageDataPrefix.musicUrl) || key.startsWith(storageDataPrefix.lyric))
//   await removeDataMultiple(keys)
// }

export const getMetaCache = async() => {
  const keys = await getAllKeys()
  const info = {
    otherSourceKeys: [] as string[],
    // musicUrlKeys: [] as string[],
    lyricKeys: [] as string[],
  }

  for (const key of keys) {
    if (key.startsWith(storageDataPrefix.musicOtherSource)) info.otherSourceKeys.push(key)
    else if (key.startsWith(storageDataPrefix.lyric)) info.lyricKeys.push(key)
  }

  return info
}

export const savePlayInfo = async(playInfo: LX.Player.SavedPlayInfo) => {
  return saveData(playInfoStorageKey, playInfo)
}
// 获取上次关闭时的当前歌曲播放信息
export const getPlayInfo = async() => {
  return getData<LX.Player.SavedPlayInfo | null>(playInfoStorageKey)
}

let selectedManagedFolder: string | null = ''
export const setSelectedManagedFolder = async(uri: string) => {
  selectedManagedFolder = uri
  return saveData(selectedManagedFolderPrefix, uri)
}
export const getSelectedManagedFolder = async() => {
  if (selectedManagedFolder != '') return selectedManagedFolder
  let uri = await getData<string>(selectedManagedFolderPrefix)
  if (selectedManagedFolder != uri) selectedManagedFolder = uri
  return selectedManagedFolder
}

export const getSyncAuthKey = async(serverId: string) => {
  const keys = await getData<Record<string, LX.Sync.KeyInfo>>(syncAuthKeyPrefix)
  if (!keys) return null
  return keys[serverId] ?? null
}
export const setSyncAuthKey = async(serverId: string, info: LX.Sync.KeyInfo) => {
  let keys = await getData<Record<string, LX.Sync.KeyInfo>>(syncAuthKeyPrefix) ?? {}
  keys[serverId] = info
  await saveData(syncAuthKeyPrefix, keys)
}

let syncHostInfo: string
export const getSyncHost = async() => {
  if (syncHostInfo === undefined) {
    // eslint-disable-next-line require-atomic-updates
    syncHostInfo = await getData(syncHostPrefix) ?? ''

    // 清空1.0.0之前版本的同步主机
    if (typeof syncHostInfo == 'object') syncHostInfo = ''
  }
  return syncHostInfo
}
export const setSyncHost = async(host: string) => {
  // let hostInfo = await getData(syncHostPrefix) || {}
  // hostInfo.host = host
  // hostInfo.port = port
  syncHostInfo = host
  await saveData(syncHostPrefix, syncHostInfo)
}
let syncHostHistory: string[]
export const getSyncHostHistory = async() => {
  if (syncHostHistory === undefined) {
    // eslint-disable-next-line require-atomic-updates
    syncHostHistory = await getData(syncHostHistoryPrefix) ?? []

    // 清空1.0.0之前版本的同步历史
    if (syncHostHistory.length && typeof syncHostHistory[0] !== 'string') syncHostHistory = []
  }
  return syncHostHistory
}
export const addSyncHostHistory = async(host: string) => {
  let syncHostHistory = await getSyncHostHistory()
  if (syncHostHistory.some(h => h == host)) return
  syncHostHistory.unshift(host)
  if (syncHostHistory.length > 20) syncHostHistory = syncHostHistory.slice(0, 20) // 最多存储20个
  await saveData(syncHostHistoryPrefix, syncHostHistory)
}
export const removeSyncHostHistory = async(index: number) => {
  syncHostHistory.splice(index, 1)
  await saveData(syncHostHistoryPrefix, syncHostHistory)
}

let userApis: LX.UserApi.UserApiInfo[] = []
export const getUserApiList = async(): Promise<LX.UserApi.UserApiInfo[]> => {
  userApis = await getData<LX.UserApi.UserApiInfo[]>(userApiPrefix) ?? []

  // 移除 1.7.1 及之前版本的脚本数据被意外存储到列表中的问题
  let updated = false
  for (const info of userApis) {
    if ((info as LX.UserApi.UserApiInfo & { script?: string }).script != null) {
      delete (info as LX.UserApi.UserApiInfo & { script?: string }).script
      updated = true
    }
  }
  if (updated) void saveData(userApiPrefix, userApis)

  return [...userApis]
}
export const getUserApiScript = async(id: string): Promise<string> => {
  const script = await getData<string>(`${userApiPrefix}${id}`) ?? ''
  return script
}

const INFO_NAMES = {
  name: 24,
  description: 36,
  author: 56,
  homepage: 1024,
  version: 36,
} as const
type INFO_NAMES_Type = typeof INFO_NAMES
const matchInfo = (scriptInfo: string) => {
  const infoArr = scriptInfo.split(/\r?\n/)
  const rxp = /^\s?\*\s?@(\w+)\s(.+)$/
  const infos: Partial<Record<keyof typeof INFO_NAMES, string>> = {}
  for (const info of infoArr) {
    const result = rxp.exec(info)
    if (!result) continue
    const key = result[1] as keyof typeof INFO_NAMES
    if (INFO_NAMES[key] == null) continue
    infos[key] = result[2].trim()
  }

  for (const [key, len] of Object.entries(INFO_NAMES) as Array<{ [K in keyof INFO_NAMES_Type]: [K, INFO_NAMES_Type[K]] }[keyof INFO_NAMES_Type]>) {
    infos[key] ||= ''
    if (infos[key] == null) infos[key] = ''
    else if (infos[key].length > len) infos[key] = infos[key].substring(0, len) + '...'
  }

  return infos as Record<keyof typeof INFO_NAMES, string>
}
export const addUserApi = async(script: string): Promise<LX.UserApi.UserApiInfo> => {
  const result = /^\/\*[\S|\s]+?\*\//.exec(script)
  if (!result) throw new Error(global.i18n.t('user_api_add_failed_tip'))

  let scriptInfo = matchInfo(result[0])

  scriptInfo.name ||= `user_api_${new Date().toLocaleString()}`
  const apiInfo: LX.UserApi.UserApiInfo = {
    id: `user_api_${Math.random().toString().substring(2, 5)}_${Date.now()}`,
    ...scriptInfo,
    allowShowUpdateAlert: true,
  }
  userApis.push(apiInfo)
  await saveDataMultiple([
    [userApiPrefix, userApis],
    [`${userApiPrefix}${apiInfo.id}`, script],
  ])
  return apiInfo
}
export const removeUserApi = async(ids: string[]) => {
  if (!userApis) return []
  const _ids: string[] = []
  for (let index = userApis.length - 1; index > -1; index--) {
    if (ids.includes(userApis[index].id)) {
      _ids.push(`${userApiPrefix}${userApis[index].id}`)
      userApis.splice(index, 1)
      ids.splice(index, 1)
    }
  }
  await saveData(userApiPrefix, userApis)
  if (_ids.length) await removeDataMultiple(_ids)
  return [...userApis]
}
export const setUserApiAllowShowUpdateAlert = async(id: string, enable: boolean) => {
  const targetApi = userApis?.find(api => api.id == id)
  if (!targetApi) return
  targetApi.allowShowUpdateAlert = enable
  await saveData(userApiPrefix, userApis)
}
