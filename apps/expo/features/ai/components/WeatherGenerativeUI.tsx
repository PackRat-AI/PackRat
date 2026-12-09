import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { MetaRow, StatGrid } from 'expo-app/components/md3';
import { useSpeedUnit } from 'expo-app/features/auth/hooks/useSpeedUnit';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { getWeatherIconByCondition } from 'expo-app/features/weather/lib/weatherIcons';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { useEffect } from 'react';
import { View } from 'react-native';
import type { ToolInvocation } from '../types';
import { toMetricWeather } from '../utils/weatherToolUnits';
import { ToolCard } from './ToolCard';

type WeatherToolOutput =
  | {
      success: true;
      data: {
        name: string;
        temperature: number;
        condition: string;
        /** Set by the on-device tool; the cloud tool reports imperial and leaves it out. */
        units?: 'metric' | 'imperial';
        details: {
          humidity: number;
          windSpeed: number;
          feelsLike?: number;
          isDay?: number;
        };
      };
    }
  | {
      success: false;
      error: string;
    };

interface WeatherToolInput {
  location: string;
  /** Sent by the cloud tool; the on-device tool takes the place name alone. */
  lat?: number;
  lon?: number;
}

export type WeatherTool = {
  type: 'tool-getWeatherForLocation';
} & ToolInvocation<WeatherToolInput, WeatherToolOutput>;

interface WeatherGenerativeUIProps {
  toolInvocation: WeatherTool;
}

export function WeatherGenerativeUI({ toolInvocation }: WeatherGenerativeUIProps) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const { displayTemperature } = useTemperatureUnit();
  const { displayWindSpeed } = useSpeedUnit();

  useEffect(() => {
    const { toolCallId } = toolInvocation;

    if (toolInvocation.state === 'input-streaming') {
      Sentry.addBreadcrumb({
        category: 'ai.weather',
        message: 'Weather tool: streaming input',
        level: 'debug',
        data: { toolCallId, partialLocation: toolInvocation.input?.location },
      });
    } else if (toolInvocation.state === 'input-available') {
      Sentry.addBreadcrumb({
        category: 'ai.weather',
        message: `Weather tool: fetching for "${toolInvocation.input.location}"`,
        level: 'info',
        data: { toolCallId, location: toolInvocation.input.location },
      });
    } else if (toolInvocation.state === 'output-available') {
      if (toolInvocation.output.success) {
        Sentry.addBreadcrumb({
          category: 'ai.weather',
          message: `Weather tool: success for "${toolInvocation.input.location}"`,
          level: 'info',
          data: { toolCallId, location: toolInvocation.input.location },
        });
      } else {
        Sentry.addBreadcrumb({
          category: 'ai.weather',
          message: `Weather tool: failed for "${toolInvocation.input.location}"`,
          level: 'error',
          data: {
            toolCallId,
            location: toolInvocation.input.location,
            error: toolInvocation.output.error,
          },
        });
        Sentry.captureException(new Error(toolInvocation.output.error), {
          contexts: {
            ai_tool: { tool: 'getWeatherForLocation', location: toolInvocation.input.location },
          },
          tags: { ai_tool: 'getWeatherForLocation', ai_mode: 'cloud' },
        });
      }
    } else if (toolInvocation.state === 'output-error') {
      Sentry.addBreadcrumb({
        category: 'ai.weather',
        message: 'Weather tool: stream error',
        level: 'error',
        data: {
          toolCallId,
          location: toolInvocation.input.location,
          errorText: toolInvocation.errorText,
        },
      });
      Sentry.captureException(new Error(toolInvocation.errorText), {
        contexts: {
          ai_tool: { tool: 'getWeatherForLocation', location: toolInvocation.input.location },
        },
        tags: { ai_tool: 'getWeatherForLocation', ai_mode: 'cloud' },
      });
    }
  }, [toolInvocation.state, toolInvocation.toolCallId]);

  switch (toolInvocation.state) {
    case 'input-streaming':
      return <ToolCard text={t('ai.tools.initiatingWeatherFetch')} icon="loading" />;
    case 'input-available':
      return (
        <ToolCard
          text={t('ai.tools.fetchingWeatherFor', {
            location: toolInvocation.input.location,
          })}
          icon="loading"
        />
      );
    case 'output-available': {
      const reading = toolInvocation.output.success
        ? toMetricWeather({
            temperature: toolInvocation.output.data.temperature,
            windSpeed: toolInvocation.output.data.details?.windSpeed,
            units: toolInvocation.output.data.units,
          })
        : null;
      return toolInvocation.output.success && reading ? (
        <View
          className="overflow-hidden rounded-xl p-4"
          style={{ backgroundColor: colors.card, elevation: 1 }}
        >
          <MetaRow
            items={[
              {
                icon: 'map-marker-radius-outline',
                label: t('ai.tools.weatherIn', {
                  location: toolInvocation.output.data.name || toolInvocation.input.location,
                }),
              },
            ]}
          />
          <View className="flex-row items-center gap-4 py-3">
            <Icon
              name={getWeatherIconByCondition({
                condition: toolInvocation.output.data.condition || '',
                isDay: toolInvocation.output.data.details?.isDay,
              })}
              size={48}
              color={colors.primary}
            />
            <View className="flex-1">
              <Text variant="largeTitle" className="font-normal">
                {displayTemperature(reading.celsius)}
              </Text>
              <Text variant="body" className="text-muted-foreground">
                {toolInvocation.output.data.condition || '—'}
              </Text>
            </View>
          </View>
          <StatGrid
            className="mx-0 border border-border"
            stats={[
              {
                key: 'humidity',
                label: t('weather.humidity'),
                value: `${toolInvocation.output.data.details?.humidity ?? '—'}%`,
              },
              {
                key: 'wind',
                label: t('ai.tools.wind'),
                value: reading.kph === null ? '—' : displayWindSpeed(reading.kph),
              },
            ]}
          />
        </View>
      ) : (
        <ToolCard
          text={t('ai.tools.couldntFetchWeather', {
            location: toolInvocation.input.location,
          })}
          icon="error"
        />
      );
    }
    case 'output-error':
      return (
        <ToolCard
          text={t('ai.tools.errorFetchingWeather', {
            location: toolInvocation.input.location,
          })}
          icon="error"
        />
      );
    default:
      return null;
  }
}
