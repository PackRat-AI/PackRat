import { clientEnvs } from '@packrat/env/expo-client';
import { isString, toRecordArray } from '@packrat/guards';
import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';

const GOOGLE_MAPS_API_KEY =
  Constants.expoConfig?.extra?.googleMapsApiKey || clientEnvs.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

const MIN_QUERY_LENGTH = 2;
const MAX_RESULTS = 6;
const DEBOUNCE_MS = 350;

export interface PlaceResult {
  id: string;
  /** The full address, passed on as the destination. */
  address: string;
  /** First address component, e.g. "Yosemite National Park". */
  name: string;
  /** The rest of the address, e.g. "California, USA". */
  region: string;
}

function toPlaceResult({ id, address }: { id: string; address: string }): PlaceResult {
  const [name = address, ...rest] = address.split(',');
  return { id, address, name: name.trim(), region: rest.join(',').trim() };
}

/** Debounced place lookup for a free-text destination query. */
export function usePlaceSearch(query: string) {
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const trimmed = query.trim();
  const isActive = trimmed.length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (!isActive) {
      setResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    let cancelled = false;

    const timer = setTimeout(async () => {
      try {
        if (!GOOGLE_MAPS_API_KEY) {
          if (!cancelled) setResults([toPlaceResult({ id: 'custom', address: trimmed })]);
          return;
        }

        Sentry.addBreadcrumb({
          category: 'seasons',
          message: 'Place search',
          level: 'info',
          data: { queryLength: trimmed.length },
        });
        const response = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(trimmed)}&key=${GOOGLE_MAPS_API_KEY}`,
        );
        const data = await response.json();
        if (cancelled) return;

        if (data.status === 'OK') {
          setResults(
            toRecordArray(data.results)
              .map((r) =>
                toPlaceResult({
                  id: isString(r.place_id) ? r.place_id : '',
                  address: isString(r.formatted_address) ? r.formatted_address : '',
                }),
              )
              .filter((r) => r.id && r.address)
              .slice(0, MAX_RESULTS),
          );
        } else {
          setResults([]);
        }
      } catch (error) {
        Sentry.captureException(error, {
          tags: { feature: 'seasons', action: 'placeSearch' },
        });
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, isActive]);

  return { results, isSearching, isActive };
}
