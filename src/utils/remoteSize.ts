/**
 * 获取远端文件真实大小（字节）。
 * 兼容：
 * - HEAD 不支持的 CDN → Range: bytes=0-1 读 Content-Range
 * - QQ/网易 CDN 校验 Referer/UA → 补头部重试
 * - chunked 响应 content-length 为 0 → 换 Range
 * 拿不到返回 null（调用方不要猜，避免显示错误大小）
 */
const UA = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'

const parseLen = (v: string | null): number | null => {
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) && n > 1024 ? n : null
}

const headersFor = (url: string): Record<string, string> => {
  const h: Record<string, string> = { 'User-Agent': UA, Accept: '*/*' }
  if (/qqmusic\.qq\.com|y\.qq\.com/.test(url)) h.Referer = 'https://y.qq.com/'
  if (/music\.126\.net|163\.com/.test(url)) h.Referer = 'https://music.163.com/'
  if (/kugou\.com/.test(url)) h.Referer = 'https://www.kugou.com/'
  if (/kuwo\.cn/.test(url)) h.Referer = 'https://www.kuwo.cn/'
  return h
}

export const getRemoteFileSize = async(url: string): Promise<number | null> => {
  const headers = headersFor(url)
  // 1) HEAD
  try {
    const resp = await fetch(url, { method: 'HEAD', headers })
    const size = parseLen(resp.headers.get('content-length'))
    if (size) return size
  } catch {}
  // 2) Range 0-1，读 Content-Range 总长度（部分 CDN 只在这里给总大小）
  for (const range of ['bytes=0-1', 'bytes=0-0']) {
    try {
      const resp = await fetch(url, { method: 'GET', headers: { ...headers, Range: range } })
      const cr = resp.headers.get('content-range')
      if (cr) {
        const m = /\/(\d+)\s*$/.exec(cr)
        if (m) { const n = Number(m[1]); if (n > 1024) return n }
      }
      const size = parseLen(resp.headers.get('content-length'))
      // 206 的 content-length 是分片长度，不能当总大小；只有非 206 才用
      if (size && resp.status !== 206) return size
    } catch {}
  }
  return null
}

export const formatFileSize = (bytes: number): string => {
  const mb = bytes / 1024 / 1024
  return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)}MB`
}
