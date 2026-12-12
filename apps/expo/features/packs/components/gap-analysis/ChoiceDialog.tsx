import {
  AlertDialog,
  Column as JCColumn,
  RadioButton as JCRadioButton,
  Row as JCRow,
  Text as JCText,
  TextButton as JCTextButton,
} from '@expo/ui/jetpack-compose';
import {
  fillMaxWidth,
  height,
  selectable,
  selectableGroup,
  testID as testIDModifier,
} from '@expo/ui/jetpack-compose/modifiers';
import { ThemedHost as JCHost } from '@packrat/ui/src/themed-host';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

/**
 * MD3 simple dialog with a radio list: tapping an option applies it and closes, so a single
 * choice costs one tap. Cancel leaves the current value alone.
 */
export function ChoiceDialog<T extends string>({
  visible,
  title,
  options,
  value,
  onSelect,
  onDismiss,
}: {
  visible: boolean;
  title: string;
  options: readonly ChoiceOption<T>[];
  value: T;
  onSelect: (value: T) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  if (!visible) return null;

  return (
    <JCHost matchContents>
      <AlertDialog onDismissRequest={onDismiss}>
        <AlertDialog.Title>
          <JCText>{title}</JCText>
        </AlertDialog.Title>
        <AlertDialog.Text>
          <JCColumn modifiers={[selectableGroup()]}>
            {options.map((option) => (
              <JCRow
                key={option.value}
                verticalAlignment="center"
                horizontalArrangement={{ spacedBy: 12 }}
                modifiers={[
                  fillMaxWidth(),
                  height(48),
                  selectable(value === option.value, () => onSelect(option.value), 'radioButton'),
                  testIDModifier(testIds.gapAnalysis.option(option.value)),
                ]}
              >
                <JCRadioButton selected={value === option.value} />
                <JCText>{option.label}</JCText>
              </JCRow>
            ))}
          </JCColumn>
        </AlertDialog.Text>
        <AlertDialog.DismissButton>
          <JCTextButton onClick={onDismiss}>
            <JCText>{t('gapAnalysis.cancel')}</JCText>
          </JCTextButton>
        </AlertDialog.DismissButton>
      </AlertDialog>
    </JCHost>
  );
}
