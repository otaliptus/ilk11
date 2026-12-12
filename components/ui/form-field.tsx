"use client"

import { type ReactNode, useId } from "react"
import { StatusMessage } from "@/components/ui/status-message"
import { cn } from "@/lib/utils"

export type FormFieldControlProps = {
  id: string
  "aria-invalid"?: true
  "aria-describedby"?: string
}

export type FormFieldProps = {
  label: string
  id?: string
  error?: string | null
  description?: string
  descriptionId?: string
  className?: string
  labelClassName?: string
  errorClassName?: string
  children: (controlProps: FormFieldControlProps) => ReactNode
}

export function FormField({
  label,
  id,
  error,
  description,
  descriptionId: externalDescriptionId,
  className,
  labelClassName,
  errorClassName,
  children,
}: FormFieldProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const internalDescriptionId = description ? `${inputId}-description` : undefined
  const errorId = error ? `${inputId}-error` : undefined

  const describedBy = [internalDescriptionId, externalDescriptionId, errorId].filter(Boolean).join(" ") || undefined

  const controlProps: FormFieldControlProps = {
    id: inputId,
    ...(error ? { "aria-invalid": true as const } : {}),
    ...(describedBy ? { "aria-describedby": describedBy } : {}),
  }

  return (
    <div className={cn("w-full", className)}>
      <label
        htmlFor={inputId}
        className={cn("block text-xs font-medium text-slate-300 mb-1.5 text-left", labelClassName)}
      >
        {label}
      </label>
      {children(controlProps)}
      {description && (
        <p id={internalDescriptionId} className="mt-1 text-xs text-slate-400">
          {description}
        </p>
      )}
      <StatusMessage as="p" variant="alert" id={errorId} className={cn("mt-1.5 text-xs text-rose-400", errorClassName)}>
        {error}
      </StatusMessage>
    </div>
  )
}
