function hasEligibleTextSelection(): boolean {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return false
  const text = selection.toString().trim()
  return text.length >= 2 && text.length <= 4096
}

export interface SelectionTranslatorActivationOptions {
  document: Document
  isEnabled: () => boolean
  activate: () => Promise<void>
  hasSelection?: () => boolean
}

export interface SelectionTranslatorActivationLifecycle {
  dispose(): void
}

export function setupSelectionTranslatorActivation(
  options: SelectionTranslatorActivationOptions
): SelectionTranslatorActivationLifecycle {
  let disposed = false
  let activating = false

  const dispose = () => {
    if (disposed) return
    disposed = true
    options.document.removeEventListener('mouseup', handlePotentialSelection)
    options.document.removeEventListener('keyup', handlePotentialSelection)
  }

  const handlePotentialSelection = () => {
    if (disposed || activating || !options.isEnabled()) return
    if (!(options.hasSelection ?? hasEligibleTextSelection)()) return

    activating = true
    void options.activate()
      .then(() => {
        dispose()
        options.document.dispatchEvent(new Event('selectionchange'))
      })
      .catch(error => {
        activating = false
        console.error('Failed to activate selection translator:', error)
      })
  }

  options.document.addEventListener('mouseup', handlePotentialSelection)
  options.document.addEventListener('keyup', handlePotentialSelection)

  return { dispose }
}
