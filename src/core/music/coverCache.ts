import { appLog } from '@/utils/appLog'
import { getPicUrl } from '@/core/music/online'
import { getData, saveData } from '@/plugins/storage'

/**
 * 列表封面（专辑图）解析与缓存。
 *
 * 设计目标：
 * - 搜索结果自带 picUrl 的（QQ/网易）直接使用，零请求；
 * - 酷我/酷狗/咪咕搜索不带封面时，复用 getPicUrl 的换源能力（本平台失败后跨平台找同名同歌手封面）；
 * - 内存 LRU + 磁盘缓存 + 负缓存 + 并发上限，避免列表滚动时请求风暴；
 * - 不抛错、不阻塞 UI，失败返回 null 由界面显示占位块。
 */

const MEMORY_MAX = 300
const NEGATIVE_TTL = 10 * 60 * 1000
const DISK_TTL = 7 * 24 * 60 * 60 * 1000
const MAX_CONCURRENT = 2
const DISK_PREFIX = 'music_cover:'

interface CoverEntry {
  url: string | null
  ts: number
}

const memory = new Map<string, CoverEntry>()
const inflight = new Map<string, Promise<string | null>>()

let activeCount = 0
const waitQueue: Array<() => void> = []

const runNext = () => {
  const next = waitQueue.shift()
  if (next) next()
}

const withLimit = <T>(task: () => Promise<T>): Promise<T> => new Promise((resolve, reject) => {
  const run = () => {
    activeCount++
    Promise.resolve()
      .then(task)
      .then(value => {
        activeCount--
        runNext()
        resolve(value)
      })
      .catch(error => {
        activeCount--
        runNext()
        reject(error)
      })
  }
  if (activeCount < MAX_CONCURRENT) run()
  else waitQueue.push(run)
})

const memoryGet = (key: string): string | null | undefined => {
  const entry = memory.get(key)
  if (!entry) return undefined
  if (entry.url == null && Date.now() - entry.ts > NEGATIVE_TTL) {
    memory.delete(key)
    return undefined
  }
  // LRU：命中后移到末尾
  memory.delete(key)
  memory.set(key, entry)
  return entry.url
}

const memorySet = (key: string, url: string | null) => {
  memory.delete(key)
  memory.set(key, { url, ts: Date.now() })
  if (memory.size > MEMORY_MAX) {
    const oldest = memory.keys().next().value
    if (oldest != null) memory.delete(oldest)
  }
}

const diskKey = (source: string, id: string) => `${DISK_PREFIX}${source}:${id}`

const readDisk = async(source: string, id: string): Promise<string | null> => {
  try {
    const data = await getData<{ url?: string, ts?: number }>(diskKey(source, id))
    if (!data?.url || !data.ts || Date.now() - data.ts > DISK_TTL) return null
    return data.url
  } catch {
    return null
  }
}

const writeDisk = (source: string, id: string, url: string) => {
  void saveData(diskKey(source, id), { url, ts: Date.now() }).catch(() => {})
}

const canResolve = (musicInfo: LX.Music.MusicInfoOnline) => {
  return !!(musicInfo?.id && musicInfo.name && musicInfo.singer && musicInfo.source !== 'local')
}

/**
 * 获取列表行封面地址。
 * @returns 可直接展示的图片 URL；拿不到返回 null（调用方显示占位块）。
 */
export const getCoverUrl = async(musicInfo: LX.Music.MusicInfoOnline): Promise<string | null> => {
  if (!musicInfo?.id) return null
  if (musicInfo.meta?.picUrl) return musicInfo.meta.picUrl
  if (!canResolve(musicInfo)) return null

  const key = `${musicInfo.source}:${musicInfo.id}`
  const cached = memoryGet(key)
  if (cached !== undefined) return cached

  const pending = inflight.get(key)
  if (pending) return pending

  const task = withLimit(async() => {
    const diskUrl = await readDisk(musicInfo.source, musicInfo.id)
    if (diskUrl) {
      musicInfo.meta.picUrl = diskUrl
      memorySet(key, diskUrl)
      return diskUrl
    }
    try {
      const url = await getPicUrl({
        musicInfo,
        isRefresh: false,
        allowToggleSource: true,
        onToggleSource: () => {},
      })
      if (url) {
        musicInfo.meta.picUrl = url
        memorySet(key, url)
        writeDisk(musicInfo.source, musicInfo.id, url)
        return url
      }
    } catch (error: any) {
      appLog('cover:fail', { id: musicInfo.id, source: musicInfo.source, message: error?.message ?? String(error) })
    }
    memorySet(key, null)
    return null
  }).finally(() => {
    inflight.delete(key)
  })

  inflight.set(key, task)
  return task
}

/** 清空内存缓存（设置切换/调试用；磁盘缓存保留） */
export const clearCoverMemoryCache = () => {
  memory.clear()
}
