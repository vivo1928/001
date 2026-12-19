import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { View } from 'react-native'
import type { InitState as SearchState } from '@/store/search/state'
import type { Source as MusicSource } from '@/store/search/music/state'
import type { Source as SongListSource } from '@/store/search/songlist/state'
import MusicList, { type MusicListType } from './MusicList'
import SonglistList, { type MusicListType as SonglistListType } from './SonglistList'
import AlbumList, { type AlbumListType } from './AlbumList'
import SingerList, { type SingerListType } from './SingerList'
import BlankView, { type BlankViewType } from './BlankView'
interface ListProps {
  onSearch: (keyword: string) => void
}
export interface ListType {
  loadList: (text: string, source: MusicSource | SongListSource, type: SearchState['searchType']) => void
}

export default forwardRef<ListType, ListProps>(({ onSearch }, ref) => {
  const [listType, setListType] = useState<SearchState['searchType']>('music')
  const [showBlankView, setShowListView] = useState(true)
  const [loadSeq, setLoadSeq] = useState(0)
  const musicListRef = useRef<MusicListType>(null)
  const songlistListRef = useRef<SonglistListType>(null)
  const albumListRef = useRef<AlbumListType>(null)
  const singerListRef = useRef<SingerListType>(null)
  const blankViewRef = useRef<BlankViewType>(null)
  const pendingLoadRef = useRef<{ text: string, source: MusicSource | SongListSource, type: SearchState['searchType'] } | null>(null)

  useImperativeHandle(ref, () => ({
    loadList(text, source, type) {
      if (text) {
        setShowListView(false)
        setListType(type)
        pendingLoadRef.current = { text, source, type }
        setLoadSeq(n => n + 1)
      } else {
        pendingLoadRef.current = null
        setShowListView(true)
        setTimeout(() => {
          blankViewRef.current?.show(source)
        })
      }
    },
  }), [])

  // commit 之后派发：此时目标子组件已挂载、ref 已赋值，
  // 避免 requestAnimationFrame 时序竞争导致 loadList 被静默丢弃（歌手搜索首次不加载的根因）
  useEffect(() => {
    const req = pendingLoadRef.current
    if (!req) return
    pendingLoadRef.current = null
    switch (req.type) {
      case 'music':
        musicListRef.current?.loadList(req.text, req.source as any)
        break
      case 'songlist':
        songlistListRef.current?.loadList(req.text, req.source as any)
        break
      case 'album':
        albumListRef.current?.loadList(req.text, req.source as any)
        break
      case 'singer':
        singerListRef.current?.loadList(req.text, req.source as any)
        break
    }
  }, [loadSeq, listType])

  // 四个列表常驻挂载、只切换显隐：避免每次切页签卸载/重建列表（读屏下 FlatList↔RecyclerListView 重建尤其卡）
  // 隐藏的列表 display:none，同时从无障碍树移除；切回时直接显示已有结果。
  return (
    <View style={{ flex: 1 }}>
      {showBlankView ? <BlankView ref={blankViewRef} onSearch={onSearch} /> : null}
      <View style={[{ flex: 1 }, showBlankView && { display: 'none' }]}>
        <View style={[{ flex: 1 }, listType !== 'music' && { display: 'none' }]} importantForAccessibility={listType === 'music' ? 'auto' : 'no-hide-descendants'}>
          <MusicList ref={musicListRef} />
        </View>
        <View style={[{ flex: 1 }, listType !== 'songlist' && { display: 'none' }]} importantForAccessibility={listType === 'songlist' ? 'auto' : 'no-hide-descendants'}>
          <SonglistList ref={songlistListRef} />
        </View>
        <View style={[{ flex: 1 }, listType !== 'album' && { display: 'none' }]} importantForAccessibility={listType === 'album' ? 'auto' : 'no-hide-descendants'}>
          <AlbumList ref={albumListRef} />
        </View>
        <View style={[{ flex: 1 }, listType !== 'singer' && { display: 'none' }]} importantForAccessibility={listType === 'singer' ? 'auto' : 'no-hide-descendants'}>
          <SingerList ref={singerListRef} />
        </View>
      </View>
    </View>
  )
})
