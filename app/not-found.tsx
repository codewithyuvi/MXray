import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <h1>There&apos;s nothing here</h1>
      <p>This page or list doesn&apos;t exist. <Link href="/">Go back to MXray</Link></p>
    </main>
  );
}
