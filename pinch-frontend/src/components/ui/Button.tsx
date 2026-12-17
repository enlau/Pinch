import type { ButtonHTMLAttributes } from 'react'

export function Button({
  className = '',
  variant = 'default',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost'
}) {
  return <button type={type} className={`button button--${variant} ${className}`} {...props} />
}
