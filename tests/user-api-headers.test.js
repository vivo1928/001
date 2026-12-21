const { test } = require('node:test')
const assert = require('node:assert')
const { loadModule } = require('./helpers/loadModule')

const makeMod = () => loadModule('src/utils/userApiHeaders.ts', {})

test('脚本探测的 Range/Content-Length 等请求头不会被记录下来', () => {
  const m = makeMod()
  m.recordUserApiHeaders('http://fsandroid.tx.kugou.com/a/b.mp3', {
    'User-Agent': 'Mozilla/5.0',
    'Range': 'bytes=0-0',
    'Content-Length': '123',
    'Accept-Encoding': 'gzip',
    'X-Token': 'abc',
  })
  const headers = m.getRecordedHeaders('http://fsandroid.tx.kugou.com/other.mp3')
  assert.equal(headers['User-Agent'], 'Mozilla/5.0')
  assert.equal(headers['X-Token'], 'abc')
  assert.equal(headers['Range'], undefined)
  assert.equal(headers['Content-Length'], undefined)
  assert.equal(headers['Accept-Encoding'], undefined)
})

test('HEAD 探测不记录请求头，避免覆盖音频请求头', () => {
  const m = makeMod()
  m.recordUserApiHeaders('https://cdn.example.com/x.mp3', { 'Referer': 'https://example.com', 'X-Token': 't' })
  m.recordUserApiHeaders('https://cdn.example.com/x.mp3', { 'User-Agent': 'probe' }, 'HEAD')
  const headers = m.getRecordedHeaders('https://cdn.example.com/y.mp3')
  assert.equal(headers.Referer, 'https://example.com')
  assert.equal(headers['X-Token'], 't')
  assert.equal(headers['User-Agent'], undefined)
})

test('只记录同域名请求头，不跨域泄露', () => {
  const m = makeMod()
  m.recordUserApiHeaders('https://a.example.com/x', { 'X-Token': 'a' })
  assert.equal(m.getRecordedHeaders('https://b.example.com/x'), undefined)
})
