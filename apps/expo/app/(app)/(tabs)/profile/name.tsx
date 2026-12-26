import { showAlert } from '@packrat/ui/src/alert-host';
import { Button } from '@packrat/ui/src/button';
import { Form, FormItem, FormSection } from '@packrat/ui/src/form';
import { IosTransparentHeaderOverlapFix } from '@packrat/ui/src/ios-transparent-header-overlap-fix';
import { Text } from '@packrat/ui/src/text';
import { TextField } from '@packrat/ui/src/text-field';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { profileNoticeAtom } from 'expo-app/features/profile/atoms/profileNoticeAtom';
import { useUpdateProfile } from 'expo-app/features/profile/hooks/useUpdateProfile';
import { cn } from 'expo-app/lib/cn';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { router, Stack } from 'expo-router';
import { useSetAtom } from 'jotai';
import * as React from 'react';
import { Platform, View } from 'react-native';

export default function NameScreen() {
  const { t } = useTranslation();
  const user = useUser();
  const { updateProfile, isLoading } = useUpdateProfile();
  const setNotice = useSetAtom(profileNoticeAtom);

  const initialFirst = React.useRef(user?.firstName || '');
  const initialLast = React.useRef(user?.lastName || '');

  const [form, setForm] = React.useState({
    first: initialFirst.current,
    last: initialLast.current,
  });

  function onChangeText(type: 'first' | 'last') {
    return (text: string) => {
      setForm((prev) => ({ ...prev, [type]: text }));
    };
  }

  const trimmedFirst = React.useMemo(() => form.first.trim(), [form.first]);
  const trimmedLast = React.useMemo(() => form.last.trim(), [form.last]);

  const canSave =
    (trimmedFirst !== initialFirst.current.trim() || trimmedLast !== initialLast.current.trim()) &&
    !!trimmedFirst &&
    !!trimmedLast;

  async function handleSave() {
    if (!canSave || isLoading) return;
    const success = await updateProfile({
      firstName: trimmedFirst,
      lastName: trimmedLast,
    });
    if (success) {
      setNotice('nameSaved');
      router.back();
    } else {
      showAlert({ title: t('profile.nameNotSaved'), message: t('profile.tryAgainMessage') });
    }
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('profile.nameScreenTitle'),
          headerTransparent: Platform.OS === 'ios',
          headerBlurEffect: 'systemMaterial',
          headerRight: Platform.select({
            ios: () => (
              <Button
                className="ios:px-0"
                disabled={!canSave || isLoading}
                variant="plain"
                onPress={handleSave}
              >
                <Text className={cn(canSave && 'text-primary')}>{t('common.save')}</Text>
              </Button>
            ),
          }),
        }}
      />

      <IosTransparentHeaderOverlapFix>
        <Form className="gap-5 px-4 pt-8">
          <FormSection materialIconProps={{ name: 'account-outline' }}>
            <FormItem>
              <TextField
                textContentType="givenName"
                testID={testIds.profile.firstNameInput}
                autoFocus
                autoComplete="name-given"
                label={Platform.select({
                  ios: undefined,
                  default: t('profile.firstNameLabel'),
                })}
                leftView={Platform.select({
                  ios: <LeftLabel>{t('profile.firstNameLabel')}</LeftLabel>,
                })}
                placeholder={t('profile.requiredPlaceholder')}
                value={form.first}
                onChangeText={onChangeText('first')}
                submitBehavior="submit"
                enterKeyHint="next"
              />
            </FormItem>
            <FormItem>
              <TextField
                textContentType="familyName"
                testID={testIds.profile.lastNameInput}
                autoComplete="name-family"
                label={Platform.select({
                  ios: undefined,
                  default: t('profile.lastNameLabel'),
                })}
                leftView={Platform.select({
                  ios: <LeftLabel>{t('profile.lastNameLabel')}</LeftLabel>,
                })}
                placeholder={t('profile.requiredPlaceholder')}
                value={form.last}
                onChangeText={onChangeText('last')}
                onSubmitEditing={handleSave}
                enterKeyHint="done"
              />
            </FormItem>
          </FormSection>
          {Platform.OS !== 'ios' && (
            <View className="items-end">
              <Button
                variant="filled"
                testID={testIds.profile.saveBtn}
                disabled={!canSave || isLoading}
                onPress={handleSave}
                label={t('common.save')}
              />
            </View>
          )}
        </Form>
      </IosTransparentHeaderOverlapFix>
    </>
  );
}

function LeftLabel({ children }: { children: string }) {
  return (
    <View className="w-28 justify-center pl-2">
      <Text className="font-medium">{children}</Text>
    </View>
  );
}
