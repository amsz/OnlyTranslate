import { afterEach, describe, expect, it, vi } from 'vitest'
import { setupSelectionTranslatorActivation } from '@/entrypoints/content/selectionTranslatorActivation'

describe('selection translator activation', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('does not load the translator before an eligible selection exists', () => {
    const activate = vi.fn(async () => {})
    const lifecycle = setupSelectionTranslatorActivation({
      document,
      isEnabled: () => true,
      activate,
      hasSelection: () => false
    })

    document.dispatchEvent(new Event('selectionchange'))
    document.dispatchEvent(new MouseEvent('mouseup'))

    expect(activate).not.toHaveBeenCalled()
    lifecycle.dispose()
  })

  it('loads once on the first eligible selection and replays selectionchange', async () => {
    const activate = vi.fn(async () => {})
    const replayed = vi.fn()
    const lifecycle = setupSelectionTranslatorActivation({
      document,
      isEnabled: () => true,
      activate,
      hasSelection: () => true
    })
    document.addEventListener('selectionchange', replayed)

    document.dispatchEvent(new MouseEvent('mouseup'))
    await Promise.resolve()
    await Promise.resolve()
    document.dispatchEvent(new MouseEvent('mouseup'))

    expect(activate).toHaveBeenCalledTimes(1)
    expect(replayed).toHaveBeenCalledTimes(1)
    lifecycle.dispose()
    document.removeEventListener('selectionchange', replayed)
  })

  it('keeps the module unloaded while the feature is disabled', () => {
    const activate = vi.fn(async () => {})
    const lifecycle = setupSelectionTranslatorActivation({
      document,
      isEnabled: () => false,
      activate,
      hasSelection: () => true
    })

    document.dispatchEvent(new MouseEvent('mouseup'))
    document.dispatchEvent(new KeyboardEvent('keyup'))

    expect(activate).not.toHaveBeenCalled()
    lifecycle.dispose()
  })

  it('does not load during mid-drag selectionchange or single-character selections', async () => {
    const activate = vi.fn(async () => {})
    vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      toString: () => 'a',
    } as unknown as Selection)

    const lifecycle = setupSelectionTranslatorActivation({
      document,
      isEnabled: () => true,
      activate,
    })

    document.dispatchEvent(new Event('selectionchange'))
    document.dispatchEvent(new MouseEvent('mouseup'))
    expect(activate).not.toHaveBeenCalled()

    vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      toString: () => 'hello',
    } as unknown as Selection)

    document.dispatchEvent(new Event('selectionchange'))
    expect(activate).not.toHaveBeenCalled()

    document.dispatchEvent(new KeyboardEvent('keyup'))
    await Promise.resolve()
    expect(activate).toHaveBeenCalledTimes(1)
    lifecycle.dispose()
  })
})
