import * as React from "react"

import { Input, type InputProps } from "@/components/ui/input"

export type NicknameInputProps = Omit<InputProps, "autoComplete" | "type">

const NicknameInput = React.forwardRef<HTMLInputElement, NicknameInputProps>(
  ({ name = "nickname", ...props }, ref) => {
    return (
      <Input
        ref={ref}
        name={name}
        {...props}
        type="text"
        autoComplete="nickname"
      />
    )
  }
)
NicknameInput.displayName = "NicknameInput"

export { NicknameInput }
