// Keep the runtime schemas inside the API function's source directory.
import { copyFile, mkdir } from 'node:fs/promises';

const source = new URL('../../../packages/contracts/src/schemas.ts', import.meta.url);
const generated = new URL('../src/generated/contracts/', import.meta.url);

await mkdir(generated, { recursive: true });
await copyFile(source, new URL('schemas.ts', generated));
