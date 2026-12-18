import { userApiLog } from '@/utils/userApiLog'
import { AppState, NativeModules } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import { getMusicUrl } from '@/core/music'
import { getPlayCacheKey } from '@/utils/data'
import { getPlayQuality } from '@/core/music/utils'
import { buildQualityFallbackOrder } from '@/core/music/online'
import { isCached } from '@/plugins/player/utils'
import { getRandomQueue } from '@/core/player/randomQueue'
import { getListMusicSync } from '@/utils/listManage'
import { getRecordedHeaders } from '@/utils/userApiHeaders'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'

interface PrefetchNativeModule {
  prefetchToCache: (url: string, cacheKey: string, headers?: Record<string, string>) => Promise<boolean>
  cancelPrefetch: () => Promise<void>
}
const prefetchModule: PrefetchNativeModule | undefined = NativeModules.TrackPlayerModule

// 滑动窗口维护（切歌后补新进窗口的尾部歌）：短防抖合并快速切歌，
// 实现"切一首、立刻往后再缓存一首"，缓存水位始终保持 N 首。
const WINDOW_DEBOUNCE = 3 * 1000
// 当前曲整首补全：播放稳定一段时间后再补，避免用户马上跳走时白下后半首。
const STABLE_MILLIS = 15 * 1000

// 记录每首歌实际落盘的音质：预取时脚本可能降级（请求母带、实际 320k），
// 下次窗口维护可先用这个音质做缓存判断，避免反复解析同一首
const KNOWN_CACHE_QUALITY = new Map<string, LX.Quality>()

let windowTimer: number | null = null
let stableTimer: number | null = null
// 每次作废/重建任务都递增；进行中的流水线发现 token 变化即停止
let runToken = 0

const clearWindowTimer = () => {
  if (windowTimer == null) return
  BackgroundTimer.clearTimeout(windowTimer)
  windowTimer = null
}
const clearStableTimer = () => {
  if (stableTimer == null) return
  BackgroundTimer.clearTimeout(stableTimer)
  stableTimer = null
}

/**
 * 预测接下来会播放的歌曲（最多 count 首），维持滑动窗口：
 * - 稍后播放队列优先；
 * - 随机模式先取确定性的下一首预测（getNextPlayMusicInfo 会缓存该预测，
 *   与实播切歌一致），不足的名额按列表顺序补足以维持缓存水位；
 * - 列表模式按播放顺序向后走，listLoop 循环回绕。
 */
export const getUpcomingPlayMusicInfos = async(count: number): Promise<LX.Player.PlayMusicInfo[]> => {
  const result: LX.Player.PlayMusicInfo[] = []
  if (count <= 0) return result
  const seen = new Set<string>()
  const currentId = playerState.playMusicInfo.musicInfo?.id
  if (currentId) seen.add(currentId)

  for (const item of playerState.tempPlayList) {
    if (result.length >= count) break
    if (!item?.musicInfo || seen.has(item.musicInfo.id)) continue
    seen.add(item.musicInfo.id)
    result.push(item)
  }
  if (result.length >= count) return result

  const method = settingState.setting['player.togglePlayMethod']
  if (method == 'singleLoop') return result

  // 随机模式：沿预抽队列取未来曲目，与实播切歌完全同序；
  // 队列是无放回抽样提交的确定序列，预多少命中多少，不再按列表顺序盲补
  if (method == 'random') {
    const queue = await getRandomQueue(count - result.length).catch(() => [])
    for (const item of queue) {
      if (result.length >= count) break
      if (!item?.musicInfo || seen.has(item.musicInfo.id)) continue
      seen.add(item.musicInfo.id)
      result.push(item)
    }
    return result
  }

  if (result.length >= count) return result
  const listId = playerState.playInfo.playerListId
  const list = getListMusicSync(listId)
  if (!list.length) return result
  const startIndex = playerState.playInfo.playerPlayIndex
  for (let i = 1; result.length < count && i <= list.length; i++) {
    const idx = method == 'listLoop'
      ? (startIndex + i + list.length) % list.length
      : startIndex + i
    if (idx < 0 || idx >= list.length) break
    const musicInfo = list[idx]
    if (!musicInfo || seen.has(musicInfo.id)) continue
    seen.add(musicInfo.id)
    result.push({ musicInfo, listId, isTempPlay: false })
  }
  return result
}

const prefetchOne = async(musicInfo: LX.Player.PlayMusicInfo['musicInfo'], token: number) => {
  if (token != runToken || !musicInfo || !('source' in musicInfo)) return
  if ('progress' in musicInfo) return
  const onlineInfo = musicInfo as LX.Music.MusicInfoOnline
  if (onlineInfo.source == 'local') return

  const targetQuality = getPlayQuality(settingState.setting['player.playQuality'], onlineInfo)
  // 已完整缓存则跳过，避免为缓存内的歌做无谓的链接解析
  const targetKey = getPlayCacheKey(onlineInfo, targetQuality)
  let cachedQuality = await isCached(targetKey).catch(() => false) ? targetQuality : null
  if (!cachedQuality) {
    // 之前预取可能已按实际（降级后的）音质落盘，用记录的音质再判一次
    const known = KNOWN_CACHE_QUALITY.get(onlineInfo.id)
    if (known && await isCached(getPlayCacheKey(onlineInfo, known)).catch(() => false)) cachedQuality = known
    else if (known) KNOWN_CACHE_QUALITY.delete(onlineInfo.id)
  }
  userApiLog('smartcache check', { id: onlineInfo.id, source: onlineInfo.source, quality: targetQuality, cached: !!cachedQuality, cachedQuality: cachedQuality || undefined })
  if (cachedQuality || token != runToken) return

  // 按设置的目标音质优先缓存：只有目标档拿不到时才逐级降级（无损→320k→128k），
  // 不能用播放侧"候选音质竞速"（谁先返回用谁），否则 flac 可用时也可能先缓存 320k，
  // 与"设置里选了无损就缓存无损"的语义不符。
  const resolveUrl = async(isRefresh: boolean) => {
    const qualities = buildQualityFallbackOrder(targetQuality, onlineInfo) as LX.Quality[]
    for (const q of qualities) {
      if (token != runToken) return null
      const result = await getMusicUrl({
        musicInfo: onlineInfo,
        quality: q,
        isRefresh,
        forPlayback: false,
        allowToggleSource: true,
        onToggleSource: (target: any) => {
          userApiLog('smartcache toggle source', { from: onlineInfo.source, to: target?.source })
        },
      }).catch(() => null)
      if (result?.url) {
        if (q != targetQuality) userApiLog('smartcache downgrade', { id: onlineInfo.id, from: targetQuality, to: q })
        return result
      }
    }
    return null
  }

  const tryPrefetch = async(result: { url: string, cacheKey: string } | null) => {
    if (!result?.url || token != runToken) return false
    // 离线兜底产生的占位链接无实际内容，无需预缓存
    if (result.url.includes('lx-cache-hit.invalid')) return false
    const alreadyCached = await isCached(result.cacheKey).catch(() => false)
    if (alreadyCached) {
      userApiLog('smartcache already cached', { id: onlineInfo.id, key: result.cacheKey })
      return true
    }
    try {
      // 复用解析该链接时同域名的请求头（UA/Referer/X-Token 等），避免 CDN 拒绝
      const ok = await prefetchModule?.prefetchToCache(result.url, result.cacheKey, getRecordedHeaders(result.url)) ?? false
      const parts = result.cacheKey.split(':')
      if (ok && parts.length > 2) KNOWN_CACHE_QUALITY.set(onlineInfo.id, parts[2] as LX.Quality)
      userApiLog('smartcache prefetch', { id: onlineInfo.id, ok, key: result.cacheKey, quality: parts[2] })
      return ok
    } catch (e: any) {
      userApiLog('smartcache prefetch fail', { id: onlineInfo.id, message: e?.message ?? String(e) })
      return false
    }
  }

  let result = await resolveUrl(false)
  if (await tryPrefetch(result)) return
  if (token != runToken) return

  // 链接过期/被拒：刷新一次（解析链路内部仍会自动换源），再试一次
  result = await resolveUrl(true)
  await tryPrefetch(result)
}

/**
 * 窗口维护：把"接下来 N 首"补齐到缓存/预取队列。
 * 已缓存的歌只做本地判定直接跳过，因此重复执行代价极低；
 * 切一首后通常只有一首新歌进入窗口，其余都在缓存里。
 */
const isBackgroundOnly = () => settingState.setting['player.isSmartCacheBackgroundOnly'] === true

// 长音频（有声书/播客单集）不做“后面 N 首”的整章预下载：一次后台窗口会连拉几十章、
// 既占存储又跟当前播放抢音源后端（与 iOS 无障碍版不同，它有预取风暴时更容易换源失败）
const LONG_AUDIO_SEC = 360
const intervalToSec = (iv: any) => {
  if (typeof iv === 'number') return Number.isFinite(iv) ? iv : 0
  const m = /^(\d+):(\d+)$/.exec(String(iv ?? ''))
  return m ? (+m[1]) * 60 + (+m[2]) : 0
}
const isLongAudioTrack = (musicInfo: any) => intervalToSec(musicInfo?.interval) >= LONG_AUDIO_SEC

export const runWindow = async() => {
  try {
    const token = runToken
    // 严格按用户设置的数量预取（0 表示关闭）
    const count = Number(settingState.setting['player.cacheAheadCount'] ?? 10)
    if (isBackgroundOnly() && AppState.currentState === 'active') {
      userApiLog('smartcache skip', { reason: 'backgroundOnly', appState: AppState.currentState, count })
      return
    }
    const upcoming = await getUpcomingPlayMusicInfos(count)
    userApiLog('smartcache window', { appState: AppState.currentState, count, upcoming: upcoming.length })
    for (const item of upcoming) {
      if (token != runToken) return
      if (isLongAudioTrack(item.musicInfo)) {
        userApiLog('smartcache skip', { reason: 'longAudio', id: (item.musicInfo as any)?.id, interval: (item.musicInfo as any)?.interval })
        continue
      }
      await prefetchOne(item.musicInfo, token)
    }
  } catch (err) {
    console.log('[smartCache] runWindow failed:', (err as Error)?.message)
  }
}

/** 当前曲整首补全（播放稳定后调用） */
export const runCurrentFill = async() => {
  try {
    if (isBackgroundOnly() && AppState.currentState === 'active') return
    const token = runToken
    const current = playerState.playMusicInfo.musicInfo
    if (current) await prefetchOne(current, token)
  } catch (err) {
    console.log('[smartCache] runCurrentFill failed:', (err as Error)?.message)
  }
}

export const scheduleWindow = () => {
  if (!settingState.setting['player.isSmartCache']) return
  clearWindowTimer()
  windowTimer = BackgroundTimer.setTimeout(() => {
    windowTimer = null
    void runWindow()
  }, WINDOW_DEBOUNCE)
}

export const scheduleCurrentFill = () => {
  if (!settingState.setting['player.isSmartCache']) return
  clearStableTimer()
  stableTimer = BackgroundTimer.setTimeout(() => {
    stableTimer = null
    void runCurrentFill()
  }, STABLE_MILLIS)
}

/** 作废进行中的流水线并取消原生在途预取（被取消的任务重启后从已缓存处续传，不重复下载） */
export const invalidatePrefetch = () => {
  runToken++
  clearWindowTimer()
  clearStableTimer()
  void prefetchModule?.cancelPrefetch().catch(() => {})
}

export default () => {
  const handlePlay = () => {
    // 起播/恢复播放：重建窗口与当前曲补全任务
    scheduleWindow()
    scheduleCurrentFill()
  }
  const handleMusicToggled = () => {
    // 切歌：作废在途任务（旧歌剩余部分不再下载），立刻按新播放位置维护窗口
    invalidatePrefetch()
    scheduleWindow()
    scheduleCurrentFill()
  }
  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys) => {
    if (!keys.includes('player.isSmartCache') && !keys.includes('player.cacheAheadCount') && !keys.includes('player.togglePlayMethod')) return
    invalidatePrefetch()
    scheduleWindow()
    scheduleCurrentFill()
  }

  const handleAppStateChanged = (state: string) => {
    // 仅在用户开启「仅后台预取」时，回到前台才取消在途任务；
    // 否则严格按用户设置的窗口继续预取
    if (state === 'active' && isBackgroundOnly()) invalidatePrefetch()
    scheduleWindow()
    scheduleCurrentFill()
  }

  global.app_event.on('play', handlePlay)
  global.app_event.on('musicToggled', handleMusicToggled)
  global.state_event.on('configUpdated', handleConfigUpdated)
  AppState.addEventListener('change', handleAppStateChanged)
}
