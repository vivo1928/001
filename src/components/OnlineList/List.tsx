import { useMemo, useRef, useState, forwardRef, useImperativeHandle, useCallback, useEffect } from 'react'
import { perfLog, perfTimer } from '@/utils/perfLog'
import { getScreenReaderEnabled } from '@/utils/a11y'
import { appLog } from '@/utils/appLog'
import { FlatList, type FlatListProps, RefreshControl, View, Vibration, AccessibilityInfo, PanResponder, type GestureResponderEvent, type NativeScrollEvent, type NativeSyntheticEvent, type LayoutChangeEvent, Dimensions } from 'react-native'
import { RecyclerListView, DataProvider, LayoutProvider } from 'recyclerlistview'

// import { useMusicList } from '@/store/list/hook'
import ListItem, { ITEM_HEIGHT } from './ListItem'
import { createStyle, getRowInfo, type RowInfoType } from '@/utils/tools'
import type { Position } from './ListMenu'
import type { SelectMode } from './MultipleModeBar'
import { useTheme } from '@/store/theme/hook'
import settingState from '@/store/setting/state'
import { MULTI_SELECT_BAR_HEIGHT } from './MultipleModeBar'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { handlePlay } from './listAction'
import { useSettingValue } from '@/store/setting/hook'

// 读屏时是否使用 RecyclerListView（cell 回收 + 最小重渲染，滚动时主线程负担小，无障碍更顺）
// 若该方案失效，改此值为 false 即可整体回退到原版 FlatList
// 注意：recyclerlistview 4.2.3 在「数据为空数组」时会在内部抛
// TypeError: Cannot read property 'y' of undefined（上游 issue #640，2021 年至今未修）。
// 处理方式是空列表时不挂载 RLV（见下方 useRecycler 的 currentList.length > 0 守卫），
// 非空时仍用 RLV，保证读屏滚动性能不被牺牲。
const USE_RECYCLERLIST = true

// 滚动预加载：离列表底部还剩多少像素就提前触发加载下一页（约 6 行），
// 不用等滚到最底部才加载，配合 onEndReached 兜底
const PRELOAD_DISTANCE = ITEM_HEIGHT * 6

// 自动续加载：进入页面后持续加载下一页直到到底，无需滚动；
// 自动续加载的硬上限：只用于填满首屏，超出后交给滚动触发
const AUTO_FILL_MAX_PAGE = 3
// 首屏填充目标（容器高度的倍数），留一点余量让列表可滚动
const AUTO_FILL_SCREEN_RATIO = 1.2

type FlatListType = FlatListProps<LX.Music.MusicInfoOnline>

export type {
  RowInfoType,
}

export interface ListProps {
  onShowMenu: (musicInfo: LX.Music.MusicInfoOnline, index: number, position: Position) => void
  onMuiltSelectMode: () => void
  onSelectAll: (isAll: boolean) => void
  onRefresh: () => void
  onLoadMore: () => void
  onPlayList?: (index: number) => void
  progressViewOffset?: number
  ListHeaderComponent?: React.ReactNode
  checkHomePagerIdle: boolean
  rowType?: RowInfoType
}
export interface ListType {
  setList: (list: LX.Music.MusicInfoOnline[], isAppend: boolean, showSource: boolean) => void
  setIsMultiSelectMode: (isMultiSelectMode: boolean) => void
  isMultiSelectMode: () => boolean
  setSelectMode: (mode: SelectMode) => void
  selectAll: (isAll: boolean) => void
  selectRange: (list: LX.Music.MusicInfoOnline[]) => void
  getSelectedList: () => LX.Music.MusicInfoOnline[]
  getList: () => LX.Music.MusicInfoOnline[]
  setStatus: (val: Status) => void
}
export type Status = 'loading' | 'refreshing' | 'end' | 'error' | 'idle'


const List = forwardRef<ListType, ListProps>(({
  onShowMenu,
  onMuiltSelectMode,
  onSelectAll,
  onRefresh,
  onLoadMore,
  onPlayList,
  progressViewOffset,
  ListHeaderComponent,
  checkHomePagerIdle,
  rowType,
}, ref) => {
  // const t = useI18n()
  const theme = useTheme()
  const flatListRef = useRef<FlatList>(null)
  const recyclerListRef = useRef<RecyclerListView<any, any>>(null)
  const [currentList, setList] = useState<LX.Music.MusicInfoOnline[]>([])
  const [showSource, setShowSource] = useState(false)
  // 屏幕阅读器：检测读屏开启时切换为 RecyclerListView（读屏 + 单列时），其余保持 FlatList
  const [screenReaderEnabled, setScreenReaderEnabled] = useState(() => getScreenReaderEnabled() ?? false)
  const isMultiSelectModeRef = useRef(false)
  const selectModeRef = useRef<SelectMode>('single')
  const prevSelectIndexRef = useRef(-1)
  const [selectedList, setSelectedList] = useState<LX.Music.MusicInfoOnline[]>([])
  const selectedListRef = useRef<LX.Music.MusicInfoOnline[]>([])
  const [visibleMultiSelect, setVisibleMultiSelect] = useState(false)
  const [status, setStatusState] = useState<Status>('idle')
  const statusRef = useRef<Status>('idle')
  const autoFillCountRef = useRef(0)
  const autoFillLastLenRef = useRef(0)
  const autoFillStoppedRef = useRef(false)
  // 读屏播报：加载更多后按累计数量播报（节流，避免自动补页时连续刷屏）
  const announceLastAtRef = useRef(0)
  const announceLastCountRef = useRef(0)
  const announceLatestCountRef = useRef(0)
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rowInfo = useRef(getRowInfo(rowType))
  const isShowAlbumName = useSettingValue('list.isShowAlbumName')
  const isShowInterval = useSettingValue('list.isShowInterval')
  const isShowMusicCover = useSettingValue('list.isShowMusicCover')
  // 拖拽多选相关
  const isDraggingRef = useRef(false)
  const dragStartIndexRef = useRef(-1)
  const dragLastIndexRef = useRef(-1)
  const listContainerRef = useRef<View>(null)
  const scrollOffsetRef = useRef(0)
  const containerRectRef = useRef({ x: 0, y: 0, width: 0, height: 0 })
  const headerHeightRef = useRef(0)
  // const currentListIdRef = useRef('')
  // console.log('render music list')

  useImperativeHandle(ref, () => ({
    setList(list, isAppend, showSource) {
      const doneSet = perfTimer('listSet')
      setList(list)
      setShowSource(showSource)
      requestAnimationFrame(() => { doneSet({ n: list.length, append: !!isAppend }) })
      if (!isAppend) {
        // 切换列表时重置自动续加载状态
        announceLastCountRef.current = 0
        announceLatestCountRef.current = 0
        autoFillCountRef.current = 0
        autoFillLastLenRef.current = 0
        autoFillStoppedRef.current = false
        // 切换列表时自动取消多选模式
        if (selectedListRef.current.length) setSelectedList(selectedListRef.current = [])
        if (isMultiSelectModeRef.current) {
          isMultiSelectModeRef.current = false
          prevSelectIndexRef.current = -1
          setVisibleMultiSelect(false)
        }
        // 重置拖拽状态
        stopEdgeScroll()
        isDraggingRef.current = false
        dragStartIndexRef.current = -1
        dragLastIndexRef.current = -1
      }
    },
    setIsMultiSelectMode(isMultiSelectMode) {
      isMultiSelectModeRef.current = isMultiSelectMode
      if (!isMultiSelectMode) {
        prevSelectIndexRef.current = -1
        handleUpdateSelectedList([])
        // 重置拖拽状态
        stopEdgeScroll()
        isDraggingRef.current = false
        dragStartIndexRef.current = -1
        dragLastIndexRef.current = -1
      }
      setVisibleMultiSelect(isMultiSelectMode)
    },
    isMultiSelectMode() {
      return isMultiSelectModeRef.current
    },
    setSelectMode(mode) {
      selectModeRef.current = mode
    },
    selectAll(isAll) {
      let list: LX.Music.MusicInfoOnline[]
      if (isAll) {
        list = [...currentList]
      } else {
        list = []
      }
      selectedListRef.current = list
      setSelectedList(list)
    },
    selectRange(list) {
      selectedListRef.current = list
      setSelectedList(list)
      if (list.length === currentList.length) onSelectAll(true)
      else if (list.length === 0) onSelectAll(false)
    },
    getSelectedList() {
      return selectedListRef.current
    },
    getList() {
      return currentList
    },
    setStatus(val) {
      statusRef.current = val
      setStatusState(val)
    },
  }))


  const handleUpdateSelectedList = (newList: LX.Music.MusicInfoOnline[]) => {
    if (selectedListRef.current.length && newList.length == currentList.length) onSelectAll(true)
    else if (selectedListRef.current.length == currentList.length) onSelectAll(false)
    selectedListRef.current = newList
    setSelectedList(newList)
  }
  const handleSelect = (item: LX.Music.MusicInfoOnline, pressIndex: number) => {
    let newList: LX.Music.MusicInfoOnline[]
    if (selectModeRef.current == 'single') {
      prevSelectIndexRef.current = pressIndex
      const index = selectedListRef.current.indexOf(item)
      if (index < 0) {
        newList = [...selectedListRef.current, item]
      } else {
        newList = [...selectedListRef.current]
        newList.splice(index, 1)
      }
    } else {
      if (selectedListRef.current.length) {
        const prevIndex = prevSelectIndexRef.current
        const currentIndex = pressIndex
        if (prevIndex == currentIndex) {
          newList = []
        } else if (currentIndex > prevIndex) {
          newList = currentList.slice(prevIndex, currentIndex + 1)
        } else {
          newList = currentList.slice(currentIndex, prevIndex + 1)
          newList.reverse()
        }
      } else {
        newList = [item]
        prevSelectIndexRef.current = pressIndex
      }
    }

    handleUpdateSelectedList(newList)
  }

  const handlePress = (item: LX.Music.MusicInfoOnline, index: number) => {
    appLog('list:press', { index, name: item.name, singer: item.singer, source: item.source })
    requestAnimationFrame(() => {
      if (checkHomePagerIdle && !global.lx.homePagerIdle) return
      if (isMultiSelectModeRef.current) {
        handleSelect(item, index)
      } else {
        if (settingState.setting['list.isClickPlayList'] && onPlayList != null) {
          onPlayList(index)
        } else {
          // console.log(currentList[index])
          handlePlay(currentList[index], currentList, index)
        }
      }
    })
  }

  const handleLongPress = (item: LX.Music.MusicInfoOnline, index: number) => {
    appLog('list:longpress', { index, name: item.name, singer: item.singer, source: item.source })
    prevSelectIndexRef.current = index
    dragStartIndexRef.current = index
    dragLastIndexRef.current = index
    isDraggingRef.current = true
    if (isMultiSelectModeRef.current) return
    handleUpdateSelectedList([item])
    onMuiltSelectMode()
    // 震动反馈
    Vibration.vibrate(30)
    // 无障碍播报提示
    AccessibilityInfo.announceForAccessibility(
      global.i18n.t('download_multi_select') || '已进入多选模式',
    )
  }

  // 更新拖拽选中状态（index 为列表项序号）
  const handleDragSelect = useCallback((index: number) => {
    if (!isMultiSelectModeRef.current || !isDraggingRef.current) return
    if (index < 0) return
    const startIndex = dragStartIndexRef.current
    const currentIndex = Math.min(index, currentList.length - 1)
    if (currentIndex === dragLastIndexRef.current) return
    dragLastIndexRef.current = currentIndex

    let newSelectedList: LX.Music.MusicInfoOnline[]
    if (currentIndex >= startIndex) {
      newSelectedList = currentList.slice(startIndex, currentIndex + 1)
    } else {
      newSelectedList = currentList.slice(currentIndex, startIndex + 1)
    }
    handleUpdateSelectedList(newSelectedList)
  }, [currentList, handleUpdateSelectedList])

  // 根据屏幕坐标计算列表项索引
  const getIndexByPage = useCallback((pageX: number, pageY: number) => {
    const rect = containerRectRef.current
    if (rect.width <= 0) return -1
    const contentY = scrollOffsetRef.current + (pageY - rect.y) - headerHeightRef.current
    const rowNum = rowInfo.current.rowNum ?? 1
    const rowIndex = Math.max(0, Math.floor(contentY / ITEM_HEIGHT))
    const colIndex = rowNum > 1
      ? Math.max(0, Math.min(Math.floor((pageX - rect.x) / (rect.width / rowNum)), rowNum - 1))
      : 0
    const index = rowIndex * rowNum + colIndex
    return Math.min(index, currentList.length - 1)
  }, [currentList.length])

  // 测量列表容器在屏幕中的位置
  const measureContainer = useCallback(() => {
    listContainerRef.current?.measureInWindow((x, y, width, height) => {
      containerRectRef.current = { x, y, width, height }
    })
  }, [])

  // 容器布局变化时重新测量
  const handleContainerLayout = useCallback(() => {
    measureContainer()
  }, [measureContainer])

  // 边缘自动滚动
  const edgeScrollStateRef = useRef<-1 | 0 | 1>(0)
  const edgeScrollRAFRef = useRef<number | null>(null)
  const lastTouchRef = useRef({ pageX: 0, pageY: 0 })
  const stopEdgeScroll = useCallback(() => {
    edgeScrollStateRef.current = 0
    if (edgeScrollRAFRef.current != null) {
      cancelAnimationFrame(edgeScrollRAFRef.current)
      edgeScrollRAFRef.current = null
    }
  }, [])
  const runEdgeScroll = useCallback(() => {
    if (edgeScrollStateRef.current == 0 || !isDraggingRef.current) return
    const nextOffset = Math.max(0, scrollOffsetRef.current + edgeScrollStateRef.current * ITEM_HEIGHT * 0.5)
    scrollOffsetRef.current = nextOffset
    if (USE_RECYCLERLIST && screenReaderEnabled && !rowInfo.current.rowNum) {
      (recyclerListRef.current as any)?.scrollToOffset(0, nextOffset, false)
    } else {
      flatListRef.current?.scrollToOffset({ offset: nextOffset, animated: false })
    }
    handleDragSelect(getIndexByPage(lastTouchRef.current.pageX, lastTouchRef.current.pageY))
    edgeScrollRAFRef.current = requestAnimationFrame(runEdgeScroll)
  }, [getIndexByPage, handleDragSelect, screenReaderEnabled])
  const updateEdgeScroll = useCallback((pageX: number, pageY: number) => {
    const rect = containerRectRef.current
    if (rect.height <= 0) return
    const edge = ITEM_HEIGHT
    let state: -1 | 0 | 1 = 0
    if (pageY < rect.y + edge) state = -1
    else if (pageY > rect.y + rect.height - edge) state = 1
    if (state != edgeScrollStateRef.current) {
      stopEdgeScroll()
      edgeScrollStateRef.current = state
      if (state != 0) edgeScrollRAFRef.current = requestAnimationFrame(runEdgeScroll)
    }
  }, [runEdgeScroll, stopEdgeScroll])

  // 创建 PanResponder 用于拖拽多选
  const createPanResponder = useCallback(() => {
    return PanResponder.create({
      // 在子组件没有明确声明捕获前，拒绝作为响应者
      onStartShouldSetPanResponder: () => false,
      // 在子组件没有明确声明捕获前，拒绝作为响应者
      onStartShouldSetPanResponderCapture: () => false,
      // 拖拽开始后捕获移动事件
      onMoveShouldSetPanResponderCapture: () => {
        return isMultiSelectModeRef.current && isDraggingRef.current
      },
      onPanResponderGrant: (e: GestureResponderEvent) => {
        measureContainer()
        lastTouchRef.current = { pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY }
      },
      onPanResponderMove: (e: GestureResponderEvent) => {
        if (!isMultiSelectModeRef.current || !isDraggingRef.current) return
        lastTouchRef.current = { pageX: e.nativeEvent.pageX, pageY: e.nativeEvent.pageY }
        handleDragSelect(getIndexByPage(e.nativeEvent.pageX, e.nativeEvent.pageY))
        updateEdgeScroll(e.nativeEvent.pageX, e.nativeEvent.pageY)
      },
      onPanResponderRelease: () => {
        stopEdgeScroll()
        isDraggingRef.current = false
      },
      onPanResponderTerminate: () => {
        stopEdgeScroll()
        isDraggingRef.current = false
      },
    })
  }, [getIndexByPage, handleDragSelect, measureContainer, stopEdgeScroll, updateEdgeScroll])

  // 触摸结束（含未发生移动的长按抬起）时重置拖拽状态
  const handleTouchEnd = useCallback(() => {
    stopEdgeScroll()
    isDraggingRef.current = false
  }, [stopEdgeScroll])

  // 初始化 PanResponder
  const panResponder = useMemo(createPanResponder, [createPanResponder])

  // 记录滚动位置
  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const ne = e.nativeEvent
    const offset = ne.contentOffset?.y
    if (offset == null) return
    scrollOffsetRef.current = offset
    const { contentSize, layoutMeasurement } = ne
    if (contentSize?.height == null || layoutMeasurement?.height == null) return
    smartLoadMoreIfNeeded(contentSize.height - (offset + layoutMeasurement.height))
  }, [smartLoadMoreIfNeeded])
  // RecyclerListView 的 onScroll 签名不同：onScroll(rawEvent, offsetX, offsetY)
  const handleRecyclerScroll = useCallback((rawEvent: any, _offsetX: number, offsetY: number) => {
    scrollOffsetRef.current = offsetY
    const ne = rawEvent?.nativeEvent
    if (ne?.contentSize && ne?.layoutMeasurement) {
      smartLoadMoreIfNeeded(ne.contentSize.height - (offsetY + ne.layoutMeasurement.height))
    }
  }, [smartLoadMoreIfNeeded])
  // 记录表头高度
  const handleHeaderLayout = useCallback((e: LayoutChangeEvent) => {
    headerHeightRef.current = e.nativeEvent.layout.height
  }, [])

  // 组件卸载时清理拖拽状态
  useEffect(() => () => {
    stopEdgeScroll()
    isDraggingRef.current = false
  }, [stopEdgeScroll])

  // 检测屏幕阅读器是否开启：开启时（且单列）切换为 RecyclerListView
  useEffect(() => {
    let mounted = true
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (!mounted) return
      setScreenReaderEnabled(enabled)
    })
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (enabled) => {
      setScreenReaderEnabled(enabled)
    })
    return () => {
      mounted = false
      sub?.remove()
    }
  }, [])

  // 列表增长后播报累计数量：自动补页会短时间连续增长，用 1.5s 节流合并，
  // 之后每次用户触发的加载更多都会继续播报新的总数
  useEffect(() => {
    if (!screenReaderEnabled) return
    const count = currentList.length
    if (count === 0) return
    announceLatestCountRef.current = count
    if (count <= announceLastCountRef.current) return
    const run = () => {
      announceLastAtRef.current = Date.now()
      announceLastCountRef.current = announceLatestCountRef.current
      AccessibilityInfo.announceForAccessibility(`已加载 ${announceLatestCountRef.current} 首`)
    }
    if (Date.now() - announceLastAtRef.current >= 1500) {
      if (announceTimerRef.current) {
        clearTimeout(announceTimerRef.current)
        announceTimerRef.current = null
      }
      run()
    } else if (announceTimerRef.current == null) {
      announceTimerRef.current = setTimeout(() => {
        announceTimerRef.current = null
        run()
      }, 1500)
    }
  }, [currentList.length, screenReaderEnabled])

  useEffect(() => () => {
    if (announceTimerRef.current) {
      clearTimeout(announceTimerRef.current)
      announceTimerRef.current = null
    }
  }, [])

  const handleLoadMore = useCallback(() => {
    if (statusRef.current != 'idle') return
    onLoadMore()
  }, [onLoadMore])

  // 智能预加载：距底部不足 PRELOAD_DISTANCE 即提前加载下一页，不用滚到底
  const smartLoadMoreIfNeeded = useCallback((remaining: number) => {
    if (remaining < 0) return
    if (remaining <= PRELOAD_DISTANCE) handleLoadMore()
  }, [handleLoadMore])

  // 自动续加载：空闲且未到底时持续加载下一页，直到全部加载完或某页无进展（失败）停止。
  // 通过"本次长度 == 上次长度"判定无进展，避免某页失败后无限重试同一页。
  const onLoadMoreRef = useRef(onLoadMore)
  onLoadMoreRef.current = onLoadMore
  useEffect(() => {
    if (autoFillStoppedRef.current) return
    if (statusRef.current !== 'idle') return
    if (!onLoadMoreRef.current) return
    if (autoFillCountRef.current >= AUTO_FILL_MAX_PAGE) {
      autoFillStoppedRef.current = true
      return
    }
    const len = currentList.length
    // 列表为空时等父组件加载首页，避免挂载时与 loadList 重复拉第一页
    if (len === 0) return
    // 长度没增长，说明上一页没成功，停止
    if (len === autoFillLastLenRef.current) {
      autoFillStoppedRef.current = true
      return
    }
    // 只补到填满一屏就停：搜索/歌单等大列表不再把所有分页一次拉完
    // （此前会一直加载到 maxPage，搜索 996 条会发 33 次请求，网络被占满）
    const viewportHeight = containerRectRef.current.height || Dimensions.get('window').height
    const rowNum = rowInfo.current.rowNum || 1
    if (viewportHeight > 0 && Math.ceil(len / rowNum) * ITEM_HEIGHT >= viewportHeight * AUTO_FILL_SCREEN_RATIO) {
      autoFillStoppedRef.current = true
      return
    }
    autoFillLastLenRef.current = len
    autoFillCountRef.current += 1
    perfLog('autofill', { page: autoFillCountRef.current, len })
    handleLoadMore()
  }, [currentList, status, handleLoadMore])


  const renderItem: FlatListType['renderItem'] = ({ item, index }) => (
    <ListItem
      item={item}
      index={index}
      showSource={showSource}
      onPress={handlePress}
      onLongPress={handleLongPress}
      onShowMenu={onShowMenu}
      selectedList={selectedList}
      rowInfo={rowInfo.current}
      isShowAlbumName={isShowAlbumName}
      isShowInterval={isShowInterval}
      hideMoreButton={visibleMultiSelect}
      showCover={isShowMusicCover}
    />
  )
  const getkey: FlatListType['keyExtractor'] = item => item.id
  const getItemLayout: FlatListType['getItemLayout'] = (data, index) => {
    return { length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index }
  }
  const refreshControl = useMemo(() => (
    <RefreshControl
      colors={[theme['c-primary']]}
      // progressBackgroundColor={theme.primary}
      refreshing={status == 'refreshing'}
      onRefresh={onRefresh} />
  ), [status, onRefresh, theme])
  const footerComponent = useMemo(() => {
    let label: FooterLabel
    switch (status) {
      case 'refreshing': return null
      case 'loading':
        label = 'list_loading'
        break
      case 'end':
        label = 'list_end'
        break
      case 'error':
        label = 'list_error'
        break
      case 'idle':
        label = null
        break
    }
    return (
      <View style={{ width: '100%', paddingBottom: visibleMultiSelect ? MULTI_SELECT_BAR_HEIGHT : 0 }} >
        <Footer label={label} onLoadMore={onLoadMore} />
      </View>
    )
  }, [onLoadMore, status, visibleMultiSelect])

  // 读屏 + 单列时使用 RecyclerListView（cell 回收 + 最小重渲染，滚动时无障碍更顺）
  // 有 header（如歌单详情）时 header 外层固定渲染；横屏两列仍用 FlatList 避免多列兼容问题
  const useRecycler = USE_RECYCLERLIST && screenReaderEnabled && !rowInfo.current.rowNum && currentList.length > 0
  useEffect(() => { perfLog('listRenderer', { recycler: useRecycler, screenReaderEnabled }) }, [useRecycler, screenReaderEnabled])
  const listWidth = Dimensions.get('window').width
  const recyclerDataProvider = useMemo(
    () => new DataProvider((r1, r2) => r1 !== r2).cloneWithRows(currentList),
    [currentList],
  )
  const recyclerLayoutProvider = useMemo(
    () => new LayoutProvider(() => 0, (_type, dim) => { dim.width = listWidth; dim.height = ITEM_HEIGHT }),
    [listWidth],
  )
  const recyclerRowRenderer = useCallback((type: any, data: any, index: number, extState: any) => (
    <ListItem
      item={data}
      index={index}
      showSource={extState?.showSource}
      onPress={handlePress}
      onLongPress={handleLongPress}
      onShowMenu={onShowMenu}
      selectedList={extState?.selectedList}
      rowInfo={rowInfo.current}
      isShowAlbumName={isShowAlbumName}
      isShowInterval={isShowInterval}
      hideMoreButton={extState?.visibleMultiSelect}
      showCover={extState?.showCover}
    />
  ), [handlePress, handleLongPress, onShowMenu, isShowAlbumName, isShowInterval])
  const recyclerExtendedState = useMemo(
    () => ({ selectedList, visibleMultiSelect, showSource, showCover: isShowMusicCover }),
    [selectedList, visibleMultiSelect, showSource, isShowMusicCover],
  )

  return (
    <View ref={listContainerRef} onLayout={handleContainerLayout} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd} style={styles.container} {...panResponder.panHandlers}>
      {useRecycler ? (
        // 读屏 + 单列时：RecyclerListView（cell 回收 + 最小重渲染，滚动时主线程负担小，无障碍更顺）
        // 若失效，改 USE_RECYCLERLIST=false 即整体回退 FlatList
        <>
          {ListHeaderComponent ? <View onLayout={handleHeaderLayout}>{ListHeaderComponent}</View> : null}
          <RecyclerListView
            ref={recyclerListRef}
            style={styles.list}
            dataProvider={recyclerDataProvider}
            layoutProvider={recyclerLayoutProvider}
            rowRenderer={recyclerRowRenderer}
            extendedState={recyclerExtendedState}
            onScroll={handleRecyclerScroll}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.5}
            renderFooter={() => footerComponent}
            scrollViewProps={{
              refreshControl,
            }}
          />
        </>
      ) : (
        <FlatList
          ref={flatListRef}
          style={styles.list}
          data={currentList}
          numColumns={rowInfo.current.rowNum}
          horizontal={false}
          maxToRenderPerBatch={4}
          windowSize={21}
          removeClippedSubviews={false}
          initialNumToRender={12}
          renderItem={renderItem}
          keyExtractor={getkey}
          getItemLayout={getItemLayout}
          onScroll={handleScroll}
          onEndReachedThreshold={0.5}
          onEndReached={handleLoadMore}
          progressViewOffset={progressViewOffset}
          ListHeaderComponent={ListHeaderComponent ? <View onLayout={handleHeaderLayout}>{ListHeaderComponent}</View> : null}
          refreshControl={refreshControl}
          ListFooterComponent={footerComponent}
        />
      )}
    </View>
  )
})

type FooterLabel = 'list_loading' | 'list_end' | 'list_error' | null
const Footer = ({ label, onLoadMore }: {
  label: FooterLabel
  onLoadMore: () => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const handlePress = () => {
    if (label != 'list_error') return
    onLoadMore()
  }
  return (
    label
      ? (
          <View>
            <Text onPress={handlePress} style={styles.footer} color={theme['c-font-label']} accessibilityRole={label == 'list_error' ? 'button' : 'text'}>{t(label)}</Text>
          </View>
        )
      : null
  )
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  list: {
    flexGrow: 1,
    flexShrink: 1,
  },
  footer: {
    textAlign: 'center',
    padding: 10,
  },
})

export default List
