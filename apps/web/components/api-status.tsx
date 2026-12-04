'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';
import type { HealthResponse } from '@repo/contracts';

export function ApiStatus() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['api-health'],
    queryFn: () =>
      apiRequest<HealthResponse>('/health'),
    retry: false,
    refetchInterval: 30000,
  });

  if (isPending) {
    return (
      <p className="text-yellow-500">
        Connecting to NaHere API...
      </p>
    );
  }

  if (isError) {
    return (
      <p className="text-red-500">
        NaHere API unavailable
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-green-500">
        API: {data.status}
      </p>

      <p className="text-green-500">
        Database: {data.database}
      </p>
    </div>
  );
}
