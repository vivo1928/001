/**
 * 获取远端文件真实大小（字节）：
 * 优先 HEAD 的 Content-Length；不少音源 CDN 不支持 HEAD 或返回 0，
 * 再用 Range: bytes=0-0 读 Content-Range 的总大小。
 * 拿不到返回 null（调用方不要瞎猜，避免显示错误大小）。
 */
export const getRemoteFileSize = async(url: string): Promise<number | null> => {
  const UA = 'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36'
  const tryParse = (v: string | null): number | null => {
    if (!v) return null
    const n = Number(v)
    return Number.isFinite(n) && n > 1024 ? n : null
  }
  try {
    const resp = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA, Accept: '*/*' } })
    const size = tryParse(resp.headers.get('content-length'))
    if (size) return size
  } catch {}
  try {
    const resp = await fetch(url, { method: 'GET', headers: { 'User-Agent': UA, Accept: '*/*', Range: 'bytes=0-0' } })
    const cr = resp.headers.get('content-range')
    if (cr) {
      const m = /\/(\d+)\s*$/.exec(cr)
      if (m) return Number(m[1]) || null
    }
    return tryParse(resp.headers.get('content-length'))
  } catch {
    return null
  }
}

export const formatFileSize = (bytes: number): string => {
  const mb = bytes / 1024 / 1024
  return `${mb >= 10 ? mb.toFixed(1) : mb.toFixed(2)}MB`
}
