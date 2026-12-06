import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ApiStatus } from '@/components/api-status';

export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-950 p-6 text-white">
      <div className="w-full max-w-xl space-y-6">
        <Badge>Build12 — Product 01</Badge>

        <h1 className="text-6xl font-bold tracking-tight">
          NaHere.
        </h1>

        <p className="text-lg text-neutral-400">
          Intelligent digital addressing and
          last-mile location infrastructure.
        </p>

        <Card className="space-y-3 border-neutral-800 bg-neutral-900 p-6 text-white">
          <p>Frontend: Next.js</p>
          <p>Backend: NestJS</p>
          <p>Architecture: Turborepo</p>
          <ApiStatus />
          <p className="text-green-400">
            <Link className="underline" href="/dashboard">Open NaHere dashboard</Link>
          </p>
        </Card>

        <p className="text-sm text-neutral-500">
          Build12 — Speed with Excellence.
        </p>
      </div>
    </main>
  );
}
