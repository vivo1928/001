import { importUserApi } from '@/core/userApi'
import { setApiSource } from '@/core/apiSource'
import { readFile, stat } from '@/utils/fs'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import settingState from '@/store/setting/state'
import { state as userApiState } from '@/store/userApi'

const MAX_IMPORT_FILE_SIZE = 50 * 1024 * 1024 // 50MB（配合 largeHeap，堆空间更充足）

export const handleImportScript = async(script: string) => {
  const activeId = settingState.setting['common.apiSource']
  const activeApi = userApiState.list.find(api => api.id === activeId)
  await importUserApi(script).then(info => {
    toast(global.i18n.t('user_api_import_success_tip'))
    // 同名导入视为更新：立即切到新脚本，避免仍旧运行旧源、旧缓存继续命中
    if (activeApi && info && activeApi.name === info.name) setApiSource(info.id)
  }).catch((error: any) => {
    log.error(error.stack)
    toast(global.i18n.t('user_api_import_failed_tip', { message: error.message }), 'long')
  })
}

export const handleImportLocalFile = async(path: string) => {
  // 先检查文件大小，避免大文件读取导致 OOM 崩溃
  try {
    const fileStat = await stat(path)
    if (fileStat.size > MAX_IMPORT_FILE_SIZE) {
      throw new Error(`File too large (${(fileStat.size / 1024 / 1024).toFixed(1)}MB), max ${MAX_IMPORT_FILE_SIZE / 1024 / 1024}MB`)
    }
  } catch (error: any) {
    toast(global.i18n.t('user_api_import_failed_tip', { message: error.message }), 'long')
    return
  }
  void readFile(path).then(async script => {
    if (script == null) throw new Error('Read file failed')
    void handleImportScript(script)
  }).catch((error: any) => {
    toast(global.i18n.t('user_api_import_failed_tip', { message: error.message }), 'long')
  })
}
