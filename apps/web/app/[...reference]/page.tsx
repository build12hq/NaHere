import { notFound } from 'next/navigation';
import { ReferenceApp } from '@/components/reference-app';

const routes = [
  /^\/(login|register|profile|dashboard|addresses|shares|rider|admin|integration|find)$/,
  /^\/addresses\/(new|[0-9a-f-]{36})(\/(edit|navigate|trace))?$/,
  /^\/(s\/[A-Za-z0-9_-]{43}|a\/NH-[A-F0-9]{16})$/,
];

export default async function ReferencePage({ params }: { params: Promise<{ reference: string[] }> }) {
  const { reference } = await params;
  const path = '/' + reference.join('/');
  if (!routes.some(route => route.test(path))) notFound();
  return <ReferenceApp path={path} />;
}
