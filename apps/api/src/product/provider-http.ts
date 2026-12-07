export async function providerRequest(url: string | URL, init?: RequestInit) {
  const deadline = AbortSignal.timeout(4500);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(url, { ...init, redirect: 'error', signal: deadline });
      if (response.ok) return { status: response.status, body: await response.json() as unknown };
      await response.body?.cancel();
      if (response.status < 500 || attempt) return { status: response.status, body: null };
    } catch {
      if (deadline.aborted || attempt) break;
    }
  }
  return { status: 503, body: null };
}

