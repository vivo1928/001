import {
  saveLyric,
  saveMusicUrl,
  getMusicUrl as getStoreMusicUrl,
  getMusicUrlMeta,
  getMusicUrlMetas,
  getPlayCacheKey,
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

/**
 * 计算播放时可用的候选音质顺序（目标音质 + 降级链，去重并过滤 _qualitys 中存在的）
 */
const buildCandidateQualities = (targetQuality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline): LX.Quality[] => {
  const _qualitys = musicInfo.meta?._qualitys ?? {}
  const seen = new Set<LX.Quality>()
  const result: LX.Quality[] = []
  for (const q of buildQualityFallbackOrder(targetQuality, musicInfo)) {
    const quality = q as LX.Quality
    if (seen.has(quality)) continue
    seen.add(quality)
    if (_qualitys[quality] != null) result.push(quality)
  }
  return result
}

// 并发请求多个候选音质时，低档位只作为兜底：
// - 目标（或更高）音质一成功就立刻采用；
// - 低档位先返回时先压住，等高档位候选落定或宽限期到再兜底，
//   避免「设置 320k 却因为 128k 响应更快而播 128k」，手动切档反而能拿到 320k。
const CANDIDATE_DEGRADE_GRACE_MS = 2500

/**
 * 并发请求多个候选音质，优先高档位；低档位仅在目标档失败/超时后兜底
 */
const getMusicUrlConcurrent = async({ musicInfo, candidates, isRefresh, allowToggleSource, onToggleSource }: {
  musicInfo: LX.Music.MusicInfoOnline
  candidates: LX.Quality[]
  isRefresh: boolean
  allowToggleSource: boolean
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<{ url: string, quality: LX.Quality }> => {
  // 缓存预检：有缓存直接命中（最快），无需等待网络请求；候选按档位从高到低，取最高命中
  const cacheHit = await Promise.all(candidates.map(async(q) => {
    const url = await getStoreMusicUrl(musicInfo, q)
    return { q, url }
  })).then(list => list.find(item => item.url))
  if (cacheHit?.url) return { url: cacheHit.url, quality: cacheHit.q }

  const targetRank = qualityRank(candidates[0])
  return new Promise<{ url: string, quality: LX.Quality }>((resolve, reject) => {
    let settled = false
    let remaining = candidates.length
    let bestFallback: { rank: number, result: { url: string, quality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline, isFromCache: boolean } } | null = null
    let graceTimer: ReturnType<typeof setTimeout> | null = null
    let lastError: any = null

    const clearGrace = () => {
      if (graceTimer) {
        clearTimeout(graceTimer)
        graceTimer = null
      }
    }
    const finish = (result: { url: string, quality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline, isFromCache: boolean }) => {
      if (settled) return
      settled = true
      clearGrace()
      if (result.musicInfo.id != musicInfo.id && !result.isFromCache) void saveMusicUrl(result.musicInfo, result.quality, result.url)
      void saveMusicUrl(musicInfo, result.quality, result.url)
      resolve({ url: result.url, quality: result.quality })
    }
    const acceptFallback = () => {
      if (settled || !bestFallback) return
      finish(bestFallback.result)
    }
    const onFail = (err: any) => {
      lastError = err
      if (settled) return
      if (remaining === 0) {
        if (bestFallback) acceptFallback()
        else reject(lastError ? lastError : new Error('all candidates failed'))
      }
    }
    const onResult = (result: { url: string, quality: LX.Quality, musicInfo: LX.Music.MusicInfoOnline, isFromCache: boolean }) => {
      if (settled) return
      const rank = qualityRank(result.quality)
      // 达到或超过目标档位：立刻采用
      if (rank <= targetRank) {
        finish(result)
        return
      }
      // 降级结果：先压住，等目标档位候选落定；宽限期到或所有候选都失败才用
      if (!bestFallback || rank < bestFallback.rank) bestFallback = { rank, result }
      if (remaining === 0) {
        acceptFallback()
        return
      }
      if (!graceTimer) {
        graceTimer = setTimeout(() => {
          graceTimer = null
          acceptFallback()
        }, CANDIDATE_DEGRADE_GRACE_MS)
      }
    }

    candidates.forEach((quality) => {
      handleGetOnlineMusicUrl({ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource }).then((result) => {
        remaining--
        onResult(result)
      }).catch((err) => {
        remaining--
        onFail(err)
      })
    })
  })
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
  const cacheMeta = await getMusicUrlMeta(musicInfo, targetQuality)
  const cacheHitUrl = 'https://lx-cache-hit.invalid/' + encodeURIComponent(musicInfo.id)

  // 自动降级/命中低档缓存时，把实际档位写进"本曲临时音质"：
  // 播放详情里的音质弹窗显示的就是它，这样界面能看到真实档位（如选母带实际 FLAC）。
  const markActualQuality = (actual: LX.Quality) => {
    if (!forPlayback || actual == targetQuality) return
    setTempPlayQuality(actual, musicInfo.id)
    userApiLog('quality auto-degraded', { id: musicInfo.id, from: targetQuality, to: actual })
  }

  // 播放场景先查磁盘（目标音质优先，其次任意已完整缓存的音质）：
  // 智能预缓存可能按"实际能拿到的音质"落盘（例如目标 flac 竞速降级成 320k），
  // 若只按目标音质 key 判断就会命中不了、重新联网；断网时表现为一直缓冲。
  // 这里只要任一音质整首已缓存就直接用占位 URL + 对应 cacheKey 起播，不再请求音源。
  if (forPlayback && !isRefresh) {
    const targetKey = getPlayCacheKey(musicInfo, targetQuality)
    if (await TrackPlayer.isCached(targetKey).catch(() => false)) {
      userApiLog('cache hit', { id: musicInfo.id, quality: targetQuality, key: targetKey })
      await applyAudioModeForQuality(targetQuality)
      return { url: cacheHitUrl, cacheKey: targetKey, quality: targetQuality }
    }
    // 先查这首歌实际声明/出现过的音质，再兜底查全部音质名；命中即停
    const fallbackQualities = [...new Set([...Object.keys((musicInfo.meta?._qualitys ?? {}) as Record<string, unknown>), ...allQualityNames])]
    for (const q of fallbackQualities) {
      if (q == targetQuality) continue
      const key = getPlayCacheKey(musicInfo, q)
      if (await TrackPlayer.isCached(key).catch(() => false)) {
        userApiLog('cache hit', { id: musicInfo.id, quality: q, key, fallback: true })
        markActualQuality(q as LX.Quality)
        await applyAudioModeForQuality(q)
        return { url: cacheHitUrl, cacheKey: key, quality: q as LX.Quality }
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
    // 播放场景（未显式指定音质）：并发请求候选音质，谁先拿到有效链接用谁
    if (!quality) {
      const candidates = buildCandidateQualities(targetQuality, musicInfo)
      if (candidates.length > 1) {
        try {
          const result = await getMusicUrlConcurrent({ musicInfo, candidates, isRefresh, allowToggleSource, onToggleSource })
          if (result.url) {
            // 用实际解析成功的音质判定模式（并发降级时返回的可能是降级音质，如 flac 代替 atmos），
            // 并返回它对应的稳定 cacheKey，保证播放 track 命中同一块磁盘缓存
            if (forPlayback) await applyAudioModeForQuality(result.quality)
            markActualQuality(result.quality)
            return { url: result.url, cacheKey: getPlayCacheKey(musicInfo, result.quality), quality: result.quality }
          }
        } catch {
          // 并发全部失败，回退到单音质请求（保留切源逻辑）
        }
      }
    }

    return await handleGetOnlineMusicUrl({ musicInfo, quality, onToggleSource, isRefresh, allowToggleSource }).then(async({ url, quality: resultQuality, musicInfo: targetMusicInfo, isFromCache }) => {
      if (targetMusicInfo.id != musicInfo.id && !isFromCache) void saveMusicUrl(targetMusicInfo, resultQuality, url)
      void saveMusicUrl(musicInfo, resultQuality, url)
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
