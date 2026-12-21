// 记录自定义源请求时实际使用的请求头，供播放器拉取“同域名”音频时复用，
// 避免 CDN 因缺少 UA/Referer/X-Token 等头信息拒绝（403）。
const hostHeaders = new Map<string, Record<string, string>>()

// 这些头只属于某一次探测/请求，不能复用到播放/预取：
// 例如脚本用 HEAD 失败后改用 GET Range: bytes=0-0 探测链接，
// 若把 Range 一起记录下来，后续预取只会下载 1 字节并写入缓存，
// 导致播放器命中“缓存”后解析失败（清缓存后又会被重新写坏）。
const UNSAFE_HEADER_NAMES = new Set([
  'range', 'content-range', 'content-length', 'content-type',
  'accept-encoding', 'transfer-encoding', 'connection', 'host',
  'if-range', 'if-none-match', 'if-modified-since', 'if-unmodified-since',
  'expect', 'te', 'upgrade',
])
const isSafeHeader = (name: string) => !UNSAFE_HEADER_NAMES.has(name.toLowerCase())

const getHost = (url: string) => {
  try {
    return new URL(url).host.toLowerCase()
  } catch (_) {
    return null
  }
}

export const recordUserApiHeaders = (url: string, headers?: Record<string, any> | null, method?: string) => {
  if (!headers) return
  // HEAD 只是探测，不代表实际拉取音频所需请求头，不记录
  if (String(method || '').toLowerCase() === 'head') return
  const host = getHost(url)
  if (!host) return
  const picked: Record<string, string> = {}
  for (const [k, v] of Object.entries(headers)) {
    if (typeof v !== 'string' || !v) continue
    if (!isSafeHeader(k)) continue
    picked[k] = v
  }
  if (Object.keys(picked).length) hostHeaders.set(host, { ...(hostHeaders.get(host) ?? {}), ...picked })
}

// 仅对完全相同的域名复用，避免把令牌/凭据带到第三方 CDN
export const getRecordedHeaders = (url: string): Record<string, string> | undefined => {
  const host = getHost(url)
  if (!host) return undefined
  return hostHeaders.get(host)
}
