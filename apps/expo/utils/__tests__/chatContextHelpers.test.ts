import { describe, expect, it } from 'vitest';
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

describe('getContextualSuggestions', () => {
  it('offers the general chips when no context is given', () => {
    expect(getContextualSuggestions().map((s) => s.label)).toEqual([
      'Ultralight tips',
      'Gear for a 3-day hike',
      'Rain prep',
      'Essential first aid',
      'Food planning',
    ]);
  });

  it('offers the general chips for a general context', () => {
    expect(getContextualSuggestions({ context: { contextType: 'general' } })).toEqual(
      getContextualSuggestions(),
    );
  });

  it('returns a copy, so callers cannot change the shared list', () => {
    const first = getContextualSuggestions();
    first.pop();
    expect(getContextualSuggestions()).toHaveLength(5);
  });

  it('names the item in every item prompt', () => {
    const suggestions = getContextualSuggestions({
      context: { contextType: 'item', itemName: 'Rain Jacket' },
    });
    expect(suggestions).toHaveLength(4);
    expect(suggestions.every((s) => s.prompt.includes('Rain Jacket'))).toBe(true);
  });

  it('falls back to the general chips for an item context without a name', () => {
    expect(getContextualSuggestions({ context: { contextType: 'item' } })).toEqual(
      getContextualSuggestions(),
    );
  });

  it('offers the five named pack chips, quoting the pack in each prompt', () => {
    const suggestions = getContextualSuggestions({
      context: { contextType: 'pack', packName: 'Weekend' },
    });
    expect(suggestions.map((s) => s.label)).toEqual([
      "What's missing?",
      'Cut weight',
      'Heaviest items',
      'Redundant gear',
      'Rain ready',
    ]);
    expect(suggestions.every((s) => s.prompt.includes('“Weekend”'))).toBe(true);
  });

  it('refers to "my pack" when the pack has no name', () => {
    const suggestions = getContextualSuggestions({ context: { contextType: 'pack' } });
    expect(suggestions[0]?.prompt).toBe(
      'Review my pack and tell me what essential gear is missing.',
    );
  });
});

describe('getContextualGreeting', () => {
  it('returns a general greeting when no context is provided', () => {
    const greeting = getContextualGreeting();
    expect(typeof greeting).toBe('string');
    expect(greeting.length).toBeGreaterThan(0);
  });

  it('returns a general greeting for general context', () => {
    const greeting = getContextualGreeting({ contextType: 'general' });
    expect(typeof greeting).toBe('string');
    expect(greeting.length).toBeGreaterThan(0);
  });

  it('includes the item name in the greeting for item context', () => {
    const greeting = getContextualGreeting({ contextType: 'item', itemName: 'Tent' });
    expect(greeting).toContain('Tent');
  });

  it('returns a pack greeting when pack name is provided', () => {
    const greeting = getContextualGreeting({ contextType: 'pack', packName: 'Weekend Pack' });
    expect(greeting).toContain('Weekend Pack');
  });

  it('returns a fallback greeting for pack context without a pack name', () => {
    const greeting = getContextualGreeting({ contextType: 'pack' });
    expect(typeof greeting).toBe('string');
    expect(greeting.length).toBeGreaterThan(0);
  });
});
