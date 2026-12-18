'use client';

import { Suspense } from 'react';
import { MomentsView } from '@/components/MomentsView';

export default function MomentsPage() {
  return (
    <Suspense fallback={null}>
      <MomentsView />
    </Suspense>
  );
}
