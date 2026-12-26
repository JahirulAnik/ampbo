import { Suspense, lazy } from 'react';

const Picture = lazy(() => import('./PartPicture'));

/** The picture of a part, for pages that load before the drawings of the parts (the start page, the search). */
export function PartPic({ type }: { type: string }) {
  return (
    <Suspense fallback={null}>
      <Picture type={type} />
    </Suspense>
  );
}
