/**
 * “iOS 新接口优先、失败回退旧接口”的统一封装。
 * runNew 抛错 / 返回空结果（由 isEmpty 判断）时，静默走 runOld，不向 UI 暴露中间失败。
 */
export const withNewFirst = async(label, runNew, runOld, isEmpty) => {
  try {
    const result = await runNew()
    if (isEmpty && isEmpty(result)) throw new Error('empty result')
    return result
  } catch (err) {
    console.log(`[new-first] ${label}: new interface failed, fallback to old:`, err?.message ?? String(err))
    return await runOld()
  }
}
module.exports = { withNewFirst }
