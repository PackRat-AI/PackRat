import * as Sentry from '@sentry/react-native';
import {
  formatWeatherData,
  getWeatherData,
  searchLocations,
  searchLocationsByCoordinates,
} from 'expo-app/features/weather/lib/weatherService';
import { useRef, useState } from 'react';
import type { LocationSearchResult } from '../types';
import { useLocations } from './useLocations';

export function useLocationSearch() {
  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<LocationSearchResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { addLocation } = useLocations();
  // Only the newest search or coordinate lookup may write results; older responses are dropped.
  const latestRequest = useRef(0);

  const search = async (query: string) => {
    const requestId = ++latestRequest.current;
    if (query.length < 2) {
      setResults([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const searchResults = await searchLocations(query);
      if (requestId === latestRequest.current) setResults(searchResults);
    } catch (err) {
      Sentry.captureException(err, { tags: { feature: 'weather', action: 'searchLocations' } });
      if (requestId === latestRequest.current) {
        setError('Failed to search locations. Please try again.');
      }
    } finally {
      if (requestId === latestRequest.current) setIsLoading(false);
    }
  };

  const searchByCoordinates = async ({
    latitude,
    longitude,
  }: {
    latitude: number;
    longitude: number;
  }) => {
    const requestId = ++latestRequest.current;
    setIsLoading(true);
    setError(null);

    try {
      const searchResults = await searchLocationsByCoordinates({ latitude, longitude });
      if (requestId !== latestRequest.current) return;

      if (searchResults.length === 0) {
        setError('No locations found near your current position. Please try searching manually.');
      } else {
        setResults(searchResults);
      }
    } catch (err) {
      Sentry.captureException(err, {
        tags: { feature: 'weather', action: 'searchLocationsByCoordinates' },
      });
      if (requestId === latestRequest.current) {
        setError('Failed to find locations near you. Please try again or search manually.');
      }
    } finally {
      if (requestId === latestRequest.current) setIsLoading(false);
    }
  };

  const addSearchResult = async (result: LocationSearchResult) => {
    setIsLoading(true);

    try {
      // Get weather data for the selected location
      const weatherData = await getWeatherData(result.id);

      if (weatherData) {
        const formattedData = formatWeatherData(weatherData);

        addLocation(formattedData);
        return true;
      } else {
        setError('Failed to get weather data for this location');
        return false;
      }
    } catch (err) {
      Sentry.captureException(err, { tags: { feature: 'weather', action: 'addLocation' } });
      setError('Failed to add location. Please try again.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  return {
    isLoading,
    results,
    error,
    search,
    searchByCoordinates,
    addSearchResult,
  };
}
