import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { Text } from '@packrat/ui/src/text';
import { Toggle } from '@packrat/ui/src/toggle';
import { Icon, type MaterialIconName } from 'expo-app/components/Icon';
import { cn } from 'expo-app/lib/cn';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import type { ReactNode } from 'react';
import { Image, Pressable, View } from 'react-native';

/**
 * The Material 3 building blocks every list card and detail screen in packs, catalog, templates
 * and trips is assembled from, so all of them share one shape, spacing and type scale.
 *
 * Cards are MD3 elevated cards: surfaceContainerLow fill, 12dp corners, elevation 1, a ripple
 * clipped to the corners, 16dp inner padding and 8dp between cards. Lists follow the pattern of
 * Google Files and Play: a 56dp leading tile, a one-line title, supporting lines in
 * onSurfaceVariant, and a trailing overflow menu.
 */

export function ListCard({
  onPress,
  onLongPress,
  testID,
  className,
  selected = false,
  dimmed = false,
  children,
}: {
  onPress?: () => void;
  onLongPress?: () => void;
  testID?: string;
  className?: string;
  selected?: boolean;
  /** Fades the content of a done item (a packed checklist row). The card itself stays flat. */
  dimmed?: boolean;
  children: ReactNode;
}) {
  const { colors } = useColorScheme();
  // A dimmed row stays selected for assistive tech but drops the selected styling.
  const highlighted = selected && !dimmed;
  return (
    <View
      className={cn('mb-2 overflow-hidden rounded-xl', className)}
      style={{
        backgroundColor: highlighted ? colors.secondary : colors.card,
        elevation: highlighted || dimmed ? 0 : 1,
        borderWidth: highlighted ? 1 : 0,
        borderColor: colors.primary,
      }}
    >
      <Pressable
        onPress={onPress}
        onLongPress={onLongPress}
        testID={testID}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityState={{ selected }}
        android_ripple={{ color: colors.grey5 }}
        className="p-4"
        style={dimmed ? { opacity: 0.5 } : undefined}
      >
        {children}
      </Pressable>
    </View>
  );
}

/** A square leading visual: the photo when there is one, otherwise an icon on a tonal tile. */
export function LeadingTile({
  image,
  icon,
  size = 56,
  renderImage,
}: {
  image?: string | null;
  icon: string;
  size?: number;
  /** For callers whose images need their own resolver (signed URLs, local files). */
  renderImage?: (style: { width: number; height: number; borderRadius: number }) => ReactNode;
}) {
  const { colors } = useColorScheme();
  const style = { width: size, height: size, borderRadius: 12 };
  // The wrapper clips too (it has no fill of its own, so no corner arc shows), keeping the tile
  // rounded while an image is loading or when it draws without its own rounding.
  if (renderImage) return <View style={[style, { overflow: 'hidden' }]}>{renderImage(style)}</View>;
  if (image) return <Image source={{ uri: image }} style={style} resizeMode="cover" />;
  return (
    <View
      style={[style, { backgroundColor: colors.secondary }]}
      className="items-center justify-center"
    >
      <Icon name={icon} size={Math.round(size * 0.46)} color={colors.secondaryForeground} />
    </View>
  );
}

/** A row of icon + label facts in onSurfaceVariant, wrapping when it runs out of room. */
export function MetaRow({
  items,
  className,
}: {
  items: Array<{ icon: string; label: string; key?: string } | null | false | undefined>;
  className?: string;
}) {
  const { colors } = useColorScheme();
  const visible = items.filter((item): item is { icon: string; label: string; key?: string } =>
    Boolean(item),
  );
  if (visible.length === 0) return null;
  return (
    <View className={cn('flex-row flex-wrap items-center gap-x-4 gap-y-1', className)}>
      {visible.map((item) => (
        <View key={item.key ?? item.label} className="flex-row items-center gap-1">
          <Icon name={item.icon} size={16} color={colors.grey2} />
          <Text variant="footnote" className="text-muted-foreground">
            {item.label}
          </Text>
        </View>
      ))}
    </View>
  );
}

type ChipTone = 'neutral' | 'primary' | 'tertiary' | 'error';

/** A small non-interactive label chip, MD3 "assist chip" shape at 24dp. */
export function TonalChip({
  label,
  tone = 'neutral',
  icon,
  testID,
}: {
  label: string;
  tone?: ChipTone;
  icon?: string;
  testID?: string;
}) {
  const { colors } = useColorScheme();
  const palette: Record<ChipTone, { bg: string; fg: string }> = {
    neutral: { bg: colors.grey5, fg: colors.grey2 },
    primary: { bg: colors.secondary, fg: colors.secondaryForeground },
    tertiary: { bg: colors.grey6, fg: colors.primary },
    error: { bg: colors.grey6, fg: colors.destructive },
  };
  const { bg, fg } = palette[tone];
  return (
    <View
      testID={testID}
      className="h-6 flex-row items-center gap-1 rounded-md px-2"
      style={{ backgroundColor: bg }}
    >
      {icon ? <Icon name={icon} size={14} color={fg} /> : null}
      <Text variant="caption1" className="font-medium" style={{ color: fg }}>
        {label}
      </Text>
    </View>
  );
}

export type OverflowAction = {
  key: string;
  title: string;
  /** Leading icon in the menu, a MaterialCommunityIcons name. */
  icon?: MaterialIconName;
  destructive?: boolean;
  onPress: () => void;
};

/** The trailing ⋮ on a card or row: an MD3 dropdown menu with a 48dp touch target. */
export function OverflowMenu({
  actions,
  accessibilityLabel,
  testID,
}: {
  actions: OverflowAction[];
  accessibilityLabel: string;
  testID?: string;
}) {
  const { colors } = useColorScheme();
  if (actions.length === 0) return null;
  return (
    <DropdownMenu
      items={actions.map((action) =>
        createDropdownItem({
          actionKey: action.key,
          title: action.title,
          destructive: action.destructive,
          androidIcon: action.icon,
        }),
      )}
      onItemPress={(item) => actions.find((action) => action.key === item.actionKey)?.onPress()}
    >
      <View
        testID={testID}
        className="-my-3 -mr-3 h-12 w-12 items-center justify-center"
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <Icon name="dots-vertical" size={22} color={colors.grey2} />
      </View>
    </DropdownMenu>
  );
}

/** MD3 list subheader: titleSmall in primary, 16dp side inset. */
export function SectionHeader({
  title,
  trailing,
  className,
}: {
  title: string;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <View className={cn('flex-row items-center justify-between px-4 pb-2 pt-6', className)}>
      <Text variant="subhead" className="font-medium text-primary">
        {title}
      </Text>
      {trailing}
    </View>
  );
}

type StatItem = {
  label: string;
  value: string;
  key?: string;
  testID?: string;
  /** Makes the figure a button, e.g. a count that opens its list. */
  onPress?: () => void;
};

/** A summary of key figures on a filled surface, as in Google Fit and Play's "About" row. */
export function StatGrid({
  stats,
  className,
}: {
  stats: Array<StatItem | null | false>;
  className?: string;
}) {
  const { colors } = useColorScheme();
  const visible = stats.filter((stat): stat is StatItem => Boolean(stat));
  if (visible.length === 0) return null;
  // Four stats never fit one row at phone width without truncating, so they go two by two, like
  // the summary tiles in Health and Fit. Up to three stay on one row.
  const perRow = visible.length > 3 ? 2 : visible.length;
  const rows: (typeof visible)[] = [];
  for (let i = 0; i < visible.length; i += perRow) rows.push(visible.slice(i, i + perRow));
  return (
    <View className={cn('mx-4 rounded-xl', className)} style={{ backgroundColor: colors.card }}>
      {rows.map((row, rowIndex) => (
        <View
          key={row.map((stat) => stat.key ?? stat.label).join('|')}
          className="flex-row py-4"
          style={rowIndex > 0 ? { borderTopWidth: 1, borderTopColor: colors.grey5 } : undefined}
        >
          {row.map((stat, index) => (
            <Pressable
              key={stat.key ?? stat.label}
              testID={stat.testID}
              onPress={stat.onPress}
              disabled={!stat.onPress}
              accessibilityRole={stat.onPress ? 'button' : undefined}
              android_ripple={stat.onPress ? { color: colors.grey5 } : undefined}
              className="flex-1 items-center gap-1 px-2"
              style={index > 0 ? { borderLeftWidth: 1, borderLeftColor: colors.grey5 } : undefined}
            >
              <Text
                variant="title3"
                className="font-semibold"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {stat.value}
              </Text>
              <Text variant="caption1" className="text-muted-foreground" numberOfLines={1}>
                {stat.label}
              </Text>
            </Pressable>
          ))}
          {row.length < perRow ? <View className="flex-1" /> : null}
        </View>
      ))}
    </View>
  );
}

/** Label/value rows for a detail screen's facts section, MD3 two-line list items. */
export function FactList({
  facts,
}: {
  facts: Array<{ icon: string; label: string; value: string; key?: string } | null | false>;
}) {
  const { colors } = useColorScheme();
  const visible = facts.filter(
    (fact): fact is { icon: string; label: string; value: string; key?: string } => Boolean(fact),
  );
  return (
    <View>
      {visible.map((fact) => (
        <View
          key={fact.key ?? fact.label}
          className="min-h-[56px] flex-row items-center gap-4 px-4 py-2"
        >
          <Icon name={fact.icon} size={24} color={colors.grey2} />
          <View className="flex-1">
            <Text variant="footnote" className="text-muted-foreground">
              {fact.label}
            </Text>
            <Text variant="body">{fact.value}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Proportional bar of weight by category, the pattern LighterPack and PackLight popularised.
 * Segments take the categorical palette in order; anything past five folds into the last.
 */
export function WeightSplitBar({
  segments,
  height = 6,
  className,
}: {
  segments: Array<{ key: string; grams: number }>;
  height?: number;
  className?: string;
}) {
  const palette = useCategoryPalette();
  const total = segments.reduce((sum, s) => sum + s.grams, 0);
  if (total <= 0) return null;
  return (
    <View
      className={cn('flex-row overflow-hidden', className)}
      style={{ height, borderRadius: height / 2, gap: 2 }}
    >
      {segments.map((segment, index) => (
        <View
          key={segment.key}
          style={{
            flex: segment.grams / total,
            backgroundColor: palette[Math.min(index, palette.length - 1)],
          }}
        />
      ))}
    </View>
  );
}

export function useCategoryPalette(): string[] {
  const { isDarkColorScheme } = useColorScheme();
  return isDarkColorScheme
    ? ['#ADC7FF', '#FFB68E', '#8DD5A8', '#E3B9FF', '#9FB0C8']
    : ['#0058BA', '#9D3D00', '#1E6B44', '#7A3FA0', '#5B6478'];
}

/**
 * An MD3 empty or error state: an icon in a tonal circle, a headline, one supporting sentence,
 * and at most one action.
 */
export function EmptyState({
  icon,
  title,
  body,
  action,
  tone = 'neutral',
}: {
  icon: string;
  title: string;
  body?: string;
  action?: ReactNode;
  tone?: 'neutral' | 'error';
}) {
  const { colors } = useColorScheme();
  return (
    <View className="flex-1 items-center justify-center px-8 py-12">
      <View
        className="mb-4 h-20 w-20 items-center justify-center rounded-full"
        style={{ backgroundColor: tone === 'error' ? colors.grey6 : colors.secondary }}
      >
        <Icon
          name={icon}
          size={36}
          color={tone === 'error' ? colors.destructive : colors.secondaryForeground}
        />
      </View>
      <Text variant="title3" className="mb-2 text-center font-medium">
        {title}
      </Text>
      {body ? (
        <Text variant="body" className="mb-6 text-center text-muted-foreground">
          {body}
        </Text>
      ) : null}
      {action}
    </View>
  );
}

/** MD3 linear progress indicator: a 4dp primary track on a tinted rail, value 0–100. */
export function LinearProgress({ value }: { value: number }) {
  const { colors } = useColorScheme();
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <View className="h-1 flex-row overflow-hidden rounded-full" style={{ gap: 4 }}>
      {clamped > 0 ? (
        <View className="rounded-full" style={{ flex: clamped, backgroundColor: colors.primary }} />
      ) : null}
      {clamped < 100 ? (
        <View
          className="rounded-full"
          style={{ flex: 100 - clamped, backgroundColor: colors.secondary }}
        />
      ) : null}
    </View>
  );
}

/**
 * An MD3 list item as in Android Settings and Gmail's settings: a 24dp leading icon in
 * onSurfaceVariant, a headline with an optional supporting line, and a trailing slot for a value,
 * a switch or a chevron. One line is 56dp tall, two lines 72dp; the whole row carries the ripple.
 */
export function ListRow({
  icon,
  title,
  supporting,
  trailing,
  onPress,
  testID,
  tone = 'default',
  disabled = false,
  accessibilityRole,
}: {
  icon?: string;
  title: string;
  supporting?: string | null;
  trailing?: ReactNode;
  onPress?: () => void;
  testID?: string;
  tone?: 'default' | 'error' | 'primary';
  disabled?: boolean;
  accessibilityRole?: 'button' | 'switch' | 'link';
}) {
  const { colors } = useColorScheme();
  const titleColor =
    tone === 'error' ? colors.destructive : tone === 'primary' ? colors.primary : undefined;
  const iconColor = tone === 'default' ? colors.grey : (titleColor ?? colors.grey);
  const content = (
    <View
      className={cn(
        'flex-row items-center gap-4 px-4 py-3',
        supporting ? 'min-h-[72px]' : 'min-h-[56px]',
        disabled && 'opacity-40',
      )}
    >
      {icon ? <Icon name={icon} size={24} color={iconColor} /> : null}
      <View className="flex-1">
        <Text variant="body" style={titleColor ? { color: titleColor } : undefined}>
          {title}
        </Text>
        {supporting ? (
          <Text variant="subhead" className="text-muted-foreground">
            {supporting}
          </Text>
        ) : null}
      </View>
      {trailing}
    </View>
  );
  if (!onPress) {
    return <View testID={testID}>{content}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      accessibilityRole={accessibilityRole ?? 'button'}
      android_ripple={{ color: colors.grey5 }}
    >
      {content}
    </Pressable>
  );
}

/** A trailing chevron for a row that opens its own screen. */
export function RowChevron() {
  const { colors } = useColorScheme();
  return <Icon name="chevron-right" size={24} color={colors.grey} />;
}

/** A trailing value in onSurfaceVariant, for rows that show their current setting. */
export function RowValue({ value }: { value: string }) {
  return (
    <Text variant="subhead" className="text-muted-foreground">
      {value}
    </Text>
  );
}

/**
 * A list row with a trailing MD3 switch. Tapping anywhere on the row flips it, as in Android
 * Settings; the switch carries the testID so E2E reads its checked state.
 */
export function SwitchRow({
  icon,
  title,
  supporting,
  value,
  onValueChange,
  testID,
  disabled = false,
}: {
  icon?: string;
  title: string;
  supporting?: string | null;
  value: boolean;
  onValueChange: (value: boolean) => void;
  testID?: string;
  disabled?: boolean;
}) {
  return (
    <ListRow
      icon={icon}
      title={title}
      supporting={supporting}
      disabled={disabled}
      accessibilityRole="switch"
      onPress={() => onValueChange(!value)}
      trailing={
        <Toggle value={value} onValueChange={onValueChange} disabled={disabled} testID={testID} />
      }
    />
  );
}

/** Supporting text under a group of rows, as in Android Settings' section footers. */
export function SectionFooter({ children }: { children: string }) {
  return (
    <Text variant="footnote" className="px-4 pb-2 pt-1 text-muted-foreground">
      {children}
    </Text>
  );
}
