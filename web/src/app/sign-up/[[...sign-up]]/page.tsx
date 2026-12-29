"use client"

import { SignUp } from "@clerk/nextjs"
import { AuthScreen, CLERK_PROPS } from "@/app/login/AuthScreen"

export default function SignUpPage() {
  return (
    <AuthScreen
      title="Chalo, shuru karein."
      line="Make an account. Your first entry takes one line."
      art="/art/shoe.webp"
      brush="text-mustard"
    >
      <SignUp {...CLERK_PROPS} path="/sign-up" signInUrl="/login" />
    </AuthScreen>
  )
}
