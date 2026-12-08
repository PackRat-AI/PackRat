import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../../lib/i18n/locales/en.json';
import {
  generatePromptWithContext,
  getContextualGreeting,
  getContextualSuggestions,
} from '../chatContextHelpers';

describe('generatePromptWithContext', () => {
  it('returns the raw message when no context is provided', () => {
    expect(generatePromptWithContext({ userMessage: 'Hello' })).toBe('Hello');
  });

  it('returns the raw message for a general context', () => {
    expect(
      generatePromptWithContext({ userMessage: 'Hello', context: { contextType: 'general' } }),
    ).toBe('Hello');
  });

  it('prefixes message with item name for item context', () => {
    const result = generatePromptWithContext({
      userMessage: 'Tell me more',
      context: {
        contextType: 'item',
        itemName: 'Tent',
      },
    });
    expect(result).toBe('[About item: Tent] Tell me more');
  });

  it('returns raw message for item context without an item name', () => {
    const result = generatePromptWithContext({
      userMessage: 'Tell me more',
      context: { contextType: 'item' },
    });
    expect(result).toBe('Tell me more');
  });

  it('prefixes message for pack context', () => {
    const result = generatePromptWithContext({
      userMessage: 'Analyze my pack',
      context: { contextType: 'pack' },
    });
    expect(result).toBe('[About my pack] Analyze my pack');
  });
});

// A real i18next instance over en.json, so these tests check the shipped copy and interpolation.
const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
    showSupportNotice: false,
  });
});
const t = i18n.t.bind(i18n);

describe('getContextualSuggestions', () => {
  it('offers the five general chips when no context is given', () => {
    const suggestions = getContextualSuggestions({ t });
    expect(suggestions.map((s) => s.label)).toEqual([
      'Ultralight tips',
      'Gear for a 3-day hike',
      'Rain prep',
      'Essential first aid',
      'Food planning',
    ]);
    expect(suggestions[1]?.prompt).toBe('What gear should I pack for a 3-day summer hike?');
  });

  it('offers the general chips for a general context', () => {
    expect(getContextualSuggestions({ context: { contextType: 'general' }, t })).toEqual(
      getContextualSuggestions({ t }),
    );
  });

  it('names the item in the first label and every prompt', () => {
    const suggestions = getContextualSuggestions({
      context: { contextType: 'item', itemName: 'Rain Jacket' },
      t,
    });
    expect(suggestions.map((s) => s.label)).toEqual([
      'About Rain Jacket',
      'Alternatives',
      'Lighter options',
      'Care tips',
    ]);
    expect(suggestions.map((s) => s.prompt)).toEqual([
      'Tell me more about Rain Jacket.',
      'What are good alternatives to Rain Jacket?',
      'How can I carry less weight than my Rain Jacket?',
      'How should I care for and store my Rain Jacket?',
    ]);
  });

  it('falls back to the general chips for an item context without a name', () => {
    expect(getContextualSuggestions({ context: { contextType: 'item' }, t })).toEqual(
      getContextualSuggestions({ t }),
    );
  });

  it('offers the five named pack chips, quoting the pack in each prompt', () => {
    const suggestions = getContextualSuggestions({
      context: { contextType: 'pack', packName: 'Weekend' },
      t,
    });
    expect(suggestions.map((s) => s.label)).toEqual([
      "What's missing?",
      'Cut weight',
      'Heaviest items',
      'Redundant gear',
      'Rain ready',
    ]);
    expect(suggestions[4]?.prompt).toBe('Is “Weekend” ready for wet weather? What should I add?');
    expect(suggestions.every((s) => s.prompt.includes('“Weekend”'))).toBe(true);
  });

  it('refers to "my pack" when the pack has no name', () => {
    const suggestions = getContextualSuggestions({ context: { contextType: 'pack' }, t });
    expect(suggestions[0]?.prompt).toBe(
      'Review my pack and tell me what essential gear is missing.',
    );
  });
});

describe('getContextualGreeting', () => {
  it('greets generally with no context', () => {
    expect(getContextualGreeting({ t })).toBe('Ask me anything about gear, trips or packing.');
  });

  it('greets generally for a general context', () => {
    expect(getContextualGreeting({ context: { contextType: 'general' }, t })).toBe(
      'Ask me anything about gear, trips or packing.',
    );
  });

  it('names the item for an item context', () => {
    expect(getContextualGreeting({ context: { contextType: 'item', itemName: 'Tent' }, t })).toBe(
      'Ask about Tent: alternatives, weight savings or how to care for it.',
    );
  });

  it('names the pack for a pack context', () => {
    expect(
      getContextualGreeting({ context: { contextType: 'pack', packName: 'Weekend Pack' }, t }),
    ).toBe("I can see what's in Weekend Pack. Ask about gaps, weight or what to leave behind.");
  });

  it('greets generally for a pack context without a name', () => {
    expect(getContextualGreeting({ context: { contextType: 'pack' }, t })).toBe(
      'Ask me anything about gear, trips or packing.',
    );
  });
});
