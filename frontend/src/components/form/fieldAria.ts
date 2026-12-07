/** ids and aria props that tie a form control to its Field's hint/error. */

export const hintId = (id: string) => `${id}-hint`
export const errorId = (id: string) => `${id}-error`

/** Spread onto the control: <Input {...describedBy('amount', error, true)} /> */
export function describedBy(id: string, error?: string | null, hasHint = false) {
  const ref = error ? errorId(id) : hasHint ? hintId(id) : undefined
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': ref,
  } as const
}
