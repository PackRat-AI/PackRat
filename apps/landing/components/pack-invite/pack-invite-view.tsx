'use client';

import { GetTheApp } from 'landing-app/components/shared-post/get-the-app';
import { packInviteAppUrl, parseInviteToken } from 'landing-app/lib/pack-invite';
import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';

/** A browser visit to an invite link: what it is, and the way into the app to accept it. */
export function PackInviteView() {
  // `undefined` until the path is read on the client; `null` for a malformed link.
  const [token, setToken] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setToken(parseInviteToken(window.location.pathname));
  }, []);

  if (token === undefined) return <main className="flex-1" />;

  return (
    <main className="flex-1 px-4 pt-24 pb-16 md:pt-28">
      <div className="mx-auto max-w-[640px] space-y-6">
        <div className="flex flex-col items-center px-6 pt-10 pb-4 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
            <Users className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-semibold text-2xl tracking-tight">
            {token ? "You've been invited to a pack in PackRat" : 'This invite link is incomplete'}
          </h1>
          <p className="mt-2 max-w-sm text-muted-foreground text-sm">
            {token
              ? 'Open the invite in the PackRat app to see the pack and plan the gear together.'
              : 'Ask the person who sent it to share the link again.'}
          </p>
        </div>
        <GetTheApp
          appUrl={token ? packInviteAppUrl(token) : undefined}
          title={token ? 'Join the pack in the app' : 'Plan your next trip on PackRat'}
        />
      </div>
    </main>
  );
}
