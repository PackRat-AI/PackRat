import { PackInviteView } from 'landing-app/components/pack-invite/pack-invite-view';
import type { Metadata } from 'next';

/**
 * Static shell for shared-pack invite links (`/packs/join/{token}`), served by the Worker in
 * `worker/index.ts` for every such link. The invite itself is accepted in the app.
 */
export const metadata: Metadata = {
  title: 'Pack invite',
  robots: { index: false, follow: false },
};

export default function PackInvitePage() {
  return <PackInviteView />;
}
