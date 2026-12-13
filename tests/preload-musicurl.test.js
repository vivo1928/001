const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const loadNormalize = () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'android/app/src/main/assets/script/user-api-preload.js'), 'utf8')
  const ctx = { console }
  vm.createContext(ctx)
  vm.runInContext(src + '\n;globalThis.__normalizeMusicUrlResponse = normalizeMusicUrlResponse;', ctx)
  return ctx.__normalizeMusicUrlResponse
}

test('preload：musicUrl 支持旧字符串返回', () => {
  const norm = loadNormalize()
  const r = norm('https://cdn.example/a.mp3')
  assert.strictEqual(r.url, 'https://cdn.example/a.mp3')
  assert.strictEqual(r.quality, undefined)
})

test('preload：musicUrl 支持新对象返回并校验 quality', () => {
  const norm = loadNormalize()
  const ok = norm({ url: 'https://cdn.example/a.flac', quality: 'master' })
  assert.strictEqual(ok.url, 'https://cdn.example/a.flac')
  assert.strictEqual(ok.quality, 'master')
  // 非法档位被忽略（但仍返回 url）
  const bad = norm({ url: 'https://cdn.example/a.mp3', quality: 'bogus' })
  assert.strictEqual(bad.url, 'https://cdn.example/a.mp3')
  assert.strictEqual(bad.quality, undefined)
})

test('preload：非法 URL 仍然拒绝', () => {
  const norm = loadNormalize()
  assert.throws(() => norm('ftp://x/a'), /failed/)
  assert.throws(() => norm({ quality: 'master' }), /failed/)
  assert.throws(() => norm('https://x/' + 'a'.repeat(2100)), /failed/)
})

test('App 端优先采用脚本上报的实际音质', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/core/init/userApi/index.ts'), 'utf8')
  assert.match(src, /res\.data\.quality \|\| res\.data\.type \|\| type/, '包装层必须优先使用 quality')
})
