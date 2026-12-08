import { useRef, useImperativeHandle, forwardRef, useState, useCallback, useEffect } from 'react'
import { View, TouchableHighlight, ScrollView } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import settingState from '@/store/setting/state'
import { getMusicUrl } from '@/core/music/online'
import { getRemoteFileSize, formatFileSize } from '@/utils/remoteSize'

const QUALITY_MAP: Record<LX.Quality, string> = {
  '128k': 'download_quality_standard',
  '320k': 'download_quality_high',
  flac: 'download_quality_lossless',
  flac24bit: 'download_quality_24bit',
  '192k': 'download_quality_high',
  ape: 'download_quality_lossless',
  wav: 'download_quality_lossless',
  '64k': 'download_quality_standard',
  '32k': 'download_quality_standard',
  hires: 'download_quality_hires',
  master: 'download_quality_master',
  atmos: 'download_quality_atmos',
  atmos_plus: 'download_quality_atmos_plus',
}

// 音质显示顺序（低→高）
// 已解析到的真实大小缓存（键：歌曲 id|音质），避免每次打开弹窗重复解析、减少失败抖动
const sizeCache = new Map<string, string>()

const QUALITY_DISPLAY_ORDER: LX.Quality[] = ['32k', '64k', '128k', '192k', '320k', 'ape', 'wav', 'flac', 'flac24bit', 'hires', 'atmos', 'atmos_plus', 'master']

export interface DownloadQualityModalType {
  show: (musicInfo: LX.Music.MusicInfoOnline, options: { onSelect: (quality: LX.Quality) => void, showFileSize?: boolean }) => void
}

export default forwardRef<DownloadQualityModalType>((_props, ref) => {
  const dialogRef = useRef<DialogType>(null)
  const [musicInfo, setMusicInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
  const [onSelect, setOnSelect] = useState<((quality: LX.Quality) => void) | null>(null)
  const [showFileSize, setShowFileSize] = useState(false)
  const [remoteSizes, setRemoteSizes] = useState<Record<string, string>>({})
  const [resolving, setResolving] = useState<Record<string, boolean>>({})
  const theme = useTheme()
  const t = useI18n()

  useImperativeHandle(ref, () => ({
    show(musicInfo, options) {
      setMusicInfo(musicInfo)
      setOnSelect(() => options.onSelect)
      setShowFileSize(options.showFileSize ?? false)
      // 始终先渲染 Dialog 再显示
      requestAnimationFrame(() => {
        dialogRef.current?.setVisible(true)
      })
    },
  }))

  const handleSelect = useCallback((quality: LX.Quality) => {
    requestAnimationFrame(() => {
      onSelect?.(quality)
      dialogRef.current?.setVisible(false)
    })
  }, [onSelect])

  const getFileSize = (quality: LX.Quality): string | null => {
    if (!musicInfo || !showFileSize) return null
    if (remoteSizes[quality]) return remoteSizes[quality]
    const cached = sizeCache.get(`${musicInfo.id}|${quality}`)
    if (cached) return cached
    // 先尝试 qualitys 数组
    const qualityInfo = musicInfo.meta.qualitys?.find(q => q.type === quality)
    if (qualityInfo?.size) return qualityInfo.size
    // 回退到 _qualitys 字典
    const q = musicInfo.meta._qualitys?.[quality]
    return q?.size ?? null
  }

  const getAvailableQualities = (): LX.Quality[] => {
    if (!musicInfo) return []
    const _qualitys = musicInfo.meta._qualitys ?? {}
    const sourceQualities = global.lx.qualityList[musicInfo.source] ?? []
    const allQualities = new Set<LX.Quality>()
    // API 实际返回的音质
    for (const q of Object.keys(_qualitys) as LX.Quality[]) {
      if (_qualitys[q] != null) allQualities.add(q)
    }
    const isUserApiSource = /^user_api/.test(String(settingState.setting['common.apiSource'] ?? ''))
    // 补充插件声明但 API 未返回的音质：
    // 自定义源直接信任脚本声明（母带/全景声也可下载）；内置源只补 flac24bit 以上
    for (const q of sourceQualities) {
      if (_qualitys[q] != null) continue
      if (isUserApiSource || QUALITY_DISPLAY_ORDER.indexOf(q) > QUALITY_DISPLAY_ORDER.indexOf('flac24bit')) {
        allQualities.add(q)
      }
    }
    return QUALITY_DISPLAY_ORDER.filter(q => allQualities.has(q))
  }

  // 自定义源：弹窗里为缺失大小的档位（母带/全景声/Hi-Res 等）实时解析真实大小，
  // 走源脚本取链 + HEAD/Range 读 Content-Length，拿不到就不显示（不瞎标）
  useEffect(() => {
    if (!musicInfo || !showFileSize) return
    if (!/^user_api/.test(String(settingState.setting['common.apiSource'] ?? ''))) return
    let cancelled = false
    const missing = getAvailableQualities().filter(q => !getFileSize(q))
    if (!missing.length) return
    void (async () => {
      for (const q of missing) {
        if (cancelled) return
        setResolving(prev => ({ ...prev, [q]: true }))
        try {
          const url = await getMusicUrl({ musicInfo, quality: q, isRefresh: false, allowToggleSource: false })
          if (!url) continue
          const bytes = await getRemoteFileSize(url)
          if (bytes) {
            const text = formatFileSize(bytes)
            sizeCache.set(`${musicInfo.id}|${q}`, text)
            setRemoteSizes(prev => ({ ...prev, [q]: text }))
          }
        } catch {} finally {
          if (!cancelled) setResolving(prev => { const next = { ...prev }; delete next[q]; return next })
        }
      }
    })()
    return () => { cancelled = true }
  }, [musicInfo, showFileSize])

  return (
    <Dialog ref={dialogRef} title={t('download_quality_title')} closeBtn={true} keyHide={true} bgHide={true}>
      <ScrollView style={styles.list}>
        {
          musicInfo && getAvailableQualities().map(quality => {
            const size = getFileSize(quality) ?? (resolving[quality] ? '计算中…' : null)
            return (
              <TouchableHighlight
                key={quality}
                style={styles.item}
                underlayColor={theme['c-primary-dark-200-alpha-600']}
                onPress={() => handleSelect(quality)}
                accessibilityRole="button"
                accessibilityLabel={size
                  ? `${t(QUALITY_MAP[quality] as any)}，${t('download_file_size', { size })}`
                  : t(QUALITY_MAP[quality] as any)}
              >
                <View style={styles.itemContent}>
                  <Text size={14} color={theme['c-font']}>{t(QUALITY_MAP[quality] as any)}</Text>
                  {size
                    ? (
                        <Text size={12} color={theme['c-font-label']} style={styles.fileSize}>
                          {t('download_file_size', { size })}
                        </Text>
                      )
                    : null}
                </View>
              </TouchableHighlight>
            )
          })
        }
      </ScrollView>
    </Dialog>
  )
})

const styles = createStyle({
  list: {
    maxHeight: 300,
    marginTop: 5,
    marginBottom: 15,
    marginLeft: 5,
    marginRight: 5,
  },
  item: {
    paddingLeft: 10,
    paddingRight: 10,
    paddingTop: 12,
    paddingBottom: 12,
    borderRadius: 4,
  },
  itemContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fileSize: {
    marginLeft: 10,
  },
})
