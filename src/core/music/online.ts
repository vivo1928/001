import {
  saveLyric,
  saveMusicUrl,
  getMusicUrl as getStoreMusicUrl,
  getMusicUrlMeta,
  getMusicUrlMetas,
  getPlayCacheKey,
  getQualityMapping,
  saveQualityMapping,
  clearSongCacheSuppression,
  allQualityNames,
} from '@/utils/data'
import { updateListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { userApiLog } from '@/utils/userApiLog'
import { isOfflineError } from '@/utils/message'
import TrackPlayer from 'react-native-track-player'

import {
  buildLyricInfo,
  getPlayQuality,
  setTempPlayQuality,
  handleGetOnlineLyricInfo,
  handleGetOnlineMusicUrl,
  handleGetOnlinePicUrl,
  getCachedLyricInfo,
} from './utils'
import { applyAudioModeForQuality } from './audioMode'

/* export const setMusicUrl = ({ musicInfo, type, url }: {
  musicInfo: LX.Music.MusicInfo
  type: LX.Quality
  url: string
}) => {
  saveMusicUrl(musicInfo, type, url)
}

export const setPic = (datas: {
  listId: string
  musicInfo: LX.Music.MusicInfo
  url: string
}) => {
  datas.musicInfo.img = datas.url
  updateMusicInfo({
    listId: datas.listId,
    id: datas.musicInfo.songmid,
    data: { img: datas.url },
    musicInfo: datas.musicInfo,
  })
}
 */

// 固定的音质高低顺序（高 → 低）。降级链按这个顺序生成，不依赖自定义源脚本声明数组的先后，
// 避免脚本把档位写乱序时预取/播放降级到错误档位
const QUALITY_DESC = ['master', 'atmos_plus', 'atmos', 'hires', 'flac24bit', 'flac', '320k', '192k', '128k', '64k', '32k', 'ape', 'wav']
const qualityRank = (q: string) => {
  const i = QUALITY_DESC.indexOf(q)
  return i < 0 ? QUALITY_DESC.length : i
}

/**
 * 音质降级顺序：从首选音质开始，只向下降低（不会升到更高档）。
 * 顺序按固定档位表排序，源声明里有的低档全部保留。
 */
export const buildQualityFallbackOrder = (targetQuality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline): string[] => {
  const list = (global.lx.qualityList as Partial<Record<string, string[]>> | undefined)?.[musicInfo.source]
  if (!list?.length) return [targetQuality]
  const targetRank = qualityRank(targetQuality)
  const lower = [...new Set(list)]
    .filter(q => q != targetQuality)
    .filter(q => {
      const rank = qualityRank(q)
      return rank >= targetRank && rank < QUALITY_DESC.length
    })
    .sort((a, b) => qualityRank(a) - qualityRank(b))
  return [targetQuality, ...lower]
}

export const getMusicUrl = async({ musicInfo, quality, isRefresh, allowToggleSource = true, onToggleSource = () => {}, forPlayback = false }: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  /** 是否用于真正播放（决定是否按音质切换 EQ/offload 输出模式）；预取/下载传 false */
  forPlayback?: boolean
}): Promise<{ url: string, cacheKey: string, quality: LX.Quality }> => {
  const targetQuality = quality ?? getPlayQuality(settingState.setting['player.playQuality'], musicInfo)
  if (forPlayback) void clearSongCacheSuppression(musicInfo)
  const cacheMeta = await getMusicUrlMeta(musicInfo, targetQuality)
  const cacheHitUrl = 'https://lx-cache-hit.invalid/' + encodeURIComponent(musicInfo.id)

  // 自动降级/命中低档缓存时，把实际档位写进"本曲临时音质"：
  // 播放详情里的音质弹窗显示的就是它，这样界面能看到真实档位（如选母带实际 FLAC）。
  const markActualQuality = (actual: LX.Quality) => {
    if (!forPlayback || actual == targetQuality) return
    setTempPlayQuality(actual, musicInfo.id)
    userApiLog('quality auto-degraded', { id: musicInfo.id, from: targetQuality, to: actual })
  }

  // 播放场景先查磁盘：目标音质完全命中优先；否则只允许使用"同一自定义源此前
  // 实际解析到的音质"映射（例如 320k 请求实际得到 128k），不再任意扫描低档缓存。
  // 这样设置默认音质改变后会重新按新目标取链，而源能力不足时又不会反复取链。
  if (forPlayback && !isRefresh) {
    const targetKey = getPlayCacheKey(musicInfo, targetQuality)
    if (await TrackPlayer.isCached(targetKey).catch(() => false)) {
      userApiLog('cache hit', { id: musicInfo.id, quality: targetQuality, key: targetKey })
      await applyAudioModeForQuality(targetQuality)
      return { url: cacheHitUrl, cacheKey: targetKey, quality: targetQuality }
    }
    const mappedQuality = await getQualityMapping(musicInfo, targetQuality)
    if (mappedQuality && mappedQuality != targetQuality) {
      const mappedKey = getPlayCacheKey(musicInfo, mappedQuality)
      if (await TrackPlayer.isCached(mappedKey).catch(() => false)) {
        userApiLog('cache hit', { id: musicInfo.id, quality: mappedQuality, key: mappedKey, fallback: true, mapped: true })
        markActualQuality(mappedQuality)
        await applyAudioModeForQuality(mappedQuality)
        return { url: cacheHitUrl, cacheKey: mappedKey, quality: mappedQuality }
      }
    }
  }

  // 新鲜链接直接命中（命中磁盘缓存，秒播省流量）
  if (cacheMeta.url && !cacheMeta.expired && !isRefresh) {
    if (forPlayback) await applyAudioModeForQuality(targetQuality)
    return { url: cacheMeta.url, cacheKey: getPlayCacheKey(musicInfo, targetQuality), quality: targetQuality }
  }

  // 过期链接但整段数据已落在磁盘缓存：直接用旧链接（key 一致命中缓存）。
  // 避免刷新拿新 URL（新 key）导致播放器重新联网下载、恢复播放时卡顿。
  // 必须用 targetQuality 对应的稳定 key 判断：cacheMeta.url 是按 targetQuality 存的旧链接，
  // 若用其他音质的 key 判断，音质不一致时会误判命中并返回过期链接（403）。
  if (cacheMeta.url && !isRefresh) {
    const inCache = await TrackPlayer.isCached(getPlayCacheKey(musicInfo, targetQuality)).catch(() => false)
    if (inCache) {
      if (forPlayback) await applyAudioModeForQuality(targetQuality)
      return { url: cacheMeta.url, cacheKey: getPlayCacheKey(musicInfo, targetQuality), quality: targetQuality }
    }
  }

  // 缓存命中的歌直接起播，跳过自定义音源取链接：targetQuality 整首已落磁盘缓存时，
  // 稳定 cacheKey 构造的 track 由 CacheDataSource 直接读盘，占位 URL 不会发起网络请求。
  // 避免"明明已缓存还先去调音源解析"的浪费（解析还可能因音源限流/脚本失败而卡起播）。
  // 仅播放场景短路；预取/下载/音质切换仍走解析，保留真实链接语义。
  if (forPlayback && !isRefresh) {
    const inCache = await TrackPlayer.isCached(getPlayCacheKey(musicInfo, targetQuality)).catch(() => false)
    if (inCache) {
      await applyAudioModeForQuality(targetQuality)
      return { url: cacheHitUrl, cacheKey: getPlayCacheKey(musicInfo, targetQuality), quality: targetQuality }
    }
  }

  // 收集可兜底的旧链接：目标音质优先，其次其他音质。断网/解析失败时用它命中原磁盘缓存离线播放。
  // 直接枚举存储里该歌曲全部已记录链接（含换源/其他音质解析留下的记录），
  // 不局限于当前音源声明的 qualityList；播放场景只选"整首已完整缓存"（isCached 校验）
  // 的音质，避免播放到一半缺数据卡死，并返回对应音质，保证稳定 cacheKey 命中。
  const findStale = async(): Promise<{ url: string, quality: LX.Quality } | null> => {
    const metas = await getMusicUrlMetas(musicInfo)
    metas.sort((a, b) => (a.quality == targetQuality ? -1 : b.quality == targetQuality ? 1 : 0))
    for (const meta of metas) {
      if (!forPlayback) return { url: meta.url, quality: meta.quality }
      const inCache = await TrackPlayer.isCached(getPlayCacheKey(musicInfo, meta.quality)).catch(() => false)
      if (inCache) return { url: meta.url, quality: meta.quality }
    }
    // URL 记录丢失但磁盘音频仍在：稳定 cacheKey 可由 音源+id+音质 推导，
    // 用占位 URL 构造 track 即可（缓存完整命中时 CacheDataSource 不会发起网络请求）。
    if (forPlayback) {
      const qualities = [targetQuality, ...allQualityNames.filter(q => q != targetQuality)]
      for (const quality of qualities) {
        const inCache = await TrackPlayer.isCached(getPlayCacheKey(musicInfo, quality)).catch(() => false)
        if (inCache) return { url: cacheHitUrl, quality }
      }
    }
    return null
  }

  try {
    // 与上游 / iOS 无障碍版一致：一次播放只向当前音源发一条取链请求（目标档位），
    // 降档由音源脚本在自身声明的档位链里完成并上报真实档位；
    // 不再由 App 并发请求多个候选档位（长音频后端慢时会把源打限流、还把换源放大成连环失败）。
    // 说明：脚本回包带 quality（musicUrlMeta）时，下面会按真实档位做缓存 key 与显示。
    return await handleGetOnlineMusicUrl({ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource }).then(async({ url, quality: resultQuality, musicInfo: targetMusicInfo, isFromCache }) => {
      if (targetMusicInfo.id != musicInfo.id && !isFromCache) void saveMusicUrl(targetMusicInfo, resultQuality, url)
      void saveMusicUrl(musicInfo, resultQuality, url)
      // 记录请求音质到实际音质的映射；更换自定义源后映射自然失效，重新给目标音质一次机会。
      void saveQualityMapping(musicInfo, targetQuality, resultQuality)
      if (forPlayback) await applyAudioModeForQuality(resultQuality)
      markActualQuality(resultQuality)
      return { url, cacheKey: getPlayCacheKey(musicInfo, resultQuality), quality: resultQuality }
    })
  } catch (err) {
    // 解析失败一律先尝试磁盘缓存兜底：错误文案形状各异（自定义音源脚本返回的
    // "获取链接失败" 等中文错误无法被 isOfflineError 识别），只认离线错误会漏判，
    // 表现为"明明有缓存却提示获取链接失败"。播放场景无条件兜底；
    // 预取/下载等非播放场景仅离线错误才兜底，保持原有失败语义。
    if (forPlayback || isOfflineError(err)) {
      const stale = await findStale()
      if (stale?.url) {
        console.log('[getMusicUrl] fallback to stale url:', musicInfo.name)
        if (forPlayback) await applyAudioModeForQuality(stale.quality)
        markActualQuality(stale.quality)
        return { url: stale.url, cacheKey: getPlayCacheKey(musicInfo, stale.quality), quality: stale.quality }
      }
    }
    if (forPlayback && isOfflineError(err)) throw new Error(global.i18n.t('player__offline_no_cache'))
    throw err
  }
}

export const getPicUrl = async({ musicInfo, listId, isRefresh, allowToggleSource = true, onToggleSource = () => {} }: {
  musicInfo: LX.Music.MusicInfoOnline
  listId?: string | null
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  if (musicInfo.meta.picUrl && !isRefresh) return musicInfo.meta.picUrl
  return handleGetOnlinePicUrl({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(({ url, musicInfo: targetMusicInfo, isFromCache }) => {
    // picRequest = null
    if (listId) {
      musicInfo.meta.picUrl = url
      void updateListMusics([{ id: listId, musicInfo }])
    }
    // savePic({ musicInfo, url, listId })
    return url
  })
}
export const getLyricInfo = async({ musicInfo, isRefresh, allowToggleSource = true, onToggleSource = () => {} }: {
  musicInfo: LX.Music.MusicInfoOnline
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  if (!isRefresh) {
    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo) return buildLyricInfo(lyricInfo)
  }

  // lrcRequest = music[musicInfo.source].getLyric(musicInfo)
  return handleGetOnlineLyricInfo({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(async({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
    // lrcRequest = null
    if (isFromCache) return buildLyricInfo(lyricInfo)
    if (targetMusicInfo.id == musicInfo.id) void saveLyric(musicInfo, lyricInfo)
    else void saveLyric(targetMusicInfo, lyricInfo)

    return buildLyricInfo(lyricInfo)
  })
}
