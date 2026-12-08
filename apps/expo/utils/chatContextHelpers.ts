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

const GENERAL_SUGGESTIONS: readonly ChatSuggestion[] = Object.freeze([
  {
    label: 'Ultralight tips',
    prompt: 'What are the best ultralight backpacking tips for cutting pack weight?',
  },
  { label: 'Gear for a 3-day hike', prompt: 'What gear should I pack for a 3-day summer hike?' },
  { label: 'Rain prep', prompt: 'How should I prepare my pack for a rainy trip?' },
  { label: 'Essential first aid', prompt: 'What first aid items are must-haves in every pack?' },
  {
    label: 'Food planning',
    prompt: 'How much food should I pack per day for a backpacking trip?',
  },
]);

/**
 * The chips an empty chat offers, matched to where it was opened: general questions from the app,
 * pack questions from a pack, and questions about one item from an item.
 */
export function getContextualSuggestions({
  context,
}: {
  context?: ChatContext;
} = {}): ChatSuggestion[] {
  if (context?.contextType === 'item' && context.itemName) {
    const name = context.itemName;
    return [
      { label: `About ${name}`, prompt: `Tell me more about ${name}.` },
      { label: 'Alternatives', prompt: `What are good alternatives to ${name}?` },
      { label: 'Lighter options', prompt: `How can I carry less weight than my ${name}?` },
      { label: 'Care tips', prompt: `How should I care for and store my ${name}?` },
    ];
  }

  if (context?.contextType === 'pack') {
    const pack = context.packName ? `“${context.packName}”` : 'my pack';
    return [
      {
        label: "What's missing?",
        prompt: `Review ${pack} and tell me what essential gear is missing.`,
      },
      {
        label: 'Cut weight',
        prompt: `How can I reduce the weight of ${pack}? Suggest the biggest wins.`,
      },
      {
        label: 'Heaviest items',
        prompt: `What are the heaviest items in ${pack} and what are lighter alternatives?`,
      },
      { label: 'Redundant gear', prompt: `Is there anything redundant or unnecessary in ${pack}?` },
      { label: 'Rain ready', prompt: `Is ${pack} ready for wet weather? What should I add?` },
    ];
  }

  return [...GENERAL_SUGGESTIONS];
}

export function getContextualGreeting(context?: ChatContext): string {
  if (!context || context.contextType === 'general') {
    return 'Ask me anything about gear, trips or packing.';
  }

  if (context.contextType === 'item' && context.itemName) {
    return `Ask about ${context.itemName}: alternatives, weight savings or how to care for it.`;
  }

  if (context.contextType === 'pack' && context.packName) {
    return `I can see what's in ${context.packName}. Ask about gaps, weight or what to leave behind.`;
  }

  return 'Ask me anything about gear, trips or packing.';
}
