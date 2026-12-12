const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

// 回归：缓存上限输入的单位是 MB，上限常量也必须是 MB，不能拿字节数去比 MB（等于没限制）
test('最大缓存大小上限按 MB 计算，且上限为 1TB', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/screens/Home/Views/Setting/settings/Player/MaxCache.tsx'), 'utf8')
  assert.match(src, /const MAX_SIZE_MB = 1024 \* 1024\b/, '上限应为 1024*1024 MB（1TB）')
  assert.match(src, /size > MAX_SIZE_MB/, '比较时必须用 MB 常量')
  assert.doesNotMatch(src, /size > 1024 \* 1024 \* 1024/, '不能再用字节数上限去比较 MB 数值')
})
