import type { TranslationFunction } from 'expo-app/lib/i18n/types';

type ChatContext = {
  itemId?: string;
  itemName?: string;
  packId?: string;
  packName?: string;
  contextType: 'item' | 'pack' | 'general';
};

export function generatePromptWithContext({
  userMessage,
  context,
}: {
  userMessage: string;
  context?: ChatContext;
}): string {
  if (!context || context.contextType === 'general') {
    return userMessage;
  }

  if (context.contextType === 'item' && context.itemName) {
    return `[About item: ${context.itemName}] ${userMessage}`;
  }

  if (context.contextType === 'pack') {
    return `[About my pack] ${userMessage}`;
  }

  return userMessage;
}

/** A suggestion chip: the short label shown, and the full question it sends. */
export type ChatSuggestion = { label: string; prompt: string };

/**
 * The chips an empty chat offers, matched to where it was opened: general questions from the app,
 * the five pack questions from a pack, and questions about one item from an item. Text comes from
 * `ai.suggestionChips` in en.json.
 */
export function getContextualSuggestions({
  context,
  t,
}: {
  context?: ChatContext;
  t: TranslationFunction;
}): ChatSuggestion[] {
  if (context?.contextType === 'item' && context.itemName) {
    const item = context.itemName;
    return [
      {
        label: t('ai.suggestionChips.item.about.label', { item }),
        prompt: t('ai.suggestionChips.item.about.prompt', { item }),
      },
      {
        label: t('ai.suggestionChips.item.alternatives.label'),
        prompt: t('ai.suggestionChips.item.alternatives.prompt', { item }),
      },
      {
        label: t('ai.suggestionChips.item.lighter.label'),
        prompt: t('ai.suggestionChips.item.lighter.prompt', { item }),
      },
      {
        label: t('ai.suggestionChips.item.care.label'),
        prompt: t('ai.suggestionChips.item.care.prompt', { item }),
      },
    ];
  }

  if (context?.contextType === 'pack') {
    const pack = context.packName
      ? t('ai.suggestionChips.quotedPack', { name: context.packName })
      : t('ai.suggestionChips.myPack');
    return [
      {
        label: t('ai.suggestionChips.pack.missing.label'),
        prompt: t('ai.suggestionChips.pack.missing.prompt', { pack }),
      },
      {
        label: t('ai.suggestionChips.pack.cutWeight.label'),
        prompt: t('ai.suggestionChips.pack.cutWeight.prompt', { pack }),
      },
      {
        label: t('ai.suggestionChips.pack.heaviest.label'),
        prompt: t('ai.suggestionChips.pack.heaviest.prompt', { pack }),
      },
      {
        label: t('ai.suggestionChips.pack.redundant.label'),
        prompt: t('ai.suggestionChips.pack.redundant.prompt', { pack }),
      },
      {
        label: t('ai.suggestionChips.pack.rainReady.label'),
        prompt: t('ai.suggestionChips.pack.rainReady.prompt', { pack }),
      },
    ];
  }

  return [
    {
      label: t('ai.suggestionChips.general.ultralight.label'),
      prompt: t('ai.suggestionChips.general.ultralight.prompt'),
    },
    {
      label: t('ai.suggestionChips.general.threeDayHike.label'),
      prompt: t('ai.suggestionChips.general.threeDayHike.prompt'),
    },
    {
      label: t('ai.suggestionChips.general.rainPrep.label'),
      prompt: t('ai.suggestionChips.general.rainPrep.prompt'),
    },
    {
      label: t('ai.suggestionChips.general.firstAid.label'),
      prompt: t('ai.suggestionChips.general.firstAid.prompt'),
    },
    {
      label: t('ai.suggestionChips.general.food.label'),
      prompt: t('ai.suggestionChips.general.food.prompt'),
    },
  ];
}

/** The greeting an empty chat opens with, matched to its context. */
export function getContextualGreeting({
  context,
  t,
}: {
  context?: ChatContext;
  t: TranslationFunction;
}): string {
  if (context?.contextType === 'item' && context.itemName) {
    return t('ai.greeting.item', { item: context.itemName });
  }
  if (context?.contextType === 'pack' && context.packName) {
    return t('ai.greeting.pack', { pack: context.packName });
  }
  return t('ai.greeting.general');
}
