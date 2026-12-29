"use client"

import { SignIn } from "@clerk/nextjs"
import { AuthScreen, CLERK_PROPS } from "../AuthScreen"

export default function LoginPage() {
  return (
    <AuthScreen
      title="Wapas aa gaye?"
      line="Sign in and pick up where you left off."
      art="/art/auto.webp"
      brush="text-peri"
    >
      <SignIn {...CLERK_PROPS} path="/login" signUpUrl="/sign-up" />
    </AuthScreen>
  )
}
