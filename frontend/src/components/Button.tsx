import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import styles from './Button.module.css'

type Variant = 'primary' | 'secondary'

const cls = (variant: Variant, extra?: string) =>
  [styles.button, styles[variant], extra].filter(Boolean).join(' ')

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  /** React 19 passes ref as a plain prop; it reaches the <button> via ...rest. */
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'primary', className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={cls(variant, className)} {...rest} />
}

interface LinkButtonProps extends LinkProps {
  variant?: Variant
  children: ReactNode
}

/** A router link styled as a button (navigation, so it's an <a>, not a <button>). */
export function LinkButton({ variant = 'primary', className, ...rest }: LinkButtonProps) {
  return <Link className={cls(variant, className)} {...rest} />
}
