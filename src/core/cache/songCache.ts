import playerState from '@/store/player/state'
import { userApiLog } from '@/utils/userApiLog'
import {
  clearMusicUrlByMusic,
  clearQualityMappingByMusic,
  clearSongCacheSuppression,
  getPendingSongCacheCleanups,
  removePendingSongCacheCleanups,
  rotateSongCacheGeneration,
} from '@/utils/data'
import { removeCacheKeys } from '@/plugins/player/utils'

let lastCurrentCacheKey: string | null = null
let flushing = false

const getMusicCacheKey = (musicInfo?: LX.Music.MusicInfo | null) =>
  musicInfo ? `${musicInfo.source}:${musicInfo.id}` : ''

/**
 * 清理待删除的旧代次音频。
 * 只删除已经切离的歌曲；当前正在播放的歌曲保留文件，避免播放中断。
 */
export const flushPendingSongCacheCleanups = async() => {
  if (flushing) return
  flushing = true
  try {
    const current = playerState.playMusicInfo.musicInfo
    const currentKey = getMusicCacheKey(current)
    const entries = getPendingSongCacheCleanups().filter(entry => `${entry.source}:${entry.id}` !== currentKey)
    if (!entries.length) return
    const keys = entries.flatMap(entry => entry.keys)
    if (keys.length) {
      try {
        await removeCacheKeys(keys)
      } catch (err: any) {
        userApiLog('cache cleanup fail', { count: entries.length, message: err?.message ?? String(err) })
        return
      }
    }
    await removePendingSongCacheCleanups(entries)
    userApiLog('cache cleanup', { songs: entries.length, keys: keys.length })
  } finally {
    flushing = false
  }
}

/**
 * 清理单曲缓存：递增该歌曲缓存代次，清掉全部音质的链接缓存与音质映射。
 * 当前正在播放时不删除音频文件、不打断播放，只挂起待切歌清理；
 * 切歌后再由 flushPendingSongCacheCleanups 删除旧代次文件。
 */
export const clearSongCache = async(musicInfo: LX.Music.MusicInfo) => {
  const current = playerState.playMusicInfo.musicInfo
  const isCurrent = !!current && current.source === musicInfo.source && current.id === musicInfo.id
  const { oldGeneration, newGeneration } = await rotateSongCacheGeneration(musicInfo)
  await Promise.all([
    clearMusicUrlByMusic(musicInfo).catch(() => {}),
    clearQualityMappingByMusic(musicInfo).catch(() => {}),
  ])
  userApiLog('cache clear', { id: musicInfo.id, source: musicInfo.source, current: isCurrent, oldGeneration, newGeneration })
  if (!isCurrent) await flushPendingSongCacheCleanups()
}

export const initSongCache = () => {
  lastCurrentCacheKey = getMusicCacheKey(playerState.playMusicInfo.musicInfo)
  global.app_event.on('musicToggled', () => {
    const currentKey = getMusicCacheKey(playerState.playMusicInfo.musicInfo)
    if (currentKey === lastCurrentCacheKey) return
    lastCurrentCacheKey = currentKey
    // 只有当前播放歌曲真正变化时才推进待清理音频的删除；暂停/恢复不触发。
    if (playerState.playMusicInfo.musicInfo) void clearSongCacheSuppression(playerState.playMusicInfo.musicInfo)
    void flushPendingSongCacheCleanups()
  })
  void flushPendingSongCacheCleanups()
}
