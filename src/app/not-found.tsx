import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Page not found — Panel × Pixel",
  description: "The page you requested does not exist in this archive.",
};

export default function NotFound() {
  return (
    <div className="not-found">
      <p className="meta-label">Error 404</p>
      <h1>Page not found</h1>
      <p className="lede">The page you asked for is not in this archive. Check the address, or go back to your dashboard.</p>
      <Link className="button button-primary" href="/dashboard">Back to dashboard</Link>
    </div>
  );
}
