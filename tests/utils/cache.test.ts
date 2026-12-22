import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockConfig = vi.hoisted(() => ({
  useCache: true,
  service: 'openai',
  to: 'zh-Hans',
  style: 1,
  model: { openai: 'gpt-5-mini' } as Record<string, string>,
  customModel: {} as Record<string, string>,
  customProviders: [] as Array<{ id: string; model: string; customModel: string }>,
}))

vi.mock('@/entrypoints/utils/config', () => ({
  config: mockConfig,
}))

import { cache } from '@/entrypoints/utils/cache'

describe('translation cache', () => {
  beforeEach(() => {
    localStorage.clear()
    cache.clean()
    mockConfig.useCache = true
    mockConfig.service = 'openai'
    mockConfig.to = 'zh-Hans'
    mockConfig.style = 1
    mockConfig.model = { openai: 'gpt-5-mini' }
    mockConfig.customModel = {}
    mockConfig.customProviders = []
    vi.restoreAllMocks()
  })

  it('serves repeated lookups from memory cache without hitting localStorage again', () => {
    const getItemSpy = vi.spyOn(localStorage, 'getItem')
    cache.localSet('Hello world', '你好，世界', 'zh-Hans', { scene: 'webpage', title: 'Doc' })

    expect(cache.localGet('Hello world', 'zh-Hans', { scene: 'webpage', title: 'Doc' })).toBe('你好，世界')
    expect(getItemSpy).not.toHaveBeenCalled()
  })

  it('hashes long source text keys instead of storing raw paragraphs as localStorage keys', () => {
    const longText = 'This is a long technical paragraph that repeats many details. '.repeat(20)
    cache.localSet(longText, '这是一段很长的技术段落。', 'zh-Hans', { scene: 'webpage', title: 'Long' })

    expect(localStorage.length).toBe(1)
    const storedKey = localStorage.key(0) ?? ''
    expect(storedKey.length).toBeLessThan(200)
    expect(storedKey).toContain('_h_')
    expect(cache.localGet(longText, 'zh-Hans', { scene: 'webpage', title: 'Long' })).toBe('这是一段很长的技术段落。')
  })

  it('cleans plugin cache and falls back gracefully on QuotaExceededError', () => {
    localStorage.setItem('flcache_old_entry', '旧缓存')
    localStorage.setItem('site_unrelated_key', 'keep-me')

    const setItemSpy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    expect(() => cache.localSet('Fresh text', '新译文', 'zh-Hans')).not.toThrow()
    expect(setItemSpy).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem('flcache_old_entry')).toBeNull()
    expect(localStorage.getItem('site_unrelated_key')).toBe('keep-me')
    expect(cache.localGet('Fresh text', 'zh-Hans')).toBe('新译文')
  })
})
