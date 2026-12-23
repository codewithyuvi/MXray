import type { Metadata } from "next";
import { LoginForm } from "../../components/login-form.tsx";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="login">
      <h1>Sign in to MXray</h1>
      <LoginForm />
    </main>
  );
}
