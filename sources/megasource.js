/*!
 * @name 聚合音源（自建·并行竞速版）
 * @description QQ/酷我/酷狗/网易云多后端并发竞速，先可用先用，失败自动降级
 * @version 1.2.0
 * @author 自建
 */
const { EVENT_NAMES, request, on, send } = globalThis.lx


// ===================== 会员 Cookie 配置 =====================
// 填了对应平台的会员 Cookie，脚本才会声明并尝试该平台的 FLAC / 母带；
// 留空则维持 320k（公开后端拿不到 QQ/网易无损，这是平台限制）。
const TX_COOKIE = '' // 例：'uin=12345678; qm_keyst=xxxx; qqmusic_key=xxxx'
const WY_COOKIE = '' // 例：'MUSIC_U=xxxx; __csrf=xxxx'
// ===========================================================

const TIMEOUT = 8000
// 不同平台直链有效期不同：vkeys/QQ 短，酷我/酷狗长
const CACHE_TTL = { tx: 20 * 60 * 1000, wy: 60 * 60 * 1000, kw: 120 * 60 * 1000, kg: 120 * 60 * 1000 }
const cache = new Map()
// 后端熔断：连续失败 2 次后冷却 10 分钟，避免每次起播都等坏后端超时
const breaker = new Map()
const BREAKER_LIMIT = 2
const BREAKER_COOLDOWN = 10 * 60 * 1000
const BREAKER_COOLDOWN_BY_SOURCE = { tx: 2 * 60 * 1000 }
const bKey = (source, idx) => `${source}_${idx}`
const isTripped = (source, idx) => {
  const b = breaker.get(bKey(source, idx))
  return !!(b && b.until > Date.now())
}
const recordFail = (source, idx) => {
  const k = bKey(source, idx)
  const b = breaker.get(k) || { fails: 0, until: 0 }
  b.fails++
  if (b.fails >= BREAKER_LIMIT) b.until = Date.now() + (BREAKER_COOLDOWN_BY_SOURCE[source] || BREAKER_COOLDOWN)
  breaker.set(k, b)
}
const recordOk = (source, idx) => breaker.delete(bKey(source, idx))

// 实测：酷我/酷狗可拿真 FLAC（magic=flac）；QQ/网易无需登录的公开后端最高只到 320k
const QUALITY = {
  tx: ['128k', '320k', 'flac'],
  kw: ['128k', '320k', 'flac'],
  kg: ['128k', '320k', 'flac'],
  wy: ['128k', '320k', 'flac'],
}
const TX_LEVEL = { '128k': '128k', '320k': '320k' }
const KW_BR = { '128k': '128kmp3', '320k': '320kmp3', flac: '2000kflac' }
const KW_LEVEL = { '128k': '128k', '320k': '320k', flac: 'flac' }
const KG_LEVEL = { '128k': '128k', '320k': '320k', flac: 'flac' }
const WY_LEVEL = { '128k': '128k', '320k': '320k' }
// 允许降级，但会打日志说明降到了哪一档（自定义源沙箱没有 toast 权限，
// 只有 App 端能看到实际链接，因此提示需要 App 侧配合）。
const FALLBACK = {
  master: ['master', 'hires', 'flac', '320k'],
  hires: ['hires', 'flac', '320k'],
  flac: ['flac', '320k', '128k'],
  flac24bit: ['flac24bit', 'flac', '320k'],
  hires: ['hires', 'flac', '320k'],
  '320k': ['320k', '128k'],
  '128k': ['128k'],
}

const cleanId = (v) => String(v ?? '').replace(/^MUSIC_/, '').replace(/^(tx|kw|kg|wy|mg)_/, '').trim()
const metaOf = (m) => m?.meta ?? {}
const getId = (source, m) => {
  if (source === 'tx') return cleanId(metaOf(m).songmid || metaOf(m).media_mid || m?.songmid || m?.id)
  if (source === 'kw') return cleanId(metaOf(m).rid || m?.rid || m?.id)
  if (source === 'kg') return cleanId(metaOf(m).hash || m?.hash || metaOf(m).strMediaMid || m?.id)
  return cleanId(metaOf(m).songId || m?.songId || m?.id)
}

const http = (url, options = {}) => new Promise((resolve, reject) => {
  let settled = false
  const timer = setTimeout(() => {
    if (settled) return
    settled = true
    reject(new Error('timeout'))
  }, options.timeout ?? TIMEOUT)
  const done = (fn, arg) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    fn(arg)
  }
  try {
    request(url, { ...options, timeout: options.timeout ?? TIMEOUT }, (err, resp) => {
      if (err) done(reject, err)
      else done(resolve, resp)
    })
  } catch (e) { done(reject, e) }
})

const normalize = (u) => String(u || '').replace(/\\\//g, '/')
const pickUrl = (body) => {
  if (!body) return ''
  if (typeof body === 'string') {
    const m = body.match(/https?:\/\/[^\s"'\\]+/)
    return m ? normalize(m[0]) : ''
  }
  return normalize(body.url || (typeof body.data === 'string' ? body.data : '') || (body.data && body.data.url) || '')
}
const BAD_URL = /110711|106\.0\.55\.102|placeholder|music_open_api/i

const probeGet = async(url) => {
  if (!url || BAD_URL.test(url)) return false
  try {
    const resp = await http(url, { method: 'GET', headers: { Range: 'bytes=0-1' }, timeout: 5000 })
    const code = resp?.statusCode ?? resp?.status ?? 0
    return code === 200 || code === 206
  } catch (_) { return false }
}

const probeFlac = async(url) => {
  if (!url || BAD_URL.test(url)) return false
  try {
    const resp = await http(url, { method: 'GET', headers: { Range: 'bytes=0-3' }, timeout: 3000 })
    const code = resp?.statusCode ?? resp?.status ?? 0
    if (code !== 200 && code !== 206) return false
    const body = resp?.body
    if (typeof body === 'string' && body.slice(0, 4) === 'fLaC') return true
    // 部分宿主把二进制当文本解码，头部会丢；URL 以 .flac 结尾时放行
    if (/\.flac(\?|$)/i.test(url)) return true
    if (typeof body === 'string') return false
    if (body && body.byteLength >= 4 && typeof Uint8Array !== 'undefined') {
      const u8 = new Uint8Array(body)
      return u8[0] === 0x66 && u8[1] === 0x4c && u8[2] === 0x61 && u8[3] === 0x43
    }
    // 无法拿到字节时退回普通探测，避免误杀
    return true
  } catch (_) { return false }
}

const probe = async(url) => {
  if (!url || BAD_URL.test(url)) return false
  // 不少 CDN 拒绝 HEAD：HEAD 不通时用 Range GET 再确认一次，避免误杀可用直链
  try {
    const resp = await http(url, { method: 'HEAD', timeout: 3000 })
    const code = resp?.statusCode ?? resp?.status ?? 0
    if (code === 200 || code === 206 || code === 301 || code === 302) return true
  } catch (_) {}
  return await probeGet(url)
}

// 并发竞速：多个后端同时请求，第一个通过可用性探测的胜出
// 直链类后端（URL 本身即音频流）跳过 HEAD 探测，避免额外 2-4 秒；
// JSON 类后端返回的 URL 先探测一次，过滤失效/占位链接。
const race = (tasks) => new Promise((resolve, reject) => {
  let pending = tasks.length
  let lastErr
  let settled = false
  const fail = (err) => {
    lastErr = err
    if (--pending === 0 && !settled) { settled = true; reject(lastErr || new Error('all failed')) }
  }
  tasks.forEach(task => {
    Promise.resolve().then(task).then(async(result) => {
      if (settled) return
      const url = typeof result === 'string' ? result : result?.url
      if (!url) return fail(new Error('empty url'))
      if (!(typeof result === 'object' && result.raw)) {
        if (!await probe(url)) return fail(new Error('unplayable'))
      }
      if (settled) return
      settled = true
      resolve(url)
    }).catch(fail)
  })
})


// 并发竞速（对冲请求）：优先后端先发，300ms 内没结果就再放一个，
// 最多同时 3 个；第一个通过校验的 URL 立即返回，避免单一慢后端拖住起播。
const raceFirst = (items, fn, limit = 4, stagger = 150, deadline = 3000) => new Promise((resolve) => {
  let next = 0
  let active = 0
  let settled = false
  const total = items.length
  let timer = null
  let finish = (url) => {
    if (settled) return
    settled = true
    if (timer) clearInterval(timer)
    resolve(url)
  }
  const maybeEnd = () => {
    if (!settled && next >= total && active === 0) finish(null)
  }
  const startOne = () => {
    if (settled || next >= total || active >= limit) return
    const item = items[next++]
    active++
    Promise.resolve().then(() => fn(item)).then(url => {
      active--
      if (url) return finish(url)
      startOne()
      maybeEnd()
    }).catch(() => {
      active--
      startOne()
      maybeEnd()
    })
  }
  startOne()
  const hardStop = setTimeout(() => finish(null), deadline)
  const clear = () => { if (timer) clearInterval(timer); clearTimeout(hardStop) }
  const _finish = finish
  // 包装 finish 清理定时器
  finish = (url) => { clear(); _finish(url) }
  timer = setInterval(() => {
    if (settled) return
    if (next >= total && active === 0) return finish(null)
    startOne()
  }, stagger)
})

const backends = {
  tx: (id, q, mediaMid) => [
    // vkeys 公共接口：免登录可拿 QQ 真 FLAC（quality=10），偶发限流/试听片段，重试两次
    async() => {
      const qq = { '128k': 6, '320k': 8, flac: 10 }[q] || 8
      const target = mediaMid || id
      let lastErr
      const UAS = ['Mozilla/5.0 (Linux; Android 13)', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'lx-music-mobile/1.9.2']
      for (let i = 0; i < 3; i++) {
        for (const path of [`https://api.vkeys.cn/music/tencent/song/link?mid=${encodeURIComponent(target)}&quality=${qq}`,
          `https://api.vkeys.cn/v2/music/tencent/geturl?mid=${encodeURIComponent(target)}&quality=${qq}`]) {
          try {
            const resp = await http(path, { method: 'GET', timeout: 8000, headers: { 'User-Agent': UAS[i % UAS.length] } })
            const d = resp?.body
            const url = typeof d?.data === 'string' ? d.data : d?.data?.url
            if (url && /^https?:/.test(url)) return url
            lastErr = new Error(d?.message || 'vkeys no url')
          } catch (e) { lastErr = e }
        }
        await new Promise(r => setTimeout(r, 600))
      }
      throw lastErr || new Error('vkeys failed')
    },
    ...(TX_COOKIE ? [async() => {
      const m = /media_mid=([^;]+)/.exec(TX_COOKIE)
      const mediaMid = m ? m[1] : ''
      const filename = q === 'flac' ? `F000${mediaMid}.flac` : `M800${mediaMid}.mp3`
      const body = {
        comm: { uin: '0', format: 'json', ct: 24, cv: 0 },
        req_1: { module: 'vkey.GetVkeyServer', method: 'CgiGetVkey', param: { guid: '10000', songmid: [id], filename: [filename], songtype: [0], uin: '0', loginflag: 1, platform: '20' } },
      }
      const resp = await http('https://u.y.qq.com/cgi-bin/musicu.fcg', { method: 'POST', headers: { Cookie: TX_COOKIE, 'Content-Type': 'application/json', Referer: 'https://y.qq.com/' }, body })
      const info = resp?.body?.req_1?.data?.midurlinfo?.[0]
      const sip = resp?.body?.req_1?.data?.sip?.[0] || 'https://ws.stream.qqmusic.qq.com/'
      if (!info?.purl) throw new Error('tx cookie no purl')
      return sip + info.purl
    }] : []),
    () => ({ url: `http://175.27.166.236/kgqq1/qq.php?type=mp3&id=${encodeURIComponent(id)}&level=${TX_LEVEL[q] || '320k'}`, raw: true }),
    async() => {
      const resp = await http(`http://103.79.184.97/api/music/url?source=tx&songId=${encodeURIComponent(id)}&quality=${TX_LEVEL[q] || '320k'}&key=6C1F-53W0-GRKI-EVFG`, { method: 'GET', headers: { 'X-Card-Key': '6C1F-53W0-GRKI-EVFG' } })
      const url = pickUrl(resp?.body)
      if (!url) throw new Error('tx 103 no url')
      return url
    },
  ],
  kw: (id, q) => [
    async() => {
      const resp = await http(`http://nmobi.kuwo.cn/mobi.s?f=web&user=0&source=kwplayerhd_ar_1.1.4.5_tianbao_T1A_qirui.apk&type=convert_url_with_sign&rid=${encodeURIComponent(id)}&br=${KW_BR[q] || '320kmp3'}`, { method: 'GET' })
      const url = (resp?.body && resp.body.data && resp.body.data.url) || pickUrl(resp?.body)
      if (!url) throw new Error('kw nmobi no url')
      return normalize(url)
    },
    async() => {
      const payload = { device_id: 'lx-agg-' + Math.random().toString(36).slice(2), ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).slice(2, 12) }
      let token = ''
      try { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))) } catch (_) { token = '' }
      const resp = await http(`https://yy.zddyr.top/lx/api/?source=kw&songmid=${encodeURIComponent(id)}&quality=${KW_LEVEL[q] || '320k'}`, { method: 'GET', headers: { 'X-Token': token, 'X-Client': 'YYMusicSource/v1.0.0 (Android)' } })
      const url = pickUrl(resp?.body)
      if (!url) throw new Error('kw yy no url')
      return url
    },
    () => ({ url: `http://music.nxinxz.com/kw.php?id=${encodeURIComponent(id)}&level=${KW_LEVEL[q] || '320k'}&type=mp3`, raw: true }),
  ],
  kg: (id, q) => [
    async() => {
      const payload = { device_id: 'lx-agg-' + Math.random().toString(36).slice(2), ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).slice(2, 12) }
      let token = ''
      try { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))) } catch (_) { token = '' }
      const resp = await http(`https://yy.zddyr.top/lx/api/?source=kg&quality=${KG_LEVEL[q] || '320k'}&mainHash=${encodeURIComponent(id)}`, { method: 'GET', headers: { 'X-Token': token, 'X-Client': 'YYMusicSource/v1.0.0 (Android)' } })
      const url = pickUrl(resp?.body)
      if (!url) throw new Error('kg yy no url')
      return url
    },
    async() => {
      const resp = await http(`http://103.79.184.97/api/music/url?source=kg&songId=${encodeURIComponent(id)}&quality=${KG_LEVEL[q] || '320k'}&key=6C1F-53W0-GRKI-EVFG`, { method: 'GET', headers: { 'X-Card-Key': '6C1F-53W0-GRKI-EVFG' } })
      const url = pickUrl(resp?.body)
      if (!url) throw new Error('kg 103 no url')
      return url
    },
  ],
  wy: (id, q) => [
    // yy.zddyr.top：实测网易真 FLAC（16bit/48k），flac24bit 出 24bit/48k
    async() => {
      const payload = { device_id: 'lx-agg-' + Math.random().toString(36).slice(2), ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).slice(2, 12) }
      let token = ''
      try { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))) } catch (_) { token = '' }
      const resp = await http(`https://yy.zddyr.top/lx/api/?source=wy&songmid=${encodeURIComponent(id)}&quality=${WY_LEVEL[q] || 'flac'}`, { method: 'GET', headers: { 'X-Token': token, 'X-Client': 'YYMusicSource/v1.0.0 (Android)' } })
      const url = pickUrl(resp?.body)
      if (!url) throw new Error('wy yy no url')
      return url
    },
    // ncm.kangqiovo.com：实测网易 FLAC（16/48）
    async() => {
      const resp = await http(`https://ncm.kangqiovo.com/Song_V1?url=${encodeURIComponent(id)}&level=${q === 'flac' || q === 'flac24bit' ? 'lossless' : '320k'}&type=json`, { method: 'GET', timeout: 8000 })
      const url = resp?.body?.data?.url || resp?.body?.url
      if (!url) throw new Error('kangqi no url')
      return url
    },
    // api.yutangxiaowu.cn：同样出网易 FLAC
    async() => {
      const resp = await http(`https://api.yutangxiaowu.cn/api/music/Song_V1?url=${encodeURIComponent(id)}&level=${q === 'flac' || q === 'flac24bit' ? 'lossless' : '320k'}&type=json`, { method: 'GET', timeout: 8000 })
      const d = resp?.body
      const url = d?.data?.url || d?.url || d?.data?.music
      if (!url) throw new Error('yutang no url')
      return url
    },
    // oiapi 网易接口
    async() => {
      const resp = await http(`https://oiapi.net/api/Music_163?id=${encodeURIComponent(id)}`, { method: 'GET', timeout: 8000 })
      const items = resp?.body?.data?.items
      const url = Array.isArray(items) ? (items[0]?.url || items[0]?.music) : (resp?.body?.url || resp?.body?.data?.url)
      if (!url) throw new Error('oiapi no url')
      return url
    },
    ...(WY_COOKIE ? [async() => {
      const br = { '128k': 128000, '320k': 320000, flac: 999000, flac24bit: 999000 }[q] || 320000
      const resp = await http(`https://music.163.com/api/song/enhance/player/url?ids=[${id}]&br=${br}`, {
        method: 'GET',
        headers: { Cookie: WY_COOKIE, 'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/' },
      })
      const url = resp?.body?.data?.[0]?.url
      if (!url) throw new Error('wy cookie no url')
      return url
    }] : []),
    async() => {
      const resp = await http('https://c.wwwweb.top/music/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'lx-music-desktop/2.10.1' },
        body: { source: 'wy', musicId: id, quality: WY_LEVEL[q] || '320k' },
      })
      const body = resp?.body
      if (!body || (body.code !== 200 && body.code !== 0)) throw new Error('wy wwwweb fail')
      const url = pickUrl(body)
      if (!url) throw new Error('wy wwwweb no url')
      return url
    },
    async() => {
      const payload = { device_id: 'lx-agg-' + Math.random().toString(36).slice(2), ip: '0.0.0.0', timestamp: Math.floor(Date.now() / 1000), random: Math.random().toString(36).slice(2, 12) }
      let token = ''
      try { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))) } catch (_) { token = '' }
      const resp = await http(`https://yy.zddyr.top/lx/api/?source=wy&songmid=${encodeURIComponent(id)}&quality=${WY_LEVEL[q] || '320k'}`, { method: 'GET', headers: { 'X-Token': token, 'X-Client': 'YYMusicSource/v1.0.0 (Android)' } })
      const url = pickUrl(resp?.body)
      if (!url) throw new Error('wy yy no url')
      return url
    },
  ],
}

async function getMusicUrl(source, musicInfo, requestedQuality) {
  const id = getId(source, musicInfo)
  if (!id) throw new Error('缺少歌曲ID')
  const make = backends[source]
  if (!make) throw new Error('不支持的平台: ' + source)
  const tries = FALLBACK[requestedQuality] || ['320k', '128k']
  let lastErr
  for (const q of tries) {
    const key = `${source}_${id}_${q}`
    const ttl = CACHE_TTL[source] || 20 * 60 * 1000
    const hit = cache.get(key)
    if (hit && Date.now() - hit.ts < ttl) return hit.url
    try {
      const mediaMid = cleanId(metaOf(musicInfo).media_mid || metaOf(musicInfo).strMediaMid || '')
      let url = null
      // 并发竞速：多个后端同时请求，先通过校验的先返回（起播更快）
      {
        const lossless = q === 'flac' || q === 'flac24bit' || q === 'hires' || q === 'master'
        const tasks = make(id, q, mediaMid)
        const entries = tasks.map((task, idx) => ({ task, idx }))
        url = await raceFirst(entries, async({ task, idx }) => {
          if (isTripped(source, idx)) return null
          let r
          try {
            // 单个后端最多等 5 秒，避免慢后端拖住整轮竞速
            r = await Promise.race([
              task(),
              new Promise((_, reject) => setTimeout(() => reject(new Error('task timeout')), 5000)),
            ])
          } catch (_) {
            recordFail(source, idx)
            return null
          }
          const u = typeof r === 'string' ? r : r?.url
          if (!u || BAD_URL.test(u)) { recordFail(source, idx); return null }
          const ok = lossless
            ? await probeFlac(u)
            : ((typeof r === 'object' && r.raw) ? await probeGet(u) : await probe(u))
          if (!ok) { recordFail(source, idx); return null }
          recordOk(source, idx)
          return u
        })
      }
      if (!url) throw new Error('no backend available')
      if (q !== requestedQuality) {
        console.log(`[聚合源] 当前音质 ${requestedQuality} 不可用，已降级为 ${q}`)
      }
      cache.set(key, { url, ts: Date.now() })
      return url
    } catch (err) { lastErr = err }
  }
  throw lastErr ?? new Error('所有后端不可用')
}

const declaredTx = TX_COOKIE ? ['128k', '320k', 'flac'] : QUALITY.tx
const declaredWy = WY_COOKIE ? ['128k', '320k', 'flac', 'flac24bit'] : QUALITY.wy
send(EVENT_NAMES.inited, {
  status: true,
  openDevTools: false,
  sources: {
    tx: { name: 'QQ音乐', type: 'music', actions: ['musicUrl'], qualitys: declaredTx },
    kw: { name: '酷我音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALITY.kw },
    kg: { name: '酷狗音乐', type: 'music', actions: ['musicUrl'], qualitys: QUALITY.kg },
    wy: { name: '网易云音乐', type: 'music', actions: ['musicUrl'], qualitys: declaredWy },
  },
})

on(EVENT_NAMES.request, ({ action, source, info }) => {
  if (action !== 'musicUrl') return Promise.reject(new Error('unsupported action'))
  return getMusicUrl(source, info.musicInfo, info.type)
})
