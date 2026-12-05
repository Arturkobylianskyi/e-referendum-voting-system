import { useEffect } from 'react'

function isPointerOutside(event, dialog) {
  const rect = dialog.getBoundingClientRect()
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
}

// Light-dismiss fallback for <dialog closedby="any"> on browsers lacking closedBy (Safari)
export function useDialogLightDismiss(dialogRef, active = true) {
  useEffect(() => {
    if (
      !active ||
      typeof HTMLDialogElement === 'undefined' ||
      'closedBy' in HTMLDialogElement.prototype
    ) {
      return undefined
    }
    const dialog = dialogRef.current
    if (!dialog) return undefined

    let pressedOutside = false
    const onPointerDown = (event) => {
      pressedOutside = isPointerOutside(event, dialog)
    }
    const onPointerUp = (event) => {
      if (pressedOutside && isPointerOutside(event, dialog)) {
        dialog.close()
      }
      pressedOutside = false
    }

    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown)
      dialog.removeEventListener('pointerup', onPointerUp)
    }
  }, [dialogRef, active])
}
