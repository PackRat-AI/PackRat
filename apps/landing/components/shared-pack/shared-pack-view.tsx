'use client';

import { safeJsonParse } from '@packrat/utils';
import { Button } from '@packrat/web-ui/components/button';
import { Skeleton } from '@packrat/web-ui/components/skeleton';
import { GetTheApp } from 'landing-app/components/shared-post/get-the-app';
import {
  formatGrams,
  formatItemWeight,
  packUnitSystem,
  SHARED_PACK_DATA_ID,
  type SharedPack,
  type SharedPackPayload,
  sharedPackAppUrl,
} from 'landing-app/lib/shared-pack';
import { Backpack, RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';

/** The pack the Worker embedded in the page. Absent when the static shell is served on its own. */
function readPayload(): SharedPackPayload {
  const text = document.getElementById(SHARED_PACK_DATA_ID)?.textContent;
  if (!text) return { status: 'not-found' };
  try {
    return safeJsonParse<SharedPackPayload>(text, { strict: true });
  } catch {
    return { status: 'error' };
  }
}

export function SharedPackView() {
  const [payload, setPayload] = useState<SharedPackPayload | null>(null);

  useEffect(() => {
    setPayload(readPayload());
  }, []);

  return (
    <main className="flex-1 px-4 pt-24 pb-16 md:pt-28">
      <div className="mx-auto max-w-[640px] space-y-6">
        {payload === null ? <PackSkeleton /> : null}
        {payload?.status === 'ok' ? <PackCard pack={payload.pack} /> : null}
        {payload?.status === 'not-found' ? (
          <Unavailable
            title="This pack isn't available"
            body="The person who shared it may have made it private or deleted it, or the link may be incomplete."
          />
        ) : null}
        {payload?.status === 'error' ? (
          <Unavailable
            title="We couldn't load this pack"
            body="Something went wrong on our end. Check your connection and try again."
            retry
          />
        ) : null}
        {payload ? (
          <GetTheApp
            appUrl={payload.status === 'ok' ? sharedPackAppUrl(payload.pack.id) : undefined}
            title={
              payload.status === 'ok'
                ? 'Build your own pack on PackRat'
                : 'Plan your next trip on PackRat'
            }
          />
        ) : null}
      </div>
    </main>
  );
}

function PackCard({ pack }: { pack: SharedPack }) {
  const system = packUnitSystem(pack);
  const weight = (grams: number) => formatGrams({ grams, system });
  const totals = [
    { label: 'Total', value: weight(pack.totalGrams) },
    { label: 'Base', value: weight(pack.baseGrams) },
    { label: 'Worn', value: weight(pack.wornGrams) },
    { label: 'Consumable', value: weight(pack.consumableGrams) },
  ];

  return (
    <article className="apple-card overflow-hidden">
      <header className="px-5 pt-5 pb-4">
        <p className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          {pack.itemCount === 1 ? '1 item' : `${pack.itemCount} items`}
        </p>
        <h1 className="mt-1 break-words font-semibold text-2xl tracking-tight">{pack.name}</h1>
        {pack.description ? (
          <p className="mt-2 whitespace-pre-line break-words text-[15px] text-muted-foreground leading-relaxed">
            {pack.description}
          </p>
        ) : null}
      </header>

      <dl className="grid grid-cols-2 gap-px border-border border-t bg-border sm:grid-cols-4">
        {totals.map((total) => (
          <div key={total.label} className="bg-background px-5 py-3">
            <dt className="text-muted-foreground text-xs">{total.label}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{total.value}</dd>
          </div>
        ))}
      </dl>

      {pack.categories.length === 0 ? (
        <p className="border-border border-t px-5 py-6 text-center text-muted-foreground text-sm">
          This pack has no items yet.
        </p>
      ) : (
        pack.categories.map((category) => (
          <section key={category.name ?? ''} className="border-border border-t">
            <div className="flex items-baseline justify-between gap-4 bg-muted/40 px-5 py-2">
              <h2 className="font-semibold text-sm">{category.name ?? 'Other'}</h2>
              <span className="text-muted-foreground text-xs tabular-nums">
                {weight(category.totalGrams)}
              </span>
            </div>
            <ul>
              {category.items.map((item, index) => (
                <li
                  key={`${index}-${item.name}`}
                  className="flex items-baseline justify-between gap-4 px-5 py-2.5 text-[15px]"
                >
                  <span className="min-w-0 break-words">
                    {item.name}
                    {item.worn ? <Tag>Worn</Tag> : null}
                    {item.consumable ? <Tag>Consumable</Tag> : null}
                  </span>
                  <span className="shrink-0 text-muted-foreground text-sm tabular-nums">
                    {formatItemWeight(item)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </article>
  );
}

function Tag({ children }: { children: string }) {
  return (
    <span className="ml-2 inline-block rounded-full bg-muted px-2 py-0.5 align-middle font-medium text-[11px] text-muted-foreground">
      {children}
    </span>
  );
}

function Unavailable({ title, body, retry }: { title: string; body: string; retry?: boolean }) {
  return (
    <div className="flex flex-col items-center px-6 pt-10 pb-4 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
        <Backpack className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
      </span>
      <h1 className="mt-5 font-semibold text-2xl tracking-tight">{title}</h1>
      <p className="mt-2 max-w-xs text-muted-foreground text-sm">{body}</p>
      {retry ? (
        <Button variant="outline" className="mt-5 rounded-full" onClick={() => location.reload()}>
          <RotateCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  );
}

function PackSkeleton() {
  return (
    <div className="apple-card overflow-hidden" aria-hidden="true">
      <div className="space-y-3 px-5 pt-5 pb-4">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-4 w-full" />
      </div>
      <Skeleton className="h-16 w-full rounded-none" />
      <div className="space-y-3 px-5 py-4">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  );
}
