import { type InputHTMLAttributes, useState } from 'react'
import { IconEye, IconEyeOff } from './Icons'

/** A password field with an eye button to show or hide what was typed. */
export function PasswordInput({ className = 'input', ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} className={`${className} pr-10`} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        title={show ? 'Hide password' : 'Show password'}
        className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-r-lg text-muted transition-colors hover:text-fg focus-visible:text-fg"
      >
        {show ? <IconEyeOff className="size-4" /> : <IconEye className="size-4" />}
      </button>
    </div>
  )
}
