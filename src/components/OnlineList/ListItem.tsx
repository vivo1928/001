import { memo, useEffect, useRef, useState } from 'react'
import { InteractionManager, View, TouchableOpacity } from 'react-native'
// import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import Badge, { type BadgeType } from '@/components/common/Badge'
import { Icon } from '@/components/common/Icon'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { createStyle, type RowInfo } from '@/utils/tools'
import Checkbox from '@/components/common/CheckBox/Checkbox'
import Image from '@/components/common/Image'
import { getThumbUrl, thumbPx } from '@/utils/image'
import { getCoverUrl } from '@/core/music/coverCache'
import { appLog } from '@/utils/appLog'

export const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

// 列表封面尺寸（dp），行高不变，仅横向占位
const COVER_SIZE = Math.min(scaleSizeH(40), ITEM_HEIGHT - 14)
const COVER_GAP = scaleSizeW(8)

const useQualityTag = (musicInfo: LX.Music.MusicInfoOnline) => {
  const t = useI18n()
  const hasQuality = (q: LX.Quality) => musicInfo.meta._qualitys[q] != null && musicInfo.meta._qualitys[q].size !== ''
  let info: { type: BadgeType | null, text: string } = { type: null, text: '' }
  if (hasQuality('master')) {
    info.type = 'normal'
    info.text = t('quality_master')
  } else if (hasQuality('atmos_plus')) {
    info.type = 'normal'
    info.text = t('quality_atmos_plus')
  } else if (hasQuality('atmos')) {
    info.type = 'normal'
    info.text = t('quality_atmos')
  } else if (hasQuality('hires') || hasQuality('flac24bit')) {
    info.type = 'secondary'
    info.text = t('quality_lossless_24bit')
  } else if (hasQuality('flac') || hasQuality('ape')) {
    info.type = 'secondary'
    info.text = t('quality_lossless')
  } else if (hasQuality('320k')) {
    info.type = 'tertiary'
    info.text = t('quality_high_quality')
  }

  return info
}

export default memo(({ item, index, showSource, onPress, onLongPress, onShowMenu, selectedList, rowInfo, isShowAlbumName, isShowInterval, hideMoreButton, showCover }: {
  item: LX.Music.MusicInfoOnline
  index: number
  showSource?: boolean
  onPress: (item: LX.Music.MusicInfoOnline, index: number) => void
  onLongPress: (item: LX.Music.MusicInfoOnline, index: number) => void
  onShowMenu: (item: LX.Music.MusicInfoOnline, index: number, position: { x: number, y: number, w: number, h: number }) => void
  selectedList: LX.Music.MusicInfoOnline[]
  rowInfo: RowInfo
  isShowAlbumName: boolean
  isShowInterval: boolean
  hideMoreButton?: boolean
  showCover?: boolean
}) => {
  const theme = useTheme()
  const t = useI18n()

  // 封面地址：优先使用元数据自带（QQ/网易），没有则按需异步解析（跨平台兜底）
  const [coverUrl, setCoverUrl] = useState<string | null>(item.meta?.picUrl ?? null)

  useEffect(() => {
    appLog('list:cover', { id: item.id, show: !!showCover, size: COVER_SIZE })
    setCoverUrl(item.meta?.picUrl ?? null)
    if (!showCover || item.meta?.picUrl) return
    let cancelled = false
    const task = InteractionManager.runAfterInteractions(() => {
      void getCoverUrl(item).then(url => {
        if (!cancelled && url) setCoverUrl(url)
      }).catch(() => {})
    })
    return () => {
      cancelled = true
      task.cancel()
    }
  }, [showCover, item.id, item.meta?.picUrl])

  const isSelected = selectedList.includes(item)

  const moreButtonRef = useRef<TouchableOpacity>(null)
  const handleShowMenu = () => {
    if (moreButtonRef.current?.measure) {
      moreButtonRef.current.measure((fx, fy, width, height, px, py) => {
        // console.log(fx, fy, width, height, px, py)
        onShowMenu(item, index, { x: Math.ceil(px), y: Math.ceil(py), w: Math.ceil(width), h: Math.ceil(height) })
      })
    }
  }
  const tagInfo = useQualityTag(item)

  const singer = `${item.singer}${isShowAlbumName && item.meta.albumName ? ` · ${item.meta.albumName}` : ''}`

  return (
    <View style={{ ...styles.listItem, width: rowInfo.rowWidth, height: ITEM_HEIGHT, backgroundColor: isSelected ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)' }}>
     <TouchableOpacity style={styles.listItemLeft} onPress={() => { onPress(item, index) }} onLongPress={() => { onLongPress(item, index) }}>
        {hideMoreButton
          ? (
            <View style={styles.checkboxWrap}>
              <Checkbox
                status={isSelected ? 'checked' : 'unchecked'}
                tintColors={{ true: theme['c-primary'], false: theme['c-300'] }}
                size={0.65}
              />
            </View>
            )
          : null}
        {showCover
          ? (
            <View style={{ ...styles.coverWrap, borderWidth: 1, borderColor: 'red' }} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden={true}
              onLayout={e => { const l = e.nativeEvent.layout; appLog('list:coverLayout', { id: item.id, w: l.width, h: l.height, x: l.x, y: l.y }) }}>
              {coverUrl
                ? <Image url={getThumbUrl(coverUrl, thumbPx(COVER_SIZE))} style={{ ...styles.cover, backgroundColor: theme['c-primary-light-900-alpha-200'] }} />
                : <View style={{ ...styles.cover, backgroundColor: theme['c-primary-light-900-alpha-200'] }} />}
            </View>
            )
          : null}
        <Text style={styles.sn} size={13} color={theme['c-300']}>{index + 1}</Text>
        <View style={styles.itemInfo}>
          <Text numberOfLines={1}>{item.name}</Text>
          <View style={styles.listItemSingle}>
            { tagInfo.type ? <Badge type={tagInfo.type}>{tagInfo.text}</Badge> : null }
            { showSource ? <Badge type="tertiary">{item.source}</Badge> : null }
            <Text style={styles.listItemSingleText} size={11} color={theme['c-500']} numberOfLines={1}>{singer}</Text>
          </View>
        </View>
        {
          isShowInterval ? (
            <Text size={12} color={theme['c-250']} numberOfLines={1}>{item.interval}</Text>
          ) : null
        }
      </TouchableOpacity>
     {hideMoreButton ? null : (
        <TouchableOpacity onPress={handleShowMenu} ref={moreButtonRef} style={styles.moreButton}
          accessibilityLabel={t('more_options')}>
          <Icon name="dots-vertical" style={{ color: theme['c-350'] }} size={12} />
        </TouchableOpacity>
     )}
    </View>
  )
}, (prevProps, nextProps) => {
  return !!(prevProps.item === nextProps.item &&
    prevProps.index === nextProps.index &&
    prevProps.isShowAlbumName === nextProps.isShowAlbumName &&
    prevProps.isShowInterval === nextProps.isShowInterval &&
    prevProps.hideMoreButton === nextProps.hideMoreButton &&
    prevProps.showCover === nextProps.showCover &&
    nextProps.selectedList.includes(nextProps.item) == prevProps.selectedList.includes(prevProps.item)
  )
})

const styles = createStyle({
  listItem: {
    // width: '100%',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    // paddingLeft: 10,
    paddingRight: 2,
    alignItems: 'center',
    // borderBottomWidth: BorderWidths.normal,
  },
  listItemLeft: {
    flex: 1,
    flexGrow: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  coverWrap: {
    width: COVER_SIZE + COVER_GAP,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cover: {
    width: COVER_SIZE,
    height: COVER_SIZE,
    borderRadius: 4,
  },
  checkboxWrap: {
    width: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sn: {
    width: 38,
    // fontSize: 12,
    textAlign: 'center',
    // backgroundColor: 'rgba(0,0,0,0.2)',
    paddingLeft: 3,
    paddingRight: 3,
  },
  itemInfo: {
    flexGrow: 1,
    flexShrink: 1,
    paddingRight: 2,
    // paddingTop: 10,
    // paddingBottom: 10,
  },
  // listItemTitle: {
  //   // backgroundColor: 'rgba(0,0,0,0.2)',
  //   flexGrow: 0,
  //   flexShrink: 1,
  //   // fontSize: 15,
  // },
  listItemSingle: {
    paddingTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    // alignItems: 'flex-end',
    // backgroundColor: 'rgba(0,0,0,0.2)',
  },
  listItemTimeLabel: {
    marginRight: 5,
    fontWeight: '400',
  },
  listItemSingleText: {
    // fontSize: 13,
    // paddingTop: 2,
    flexGrow: 0,
    flexShrink: 1,
    fontWeight: '300',
  },
  listItemBadge: {
    // fontSize: 10,
    paddingLeft: 5,
    paddingTop: 2,
    alignSelf: 'flex-start',
  },
  listItemRight: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: 'auto',
    justifyContent: 'center',
  },
  moreButton: {
    height: '80%',
    paddingLeft: 16,
    paddingRight: 16,
    // paddingTop: 10,
    // paddingBottom: 10,
    // backgroundColor: 'rgba(0,0,0,0.2)',
    justifyContent: 'center',
  },
})

