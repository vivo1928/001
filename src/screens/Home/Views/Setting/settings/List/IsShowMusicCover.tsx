import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'


import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isShowMusicCover = useSettingValue('list.isShowMusicCover')
  const setShowMusicCover = (isShowMusicCover: boolean) => {
    requestAnimationFrame(() => {
      updateSetting({ 'list.isShowMusicCover': isShowMusicCover })
    })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={isShowMusicCover} onChange={setShowMusicCover} label={t('setting_list_show_music_cover')} />
    </View>
  )
})


const styles = createStyle({
  content: {
    marginTop: 5,
    // marginBottom: 15,
  },
})
