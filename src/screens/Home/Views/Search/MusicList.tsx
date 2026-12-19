import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import OnlineList, { type OnlineListType, type OnlineListProps } from '@/components/OnlineList'
import { search, clearListInfo } from '@/core/search/music'
import searchMusicState, { type Source } from '@/store/search/music/state'

export interface MusicListType {
  loadList: (text: string, source: Source) => void
}

export default forwardRef<MusicListType, {}>((props, ref) => {
  const listRef = useRef<OnlineListType>(null)
  const searchInfoRef = useRef<{ text: string, source: Source }>({ text: '', source: 'kw' })
  const isUnmountedRef = useRef(false)
  useImperativeHandle(ref, () => ({
    async loadList(text, source) {
      const cached = searchMusicState.searchText == text && searchMusicState.source == source && searchMusicState.listInfos[searchMusicState.source]!.list.length
      if (!cached) listRef.current?.setList([], false, source == 'all')
      if (cached) {
        // 缓存恢复：同步 searchInfoRef，否则重挂载后自动续加载会用初值空关键词
        // 搜索，返回空数组覆盖掉已有结果。
        searchInfoRef.current.text = text
        searchInfoRef.current.source = source
        const info = searchMusicState.listInfos[searchMusicState.source]!
        requestAnimationFrame(() => {
          listRef.current?.setList(info.list, false, source == 'all')
          listRef.current?.setStatus(info.maxPage <= info.page ? 'end' : 'idle')
        })
      } else {
        listRef.current?.setStatus('loading')
        const page = 1
        searchInfoRef.current.text = text
        searchInfoRef.current.source = source
        return search(text, page, source, (partialList) => {
          if (isUnmountedRef.current) return
          if (searchInfoRef.current.text != text || searchInfoRef.current.source != source) return
          requestAnimationFrame(() => {
            listRef.current?.setList(partialList, false, source == 'all')
          })
        }).then((list) => {
          if (isUnmountedRef.current) return
          requestAnimationFrame(() => {
            listRef.current?.setList(list, false, source == 'all')
            listRef.current?.setStatus(searchMusicState.listInfos[searchMusicState.source]!.maxPage <= page ? 'end' : 'idle')
          })
        }).catch(() => {
          if (searchMusicState.listInfos[searchInfoRef.current.source]?.list.length && page == 1) clearListInfo(searchInfoRef.current.source)
          listRef.current?.setStatus('error')
        })
      }
    },
  }), [])

  useEffect(() => {
    isUnmountedRef.current = false
    return () => {
      isUnmountedRef.current = true
    }
  }, [])


  const handleRefresh: OnlineListProps['onRefresh'] = () => {
    const page = 1
    listRef.current?.setStatus('refreshing')
    search(searchInfoRef.current.text, page, searchInfoRef.current.source, (partialList) => {
      if (isUnmountedRef.current) return
      requestAnimationFrame(() => {
        listRef.current?.setList(partialList, false, searchInfoRef.current.source == 'all')
      })
    }).then((list) => {
      if (isUnmountedRef.current) return
      listRef.current?.setList(list, false, searchInfoRef.current.source == 'all')
      listRef.current?.setStatus(searchMusicState.listInfos[searchInfoRef.current.source]!.maxPage <= page ? 'end' : 'idle')
    }).catch(() => {
      if (searchMusicState.listInfos[searchInfoRef.current.source]?.list.length && page == 1) clearListInfo(searchInfoRef.current.source)
      listRef.current?.setStatus('error')
    })
  }
  const handleLoadMore: OnlineListProps['onLoadMore'] = () => {
    listRef.current?.setStatus('loading')
    const page = searchMusicState.listInfos[searchInfoRef.current.source]!.list.length ? searchMusicState.listInfos[searchInfoRef.current.source]!.page + 1 : 1
    search(searchInfoRef.current.text, page, searchInfoRef.current.source).then((list) => {
      if (isUnmountedRef.current) return
      listRef.current?.setList(list, true, searchInfoRef.current.source == 'all')
      listRef.current?.setStatus(searchMusicState.listInfos[searchInfoRef.current.source]!.maxPage <= page ? 'end' : 'idle')
    }).catch(() => {
      listRef.current?.setStatus('error')
    })
  }

  return <OnlineList
    ref={listRef}
    onRefresh={handleRefresh}
    onLoadMore={handleLoadMore}
    checkHomePagerIdle
    rowType='medium'
  />
})