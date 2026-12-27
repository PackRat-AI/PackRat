import { isNumber } from '@packrat/guards';
import { Icon } from 'expo-app/components/Icon';
import { cn } from 'expo-app/lib/cn';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import * as React from 'react';
import { Modal, Pressable, type TextInputInstance, View } from 'react-native';
import type { AlertButtonDef, AlertInputValue, AlertMethods, AlertProps } from './alert.rn';
import { Button } from './button';
import { Text } from './text';
import { TextField } from './text-field';

/**
 * Web `Alert` implementation using React Native `Modal` so imperative alerts do not hit
 * `@radix-ui/react-alert-dialog`'s `React.Children.only` Slot crash on web.
 */
function Alert({
  ref,
  children,
  title: titleProp,
  message: messageProp,
  buttons: buttonsProp,
  prompt: promptProp,
  materialIcon: materialIconProp,
  materialWidth: materialWidthProp,
}: AlertProps & { ref?: React.Ref<AlertMethods> }) {
  const [open, setOpen] = React.useState(false);
  const [{ title, message, buttons, prompt, materialIcon, materialWidth }, setProps] =
    React.useState<AlertProps>({
      title: titleProp,
      message: messageProp,
      buttons: buttonsProp,
      prompt: promptProp,
      materialIcon: materialIconProp,
      materialWidth: materialWidthProp,
    });
  const [text, setText] = React.useState(promptProp?.defaultValue ?? '');
  const [password, setPassword] = React.useState('');
  const { colors } = useColorScheme();
  const passwordRef = React.useRef<TextInputInstance>(null);

  function resetFields(nextPrompt?: AlertProps['prompt']) {
    setText(nextPrompt?.defaultValue ?? '');
    setPassword('');
  }

  function openWith(args: AlertProps) {
    resetFields(args.prompt);
    setProps(args);
    setOpen(true);
  }

  React.useImperativeHandle(ref, () => ({
    show: () => setOpen(true),
    alert: openWith,
    prompt: openWith,
  }));

  function close() {
    resetFields(prompt);
    setOpen(false);
  }

  function resolveValue(): AlertInputValue {
    return prompt?.type === 'login-password' ? { login: text, password } : text;
  }

  function submitDefault() {
    for (const button of buttons) {
      if (!button.style || button.style === 'default') {
        button.onPress?.(resolveValue());
      }
    }
    close();
  }

  return (
    <>
      {children}
      <Modal transparent animationType="fade" visible={open} onRequestClose={close}>
        <Pressable onPress={close} className="flex-1 items-center justify-center bg-black/50 px-3">
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={isNumber(materialWidth) ? { width: materialWidth } : undefined}
            className="min-w-72 max-w-xl rounded-3xl bg-card p-6 pt-7 shadow-xl"
          >
            {!!materialIcon && (
              <View className="items-center pb-4">
                <Icon
                  name={materialIcon.name}
                  color={materialIcon.color ?? colors.foreground}
                  size={27}
                />
              </View>
            )}
            {message ? (
              <>
                <Text variant="title2" className={cn(!!materialIcon && 'text-center', 'pb-4')} wrap>
                  {title}
                </Text>
                <Text variant="subhead" className="pb-4 opacity-90" wrap>
                  {message}
                </Text>
              </>
            ) : (
              <Text
                variant={materialIcon ? 'title2' : 'subhead'}
                className={cn(materialIcon ? 'text-center' : 'opacity-90', 'pb-4')}
                wrap
              >
                {title}
              </Text>
            )}
            {prompt ? (
              <View className="gap-4 pb-8">
                <TextField
                  autoFocus
                  labelClassName="bg-card"
                  keyboardType={prompt.type === 'secure-text' ? 'default' : prompt.keyboardType}
                  label={prompt.type === 'login-password' ? 'Email' : ''}
                  secureTextEntry={prompt.type === 'secure-text'}
                  value={text}
                  onChangeText={setText}
                  onSubmitEditing={() => {
                    if (prompt.type === 'login-password' && passwordRef.current) {
                      passwordRef.current.focus();
                      return;
                    }
                    submitDefault();
                  }}
                  blurOnSubmit={prompt.type !== 'login-password'}
                />
                {prompt.type === 'login-password' && (
                  <TextField
                    ref={passwordRef}
                    labelClassName="bg-card"
                    keyboardType={prompt.keyboardType}
                    defaultValue={prompt.defaultValue}
                    label="Password"
                    secureTextEntry
                    value={password}
                    onChangeText={setPassword}
                    onSubmitEditing={submitDefault}
                  />
                )}
              </View>
            ) : (
              <View className="h-0.5" />
            )}
            <View
              className={cn(
                'flex-row items-center justify-end gap-0.5',
                buttons.length > 2 && 'justify-between',
              )}
            >
              {buttons.map((button, index) => {
                const key = `${button.text}-${index}`;
                const wrapperClassName = cn(
                  buttons.length > 2 && index === 0 && 'flex-1 items-start',
                );
                const handlePress = () => {
                  button.onPress?.(resolveValue());
                  close();
                };
                if (button.style === 'destructive') {
                  return (
                    <View key={key} className={wrapperClassName}>
                      <Button
                        testID={button.testID}
                        accessibilityRole="button"
                        variant="plain"
                        onPress={handlePress}
                      >
                        <Text className="text-destructive">{button.text}</Text>
                      </Button>
                    </View>
                  );
                }
                return (
                  <View key={key} className={wrapperClassName}>
                    <Button
                      testID={button.testID}
                      accessibilityRole="button"
                      variant="plain"
                      label={button.text}
                      onPress={handlePress}
                    />
                  </View>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function AlertAnchor({ ref }: { ref: React.Ref<AlertMethods> }) {
  return <Alert ref={ref} title="" buttons={[]} />;
}

export { Alert, AlertAnchor };
export type { AlertButtonDef, AlertInputValue, AlertMethods, AlertProps };
