import { SharedPackView } from 'landing-app/components/shared-pack/shared-pack-view';
import type { Metadata } from 'next';

/**
 * Static shell for shared-pack links (`/packs/{id}`). The Worker in
 * `worker/index.ts` serves this page for every such link, replacing the
 * metadata below with the pack's own and embedding the pack for the view.
 */
export const metadata: Metadata = {
  title: 'Shared pack',
  robots: { index: false, follow: true },
};

export default function SharedPackPage() {
  return <SharedPackView />;
}
