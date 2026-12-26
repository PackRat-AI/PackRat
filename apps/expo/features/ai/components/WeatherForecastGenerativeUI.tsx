import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { Icon } from 'expo-app/components/Icon';
import { useSpeedUnit } from 'expo-app/features/auth/hooks/useSpeedUnit';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { getWeatherIconByCondition } from 'expo-app/features/weather/lib/weatherIcons';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { useEffect } from 'react';
import { View } from 'react-native';
import type { ToolInvocation } from '../types';
import { type ForecastDay, formatForecastDay } from '../utils/weatherForecastFormat';
import { ToolCard } from './ToolCard';

type WeatherForecastToolOutput =
  | {
      success: true;
      data: {
        location: {
          name: string;
          region: string;
          country: string;
          lat: number;
          lon: number;
          timezone: string | null;
        };
        days: ForecastDay[];
      };
    }
  | { success: false; error: string };

interface WeatherForecastToolInput {
  location: string;
  lat: number;
  lon: number;
  /** YYYY-MM-DD */
  startDate?: string;
  /** YYYY-MM-DD, inclusive */
  endDate?: string;
}

export type WeatherForecastTool = {
  type: 'tool-getWeatherForecast';
} & ToolInvocation<WeatherForecastToolInput, WeatherForecastToolOutput>;

function reportFailure({
  toolInvocation,
  message,
}: {
  toolInvocation: WeatherForecastTool;
  message: string;
}) {
  const location = toolInvocation.input?.location;
  Sentry.captureException(new Error(message), {
    contexts: { ai_tool: { tool: 'getWeatherForecast', location } },
    tags: { ai_tool: 'getWeatherForecast', ai_mode: 'cloud' },
  });
}

/** The cloud assistant's daily forecast: the place, then one row per day. */
export function WeatherForecastGenerativeUI({
  toolInvocation,
}: {
  toolInvocation: WeatherForecastTool;
}) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const { displayTemperature } = useTemperatureUnit();
  const { displayWindSpeed } = useSpeedUnit();

  useEffect(() => {
    const { toolCallId, state } = toolInvocation;
    Sentry.addBreadcrumb({
      category: 'ai.weather',
      message: `Forecast tool: ${state}`,
      level: state === 'output-error' ? 'error' : 'info',
      data: { toolCallId, location: toolInvocation.input?.location },
    });
    if (state === 'output-available' && !toolInvocation.output.success) {
      reportFailure({ toolInvocation, message: toolInvocation.output.error });
    } else if (state === 'output-error') {
      reportFailure({ toolInvocation, message: toolInvocation.errorText });
    }
  }, [toolInvocation.state, toolInvocation.toolCallId]);

  switch (toolInvocation.state) {
    case 'input-streaming':
      return <ToolCard text={t('ai.tools.initiatingForecastFetch')} icon="loading" />;
    case 'input-available':
      return (
        <ToolCard
          text={t('ai.tools.fetchingForecastFor', { location: toolInvocation.input.location })}
          icon="loading"
        />
      );
    case 'output-available': {
      const { output, input } = toolInvocation;
      if (!output.success) {
        return (
          <ToolCard
            text={t('ai.tools.couldntFetchForecast', { location: input.location })}
            icon="error"
          />
        );
      }
      const place = output.data.location;
      const placeName = [place.name || input.location, place.region].filter(Boolean).join(', ');
      return (
        <View
          testID={testIds.aiChat.forecastCard}
          className="overflow-hidden rounded-xl py-2"
          style={{ backgroundColor: colors.card, elevation: 1 }}
        >
          <View className="flex-row items-center gap-2 px-4 pb-1 pt-2">
            <Icon name="map-marker-radius-outline" size={18} color={colors.grey} />
            <Text variant="subhead" className="flex-1 font-medium" numberOfLines={2}>
              {t('ai.tools.forecastFor', { location: placeName })}
            </Text>
          </View>
          {output.data.days.length === 0 ? (
            <Text variant="body" className="px-4 py-2 text-muted-foreground">
              {t('ai.tools.forecastOutOfRange')}
            </Text>
          ) : (
            output.data.days.map((day) => {
              const row = formatForecastDay({ day, displayTemperature, displayWindSpeed });
              return (
                <View
                  key={day.date}
                  testID={testIds.aiChat.forecastDay(day.date)}
                  className="min-h-14 flex-row items-center gap-3 px-4 py-2"
                >
                  <Icon
                    name={getWeatherIconByCondition({ condition: day.condition })}
                    size={24}
                    color={colors.primary}
                  />
                  <View className="flex-1">
                    <Text variant="body" className="font-medium" numberOfLines={1}>
                      {row.weekday ? `${row.weekday} ${row.date}` : row.date}
                    </Text>
                    <Text variant="footnote" className="text-muted-foreground" numberOfLines={2}>
                      {[
                        day.condition,
                        t(
                          row.precipitation.kind === 'snow'
                            ? 'ai.tools.snowChance'
                            : 'ai.tools.rainChance',
                          { chance: row.precipitation.chance },
                        ),
                        t('ai.tools.windUpTo', { wind: row.wind }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text variant="body" className="font-medium">
                      {row.high}
                    </Text>
                    <Text variant="footnote" className="text-muted-foreground">
                      {row.low}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      );
    }
    case 'output-error':
      return (
        <ToolCard
          text={t('ai.tools.errorFetchingForecast', { location: toolInvocation.input.location })}
          icon="error"
        />
      );
    default:
      return null;
  }
}
