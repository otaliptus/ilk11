"use client"

import * as React from "react"

export type StatusMessageVariant = "status" | "alert"

export interface StatusMessageProps extends React.HTMLAttributes<HTMLElement> {
  variant?: StatusMessageVariant
  as?: "div" | "p" | "span"
  /**
   * When true, keeps `className` applied even when empty (useful for fixed-height
   * inline feedback rows). When false (default), collapses to `sr-only` while empty
   * so the live region stays mounted without affecting layout or flex gaps.
   */
  preserveSpace?: boolean
  children?: React.ReactNode
}

function hasRenderableContent(children: React.ReactNode): boolean {
  if (children === null || children === undefined || typeof children === "boolean") {
    return false
  }
  if (typeof children === "string") {
    return children.trim().length > 0
  }
  if (Array.isArray(children)) {
    return children.some(hasRenderableContent)
  }
  return true
}

export function StatusMessage({
  variant = "status",
  as = "div",
  preserveSpace = false,
  className,
  children,
  ...props
}: StatusMessageProps) {
  const isAlert = variant === "alert"
  const hasContent = hasRenderableContent(children)
  const Tag = as

  return (
    <Tag
      role={isAlert ? "alert" : "status"}
      aria-live={isAlert ? "assertive" : "polite"}
      aria-atomic="true"
      className={hasContent || preserveSpace ? className : "sr-only"}
      {...props}
    >
      {hasContent ? children : null}
    </Tag>
  )
}
