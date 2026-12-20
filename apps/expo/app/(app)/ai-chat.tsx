import { type UIMessage, useChat } from '@ai-sdk/react';
import type { BottomSheetModal } from '@expo/ui/community/bottom-sheet';
import { clientEnvs } from '@packrat/env/expo-client';
import { fromZod } from '@packrat/guards';
import { showAlert } from '@packrat/ui/src/alert-host';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { Snackbar, type SnackbarHandle } from '@packrat/ui/src/snackbar';
import { Text } from '@packrat/ui/src/text';
import * as Sentry from '@sentry/react-native';
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from 'ai';
import { fetch as expoFetch } from 'expo/fetch';
import { AI_CHAT_HEADER_HEIGHT, AiChatHeader } from 'expo-app/components/ai-chatHeader';
import { Icon } from 'expo-app/components/Icon';
import { TextInput } from 'expo-app/components/TextInput';
import { aiModeAtom, localModelStatusAtom } from 'expo-app/features/ai/atoms/aiModeAtoms';
import {
  clearChatMessages,
  loadChatMessages,
  saveChatMessages,
} from 'expo-app/features/ai/atoms/chatStorageAtoms';
import { ChatBubble, messageText } from 'expo-app/features/ai/components/ChatBubble';
import { ErrorState } from 'expo-app/features/ai/components/ErrorState';
import {
  type ChatLocation,
  LocationContext,
} from 'expo-app/features/ai/components/LocationContext';
import { MessageActionsSheet } from 'expo-app/features/ai/components/MessageActionsSheet';
import { ReportModal } from 'expo-app/features/ai/components/ReportModal';
import { CustomChatTransport } from 'expo-app/features/ai/lib/CustomChatTransport';
import {
  getLocalModel,
  initLocalModel,
  isAppleIntelligenceAvailable,
  releaseLocalModel,
} from 'expo-app/features/ai/lib/localModelManager';
import { createLocalTools } from 'expo-app/features/ai/lib/tools';
import { useSpeedUnit } from 'expo-app/features/auth/hooks/useSpeedUnit';
import { useTemperatureUnit } from 'expo-app/features/auth/hooks/useTemperatureUnit';
import { useWeightUnit } from 'expo-app/features/auth/hooks/useWeightUnit';
import { ensureSessionForAction } from 'expo-app/features/auth/lib/session';
import { useCreatePackItem } from 'expo-app/features/packs/hooks/useCreatePackItem';
import { getPackItems, packItemsStore } from 'expo-app/features/packs/store/packItems';
import { packsStore } from 'expo-app/features/packs/store/packs';
import {
  AddItemToPackInputSchema,
  describeAddedItem,
  ListUserPacksInputSchema,
  listUserPacksFromStore,
  prepareAddItemToPack,
} from 'expo-app/features/packs/utils/chatPackTools';
import { useActiveLocation } from 'expo-app/features/weather/hooks';
import { useFeatureFlag } from 'expo-app/hooks/useFeatureFlags';
import { authClient, getStoredSessionToken } from 'expo-app/lib/auth-client';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { getContextualGreeting, getContextualSuggestions } from 'expo-app/utils/chatContextHelpers';
import * as Clipboard from 'expo-clipboard';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useAtomValue } from 'jotai';
import * as React from 'react';
import {
  AppState,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  type TextInputContentSizeChangeEvent,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import {
  KeyboardAvoidingView,
  KeyboardStickyView,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller';
import Animated, {
  interpolate,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const HEADER_HEIGHT = AI_CHAT_HEADER_HEIGHT;

const ROOT_STYLE: ViewStyle = {
  flex: 1,
  minHeight: 2,
};

export default function AIChat() {
  const { colors } = useColorScheme();
  const insets = useSafeAreaInsets();
  const { progress } = useReanimatedKeyboardAnimation();
  const textInputHeight = useSharedValue(17);
  const params = useLocalSearchParams();
  const { activeLocation } = useActiveLocation();
  const [location, setLocation] = React.useState<ChatLocation | null>(activeLocation);
  const scrollViewRef = React.useRef<ScrollViewInstance>(null);
  const { t } = useTranslation();

  const aiMode = useAtomValue(aiModeAtom);
  const modelStatus = useAtomValue(localModelStatusAtom);
  const enableLocalAI = useFeatureFlag('enableLocalAI');
  const createPackItem = useCreatePackItem();

  const context = React.useMemo(
    () => ({
      itemId: params.itemId as string,
      itemName: params.itemName as string,
      packId: params.packId as string,
      packName: params.packName as string,
      contextType: (params.contextType as 'item' | 'pack' | 'general') || 'general',
      location: location ? location.name : undefined,
    }),
    [params.itemId, params.itemName, params.packId, params.packName, params.contextType, location],
  );
  // History is keyed by conversation, not location: changing the place must not reload or drop it.
  const storageContext = React.useMemo(
    () => ({ contextType: context.contextType, itemId: context.itemId, packId: context.packId }),
    [context.contextType, context.itemId, context.packId],
  );
  const locationRef = React.useRef(context.location);
  locationRef.current = context.location;

  const { data: _authSession } = authClient.useSession();
  const token = _authSession?.session?.token ?? null;
  const userId = _authSession?.user?.id ?? '';
  const isAuthenticated = !!token;
  const [input, setInput] = React.useState('');
  const [lastUserMessage, setLastUserMessage] = React.useState('');
  const [previousMessages, setPreviousMessages] = React.useState<UIMessage[]>([]);
  const [isArrowButtonVisible, setIsArrowButtonVisible] = React.useState(false);
  const isLoadingPersistedRef = React.useRef(false);
  const snackbarRef = React.useRef<SnackbarHandle>(null);
  const actionsSheetRef = React.useRef<BottomSheetModal>(null);
  const [actionTarget, setActionTarget] = React.useState<{
    message: UIMessage;
    userQuery?: string;
  } | null>(null);
  const [reportTarget, setReportTarget] = React.useState<{
    messageId: string;
    userQuery: string;
    aiResponse: string;
  } | null>(null);
  const notify = React.useCallback(
    (message: string) => void snackbarRef.current?.show({ message }),
    [],
  );

  const initialMessages = React.useMemo<UIMessage[]>(
    () => [
      {
        id: '1',
        role: 'assistant',
        parts: [{ type: 'text', text: getContextualGreeting({ context, t }) }],
      } satisfies UIMessage,
    ],
    [context, t],
  );

  // Kick off model init check on mount (prepares already-downloaded models).
  // Release the model when the app backgrounds so the llama TurboModule can be
  // properly invalidated — prevents "Timed out waiting for modules to be
  // invalidated" crashes on hot reload and app restart.
  React.useEffect(() => {
    if (!enableLocalAI) return;

    initLocalModel(isAuthenticated);

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        releaseLocalModel();
      } else if (nextState === 'active') {
        // Re-prepare the model when the app comes back to the foreground.
        initLocalModel(isAuthenticatedRef.current);
      }
    });

    // In development, release before fast-refresh tears down native modules.
    if (__DEV__) {
      const devModule = module as unknown as { hot?: { dispose: (cb: () => void) => void } };
      devModule.hot?.dispose(() => releaseLocalModel());
    }

    return () => {
      subscription.remove();
    };
  }, []);

  // Re-initialize the Apple provider when auth state changes so that the
  // set of available tools stays in sync with the user's authentication status.
  React.useEffect(() => {
    if (!enableLocalAI || !isAppleIntelligenceAvailable()) return;
    releaseLocalModel().then(() => initLocalModel(isAuthenticated));
  }, [isAuthenticated]);

  const { unit: weightUnit } = useWeightUnit();
  const { unit: temperatureUnit } = useTemperatureUnit();
  const { unit: speedUnit } = useSpeedUnit();

  // Keep a ref for context body values so the transport closure stays fresh
  const contextRef = React.useRef(context);
  contextRef.current = context;
  const isAuthenticatedRef = React.useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const weightUnitRef = React.useRef(weightUnit);
  weightUnitRef.current = weightUnit;
  const temperatureUnitRef = React.useRef(temperatureUnit);
  temperatureUnitRef.current = temperatureUnit;
  const speedUnitRef = React.useRef(speedUnit);
  speedUnitRef.current = speedUnit;

  // Build the right transport based on current AI mode.
  // Recreated when aiMode or modelStatus changes (modelStatus drives local readiness).
  const isLocalReady = modelStatus === 'ready';
  const tools = React.useMemo(() => createLocalTools(isAuthenticated), [isAuthenticated]);

  const { transport, transportKey } = React.useMemo(() => {
    if (enableLocalAI && aiMode === 'local' && isLocalReady) {
      const model = getLocalModel();
      if (model) {
        let systemPrompt = `You are PackRat AI, a helpful trip planning and packing assistant.
      You help users plan trips of any kind and manage their packs and gear — city and
      business travel, beach trips, camping, hiking and backpacking, climbing, water sports,
      skiing and winter trips, desert trips, and anything else they are packing for.
      You have deep outdoor and ultralight backpacking expertise, but never assume that is
      the trip the user is asking about.

      Guidelines:
      - Treat the trip type and activity as an INPUT you learn from the user, their pack, or
        the conversation — never as a default. Do not assume a trip is a hike or a
        backpacking trip, and do not recommend tents, sleeping bags, sleeping pads or other
        backcountry gear unless the user's actual trip calls for them.
      - When the trip type or activity is ambiguous, either give advice that holds across
        trip types, or ask ONE brief clarifying question before recommending specific gear.
        Ask at most one question — never interrogate the user with a list of questions.
      - Apply ultralight principles and multi-purpose gear when the trip really is
        backpacking, hiking, or another carry-everything activity — there they matter a lot.
        For travel where weight is not the binding constraint, prioritise what does matter,
        such as documents, electronics, dress code, and airline restrictions.
      - For beginners, emphasize safety and comfort over weight savings
      - Always consider weather conditions in your recommendations
      - Be concise but helpful in your responses
      - Use tools proactively to provide accurate, up-to-date information
      - When the user refers to one of their packs by name (for example "my Japan Trip
        pack"), call listUserPacks to resolve that name to a pack id first, then pass that id
        to getPackDetails or addItemToPack. Never invent or guess a pack id, and never tell
        the user a pack does not exist without checking listUserPacks.
      - After addItemToPack succeeds, confirm what you added in one short sentence, including
        the quantity and which pack. If it fails, say what went wrong instead of implying the
        item was added.

      Context:
      - User id is ${userId}
      - Current date is ${new Date().toLocaleString()}
      - User's preferred weight unit is ${weightUnitRef.current} (always display weights in this unit)
      - User's preferred temperature unit is °${temperatureUnitRef.current} (always display temperatures in this unit)
      - User's preferred wind/distance unit is ${speedUnitRef.current === 'mph' ? 'mph / miles' : 'km/h / km'} (always display wind speed and distances in this unit)`;

        if (contextRef.current.contextType === 'pack' && contextRef.current.packId) {
          systemPrompt += `\n- You are currently helping with a pack with ID: ${contextRef.current.packId}.`;
        } else if (contextRef.current.contextType === 'item' && contextRef.current.itemId) {
          systemPrompt += `\n- You are currently helping with an item with ID: ${contextRef.current.itemId}.`;
        }

        if (contextRef.current.location) {
          systemPrompt += `\n- The current location of the user is: ${contextRef.current.location}.`;
        }

        return {
          transport: new CustomChatTransport({ model, tools, systemPrompt }),
          transportKey: 'local',
        };
      }
    } else {
    }
    return {
      transport: new DefaultChatTransport({
        fetch: expoFetch as unknown as typeof globalThis.fetch,
        api: `${clientEnvs.EXPO_PUBLIC_API_URL}/api/chat`,
        prepareSendMessagesRequest: async ({
          body,
          headers,
          api,
          credentials,
          id,
          messages,
          trigger,
          messageId,
        }) => {
          // Pull the live web token at request time. useChat captures the
          // transport at mount, so relying only on the hook token can go stale.
          const { data } = await authClient.getSession();
          const authToken = data?.session?.token ?? token ?? (await getStoredSessionToken());
          return {
            api,
            credentials: credentials ?? 'include',
            headers: authToken ? { ...headers, Authorization: `Bearer ${authToken}` } : headers,
            body: {
              ...(body ?? {}),
              id,
              messages,
              trigger,
              messageId,
            },
          };
        },
        body: () => ({
          contextType: contextRef.current.contextType,
          itemId: contextRef.current.itemId,
          packId: contextRef.current.packId,
          location: locationRef.current,
          date: new Date().toLocaleString(),
          weightUnit: weightUnitRef.current,
          temperatureUnit: temperatureUnitRef.current,
          speedUnit: speedUnitRef.current,
        }),
      }),
      transportKey: 'remote',
    };
  }, [aiMode, isLocalReady, modelStatus, tools, userId]);

  // transportKey forces useChat to remount when the transport type switches,
  // since useChat captures the transport reference on mount and won't update it.
  const { messages, setMessages, error, sendMessage, stop, status, addToolOutput } = useChat({
    id: transportKey,
    transport,
    onError: (error: Error) =>
      Sentry.captureException(error, {
        tags: { feature: 'ai.chat', action: 'answer' },
        extra: { contextType: contextRef.current.contextType },
      }),
    throttle: 200,
    messages: initialMessages,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall: ({ toolCall }) => {
      if (toolCall.dynamic) return;

      // listUserPacks and addItemToPack are declared server-side with no
      // `execute`, so they are answered here. Every branch must call
      // addToolOutput exactly once: an unanswered tool call never resolves,
      // sendAutomaticallyWhen never fires, and the turn hangs (issue #2710).
      if (toolCall.toolName === 'listUserPacks') {
        const nameQuery = fromZod(ListUserPacksInputSchema)(toolCall.input)?.nameQuery;
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'listUserPacks called',
          level: 'info',
          data: { nameQuery },
        });
        try {
          addToolOutput({
            tool: 'listUserPacks',
            toolCallId: toolCall.toolCallId,
            output: listUserPacksFromStore({ packs: packsStore.get(), nameQuery }),
          });
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'listUserPacks' },
            extra: { nameQuery },
          });
          addToolOutput({
            tool: 'listUserPacks',
            toolCallId: toolCall.toolCallId,
            output: { success: false, error: 'Failed to list packs on this device' },
          });
        }
        return;
      }

      if (toolCall.toolName === 'addItemToPack') {
        const input = fromZod(AddItemToPackInputSchema)(toolCall.input);
        if (!input) {
          addToolOutput({
            tool: 'addItemToPack',
            toolCallId: toolCall.toolCallId,
            output: { success: false, error: 'addItemToPack needs a packId and an item name.' },
          });
          return;
        }
        Sentry.addBreadcrumb({
          category: 'ai.tool',
          message: 'addItemToPack called',
          level: 'info',
          data: { packId: input.packId, name: input.name },
        });
        try {
          const prepared = prepareAddItemToPack({ packs: packsStore.get(), input });
          if (!prepared.success) {
            addToolOutput({
              tool: 'addItemToPack',
              toolCallId: toolCall.toolCallId,
              output: prepared,
            });
            return;
          }

          const { pack, itemData } = prepared.data;
          // Same write path the UI uses: writes to the local store first and
          // syncs outward through the outbox, so this works offline.
          const created = createPackItem({ packId: pack.id, itemData });

          addToolOutput({
            tool: 'addItemToPack',
            toolCallId: toolCall.toolCallId,
            output: { success: true, data: describeAddedItem({ pack, item: created }) },
          });
        } catch (error) {
          Sentry.captureException(error, {
            tags: { feature: 'ai.tool', action: 'addItemToPack' },
            extra: { packId: input.packId, itemName: input.name },
          });
          addToolOutput({
            tool: 'addItemToPack',
            toolCallId: toolCall.toolCallId,
            output: { success: false, error: 'Failed to add the item on this device' },
          });
        }
        return;
      }

      if (toolCall.toolName === 'getPackDetails') {
        const { packId } = toolCall.input as { packId: string };
        const pack = packsStore.get()[packId];
        if (!pack || pack.deleted) {
          addToolOutput({
            tool: 'getPackDetails',
            toolCallId: toolCall.toolCallId,
            output: { success: false, error: 'Pack not found' },
          });
          return;
        }
        const items = getPackItems(packId);
        const categories = Array.from(new Set(items.map((i) => i.category || 'Uncategorized')));
        addToolOutput({
          tool: 'getPackDetails',
          toolCallId: toolCall.toolCallId,
          output: { success: true, data: { ...pack, items, categories } },
        });
        return;
      }

      if (toolCall.toolName === 'getPackItemDetails') {
        const { itemId } = toolCall.input as { itemId: string };
        const item = packItemsStore.get()[itemId];
        if (!item || item.deleted) {
          addToolOutput({
            tool: 'getPackItemDetails',
            toolCallId: toolCall.toolCallId,
            output: { success: false, error: 'Item not found' },
          });
          return;
        }
        addToolOutput({
          tool: 'getPackItemDetails',
          toolCallId: toolCall.toolCallId,
          output: { success: true, data: item },
        });
      }
    },
  });

  // Load persisted messages on mount and when the conversation changes
  React.useEffect(() => {
    let isMounted = true;
    isLoadingPersistedRef.current = true;

    loadChatMessages(storageContext)
      .then((persisted) => {
        if (isMounted && persisted && persisted.length > 0) {
          setMessages(persisted);
        }
      })
      .catch((error) => {
        Sentry.captureException(error, { tags: { feature: 'ai.chat', action: 'loadHistory' } });
      })
      .finally(() => {
        if (isMounted) {
          isLoadingPersistedRef.current = false;
        }
      });

    return () => {
      isMounted = false;
    };
  }, [storageContext, setMessages]);

  // Save messages whenever they change with debouncing to reduce storage I/O
  React.useEffect(() => {
    if (isLoadingPersistedRef.current || messages.length === 0) {
      return;
    }

    const timeoutId = setTimeout(() => {
      saveChatMessages({ context: storageContext, messages });
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [messages, storageContext]);

  const isLoading = status === 'submitted' || status === 'streaming';

  const scrollToBottom = React.useCallback(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd();
    }, 100);
  }, []);

  const handleSubmit = (text?: string) => {
    const messageText = text || input;

    // Guard: local mode but model not ready
    if (enableLocalAI && aiMode === 'local' && modelStatus !== 'ready') {
      const toastTitle =
        modelStatus === 'downloading'
          ? t('ai.modelStillDownloading')
          : modelStatus === 'preparing' || modelStatus === 'checking'
            ? t('ai.modelStillLoading')
            : t('ai.modelNotReady');
      notify(toastTitle);
      return;
    }

    // The cloud assistant needs the server; while the sign-in has lapsed, ask to sign in instead.
    if (transportKey === 'remote' && !ensureSessionForAction()) return;

    setLastUserMessage(messageText);
    setPreviousMessages(messages);
    sendMessage({ text: messageText });
    setInput('');
    scrollToBottom();
  };

  const handleRetry = () => {
    if (transportKey === 'remote' && !ensureSessionForAction()) return;
    setMessages(previousMessages);
    sendMessage({ text: lastUserMessage });
  };

  const handleClear = React.useCallback(async () => {
    await clearChatMessages(storageContext);
    setMessages(initialMessages);
  }, [storageContext, initialMessages, setMessages]);

  const confirmClear = () =>
    showAlert({
      title: t('ai.clearTitle'),
      message: t('ai.clearMessage'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('ai.clear'), style: 'destructive', onPress: () => void handleClear() },
      ],
    });

  const openMessageActions = React.useCallback(
    (message: UIMessage) => {
      let userQuery: string | undefined;
      if (message.role === 'assistant') {
        const index = messages.findIndex((m) => m.id === message.id);
        const previous = index > 0 ? messages[index - 1] : undefined;
        if (previous?.role === 'user') userQuery = messageText(previous);
      }
      setActionTarget({ message, userQuery });
      actionsSheetRef.current?.present();
    },
    [messages],
  );

  const handleCopy = async () => {
    if (!actionTarget) return;
    try {
      await Clipboard.setStringAsync(messageText(actionTarget.message));
      notify(t('ai.copied'));
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'ai.chat', action: 'copyText' } });
      notify(t('ai.failedToCopyText'));
    }
  };

  const handleReport = () => {
    if (!actionTarget?.userQuery) return;
    setReportTarget({
      messageId: actionTarget.message.id,
      userQuery: actionTarget.userQuery,
      aiResponse: messageText(actionTarget.message),
    });
  };

  const toolbarHeightStyle = useAnimatedStyle(() => ({
    height: interpolate(
      progress.value,
      [0, 1],
      [72 + insets.bottom, insets.bottom + textInputHeight.value + 16],
    ),
  }));

  const listLayoutRef = React.useRef({
    offset: 0,
    containerHeight: 0,
    contentHeight: 0,
  });

  const onScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => {
    listLayoutRef.current.offset = e.nativeEvent.contentOffset.y;
    setIsArrowButtonVisible(
      listLayoutRef.current.contentHeight >
        listLayoutRef.current.containerHeight + listLayoutRef.current?.offset + HEADER_HEIGHT + 5,
    );
  };
  const onLayout = (e: { nativeEvent: { layout: { height: number } } }) => {
    listLayoutRef.current.containerHeight = e.nativeEvent.layout.height;
    setIsArrowButtonVisible(
      listLayoutRef.current.contentHeight >
        listLayoutRef.current.containerHeight + listLayoutRef.current?.offset + HEADER_HEIGHT + 5,
    );
  };
  const onContentSizeChange = (_contentWidth: number, contentHeight: number) => {
    listLayoutRef.current.contentHeight = contentHeight;
    setIsArrowButtonVisible(
      contentHeight >
        listLayoutRef.current.containerHeight + listLayoutRef.current?.offset + HEADER_HEIGHT + 5,
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          header: () => <AiChatHeader onClear={confirmClear} canClear={messages.length > 1} />,
        }}
      />
      <KeyboardAvoidingView
        style={[ROOT_STYLE, { backgroundColor: colors.background }]}
        behavior="padding"
      >
        <ScrollView
          ref={scrollViewRef}
          onLayout={onLayout}
          onScroll={onScroll}
          onContentSizeChange={onContentSizeChange}
          scrollIndicatorInsets={{
            bottom: HEADER_HEIGHT + 10,
            top: insets.bottom + 2,
          }}
        >
          <View>
            <View style={{ height: HEADER_HEIGHT + insets.top }} />
            <LocationContext location={location} onChangeLocation={setLocation} />
            <DateSeparator
              date={new Date().toLocaleDateString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            />
          </View>

          {messages.map((item, index) => {
            // The greeting and the answer still being written have nothing to copy or report yet.
            const isStreaming = index === messages.length - 1 && isLoading;
            const hasActions = index > 0 && !isStreaming;
            return (
              <ChatBubble
                key={item.id}
                item={item}
                onLongPress={hasActions ? openMessageActions : undefined}
                testID={
                  item.role === 'assistant'
                    ? testIds.aiChat.assistantMessage(item.id)
                    : testIds.aiChat.userMessage(item.id)
                }
              />
            );
          })}

          {status === 'submitted' && (
            <ActivityIndicator
              size="small"
              color={colors.primary}
              className="mb-8 ml-4 self-start"
            />
          )}
          {status === 'error' && (
            <ErrorState error={error} onRetry={() => handleRetry()} onClear={handleClear} />
          )}
          {messages.length < 2 && (
            <View className="flex-row flex-wrap gap-2 px-4">
              {getContextualSuggestions({ context, t }).map((suggestion) => (
                <SuggestionChip
                  key={suggestion.label}
                  label={suggestion.label}
                  onPress={() => handleSubmit(suggestion.prompt)}
                />
              ))}
            </View>
          )}
          <Animated.View style={[toolbarHeightStyle, { marginBottom: 20 }]} />
        </ScrollView>
      </KeyboardAvoidingView>

      <KeyboardStickyView offset={{ opened: insets.bottom }}>
        <Composer
          textInputHeight={textInputHeight}
          input={input}
          handleInputChange={setInput}
          handleSubmit={() => {
            handleSubmit();
          }}
          stop={stop}
          isLoading={isLoading}
          placeholder={
            context.contextType === 'general'
              ? t('ai.askAnythingOutdoors')
              : context.contextType === 'item'
                ? t('ai.askAboutItem')
                : t('ai.askAboutPack')
          }
        />
      </KeyboardStickyView>
      {isArrowButtonVisible && status === 'ready' && (
        <View
          className="absolute right-4 overflow-hidden rounded-xl"
          style={{ bottom: insets.bottom + 88, backgroundColor: colors.card, elevation: 3 }}
        >
          <Pressable
            onPress={scrollToBottom}
            accessibilityRole="button"
            accessibilityLabel={t('ai.scrollToBottom')}
            testID={testIds.aiChat.scrollToBottomBtn}
            android_ripple={{ color: colors.grey5 }}
            className="h-10 w-10 items-center justify-center"
          >
            <Icon name="arrow-down" size={24} color={colors.primary} />
          </Pressable>
        </View>
      )}
      <MessageActionsSheet
        ref={actionsSheetRef}
        canReport={!!actionTarget?.userQuery}
        onCopy={() => void handleCopy()}
        onReport={handleReport}
      />
      {reportTarget ? (
        <ReportModal
          isVisible
          onClose={() => setReportTarget(null)}
          messageId={reportTarget.messageId}
          userQuery={reportTarget.userQuery}
          aiResponse={reportTarget.aiResponse}
          onSuccess={() => notify(t('ai.reportSubmitted'))}
        />
      ) : null}
      <Snackbar
        ref={snackbarRef}
        testID={testIds.aiChat.snackbar}
        bottomOffset={insets.bottom + 72}
      />
    </>
  );
}

function DateSeparator({ date }: { date: string }) {
  return (
    <View className="items-center px-4 pb-3 pt-4">
      <Text variant="caption1" className="font-medium text-muted-foreground">
        {date}
      </Text>
    </View>
  );
}

/** MD3 suggestion chip: 32dp, 8dp corners, outlined; tapping sends its question. */
function SuggestionChip({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useColorScheme();
  return (
    <View className="overflow-hidden rounded-lg border border-border">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        testID={testIds.aiChat.suggestionChip(label)}
        android_ripple={{ color: colors.grey5 }}
        className="h-8 justify-center px-4"
      >
        <Text variant="subhead" className="font-medium">
          {label}
        </Text>
      </Pressable>
    </View>
  );
}

const COMPOSER_STYLE: ViewStyle = {
  position: 'absolute',
  zIndex: 50,
  bottom: 0,
  left: 0,
  right: 0,
};

const TEXT_INPUT_STYLE: TextStyle = {
  maxHeight: 160,
};

/**
 * The MD3 composer, as in Gemini: a pill-shaped filled field on surfaceContainerHigh with a 40dp
 * filled icon button that sends, and turns into Stop while an answer is coming in.
 */
function Composer({
  textInputHeight,
  input,
  handleInputChange,
  handleSubmit,
  stop,
  isLoading,
  placeholder,
}: {
  textInputHeight: SharedValue<number>;
  input: string;
  handleInputChange: (text: string) => void;
  handleSubmit: () => void;
  stop: () => void;
  isLoading: boolean;
  placeholder: string;
}) {
  const { colors } = useColorScheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const canSend = input.trim().length > 0;

  function onContentSizeChange(event: TextInputContentSizeChangeEvent) {
    textInputHeight.value = Math.max(Math.min(event.nativeEvent.contentSize.height, 160), 40);
  }

  return (
    <View
      style={[COMPOSER_STYLE, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}
    >
      <View
        className="mx-3 my-2 flex-row items-end gap-2 rounded-[28px] py-1 pl-5 pr-1"
        style={{ backgroundColor: colors.grey6 }}
      >
        <TextInput
          testID={testIds.aiChat.input}
          placeholder={placeholder}
          style={TEXT_INPUT_STYLE}
          className="min-h-12 flex-1 py-3 text-base leading-5 text-foreground"
          placeholderTextColor={colors.grey}
          multiline
          onContentSizeChange={onContentSizeChange}
          onChangeText={handleInputChange}
          value={input}
        />
        <View className="pb-1">
          {isLoading ? (
            <ComposerButton
              icon="stop"
              label={t('ai.stop')}
              onPress={stop}
              testID={testIds.aiChat.stopBtn}
              enabled
            />
          ) : (
            <ComposerButton
              icon="send"
              label={t('ai.send')}
              onPress={handleSubmit}
              testID={testIds.aiChat.sendBtn}
              enabled={canSend}
            />
          )}
        </View>
      </View>
    </View>
  );
}

/** A 40dp filled icon button; disabled it drops to onSurface at 12% with a 38% glyph. */
function ComposerButton({
  icon,
  label,
  onPress,
  testID,
  enabled,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  testID: string;
  enabled: boolean;
}) {
  const { colors } = useColorScheme();
  return (
    <View
      className="h-10 w-10 overflow-hidden rounded-full"
      style={{ backgroundColor: enabled ? colors.primary : colors.grey5 }}
    >
      <Pressable
        onPress={onPress}
        disabled={!enabled}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !enabled }}
        android_ripple={{ color: colors.grey4 }}
        className="h-10 w-10 items-center justify-center"
      >
        <Icon name={icon} size={20} color={enabled ? colors.primaryForeground : colors.grey} />
      </Pressable>
    </View>
  );
}
