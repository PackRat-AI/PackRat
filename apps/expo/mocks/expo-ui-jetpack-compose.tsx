import type { PropsWithChildren } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';

/** Minimal web stub for @expo/ui/jetpack-compose so Android-only screens do not crash web bundles. */
const NoopContainer = ({ children }: PropsWithChildren<Record<string, unknown>>) => (
  <View>{children}</View>
);

const FilterChipStub = Object.assign(
  ({
    children,
    onClick,
  }: PropsWithChildren<{ onClick?: () => void } & Record<string, unknown>>) => (
    <Pressable onPress={onClick}>{children}</Pressable>
  ),
  { Label: NoopContainer },
);

export const Host = NoopContainer;
export const Box = NoopContainer;
export const Column = NoopContainer;
export const Row = NoopContainer;
export const FlowRow = NoopContainer;
export const LazyRow = NoopContainer;
export const LazyColumn = NoopContainer;
export const Card = NoopContainer;
export const Surface = NoopContainer;
export const AlertDialog = NoopContainer;
export const SingleChoiceSegmentedButtonRow = NoopContainer;
export const SegmentedButton = Object.assign(NoopContainer, { Label: NoopContainer });
export const FilterChip = FilterChipStub;
export const AssistChip = FilterChipStub;
export const InputChip = FilterChipStub;
export const SuggestionChip = FilterChipStub;
export const Button = ({
  children,
  onClick,
}: PropsWithChildren<{ onClick?: () => void } & Record<string, unknown>>) => (
  <Pressable onPress={onClick}>{children}</Pressable>
);
export const TextButton = Button;
export const OutlinedButton = Button;
export const Text = ({ children }: PropsWithChildren<Record<string, unknown>>) => (
  <RNText>{children}</RNText>
);
export const DateRangePickerDialog = () => null;
export const HorizontalDivider = () => null;
export const Spacer = () => null;
export const Icon = () => null;
export const ProgressIndicator = () => null;
export const CircularProgressIndicator = () => null;
export const LinearProgressIndicator = () => null;
export const RadioButton = () => null;
