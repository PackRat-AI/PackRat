/**
 * Local (on-device) chat through the AI SDK: CustomChatTransport drives
 * streamText over LlamaToolsWrapper, a LanguageModelV2 that the SDK adapts to
 * its current spec. A stand-in llama context replaces llama.rn, so this covers
 * everything between the chat UI and the native completion call.
 */
import type { UIMessage } from '@ai-sdk/react';
import { tool, type UIMessageChunk } from 'ai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CustomChatTransport } from '../CustomChatTransport';
import { asLanguageModel, type LlamaModelLike, LlamaToolsWrapper } from '../llamaToolsWrapper';

type CompletionFn = NonNullable<ReturnType<LlamaModelLike['getContext']>>['completion'];
type CompletionParams = Parameters<CompletionFn>[0];
type CompletionResult = Awaited<ReturnType<CompletionFn>>;

function fakeModel(results: CompletionResult[]) {
  const completion = vi.fn(async (_params: CompletionParams) => {
    const next = results.shift();
    if (!next) throw new Error('unexpected extra completion call');
    return next;
  });
  const model: LlamaModelLike = { modelId: 'test-llama', getContext: () => ({ completion }) };
  return { model: asLanguageModel(new LlamaToolsWrapper(model)), completion };
}

const userMessage = (text: string): UIMessage => ({
  id: 'u1',
  role: 'user',
  parts: [{ type: 'text', text }],
});

async function send(transport: CustomChatTransport, text: string): Promise<UIMessageChunk[]> {
  const stream = await transport.sendMessages({
    chatId: 'c1',
    messages: [userMessage(text)],
    abortSignal: undefined,
    trigger: 'submit-message',
    messageId: undefined,
  });
  const chunks: UIMessageChunk[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return chunks;
}

const textOf = (chunks: UIMessageChunk[]) =>
  chunks.map((c) => (c.type === 'text-delta' ? c.delta : '')).join('');

describe('local chat on the AI SDK', () => {
  it('streams a plain answer and passes the system prompt and user text to llama', async () => {
    const { model, completion } = fakeModel([
      { content: 'Bring a 20°F quilt.', timings: { prompt_n: 12, predicted_n: 6 } },
    ]);
    const transport = new CustomChatTransport({ model, systemPrompt: 'You are PackRat.' });

    const chunks = await send(transport, 'What sleeping bag for a cold night?');

    expect(textOf(chunks)).toBe('Bring a 20°F quilt.');
    expect(chunks.at(-1)).toMatchObject({ type: 'finish' });
    expect(completion).toHaveBeenCalledTimes(1);
    expect(completion.mock.calls[0]?.[0]).toMatchObject({
      messages: [
        { role: 'system', content: 'You are PackRat.' },
        { role: 'user', content: 'What sleeping bag for a cold night?' },
      ],
    });
  });

  it('runs an on-device tool call, feeds the result back, and streams the follow-up answer', async () => {
    const { model, completion } = fakeModel([
      {
        tool_calls: [
          {
            id: 'call_1',
            function: { name: 'getPackDetails', arguments: '{"packId":"p1"}' },
          },
        ],
      },
      { content: 'Your Enchantments Overnighter weighs 7.53 lb.' },
    ]);
    const execute = vi.fn(async ({ packId }: { packId: string }) => ({
      id: packId,
      name: 'Enchantments Overnighter',
      totalWeight: '7.53 lb',
    }));
    const tools = {
      getPackDetails: tool({
        description: 'Get a pack',
        inputSchema: z.object({ packId: z.string() }),
        execute,
      }),
    };
    const transport = new CustomChatTransport({ model, tools });

    const chunks = await send(transport, 'What does my pack weigh?');

    expect(execute).toHaveBeenCalledWith({ packId: 'p1' }, expect.anything());
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: 'tool-input-available',
        toolCallId: 'call_1',
        toolName: 'getPackDetails',
        input: { packId: 'p1' },
      }),
    );
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: 'tool-output-available',
        toolCallId: 'call_1',
        output: { id: 'p1', name: 'Enchantments Overnighter', totalWeight: '7.53 lb' },
      }),
    );
    expect(textOf(chunks)).toBe('Your Enchantments Overnighter weighs 7.53 lb.');

    // First call advertises the tool; second call carries the call and its result.
    expect(completion.mock.calls[0]?.[0]).toMatchObject({
      tool_choice: 'auto',
      tools: [{ type: 'function', function: { name: 'getPackDetails' } }],
    });
    const followUp = completion.mock.calls[1]?.[0].messages ?? [];
    expect(followUp).toContainEqual(
      expect.objectContaining({
        role: 'assistant',
        tool_calls: [
          {
            type: 'function',
            id: 'call_1',
            function: { name: 'getPackDetails', arguments: '{"packId":"p1"}' },
          },
        ],
      }),
    );
    expect(followUp).toContainEqual({
      role: 'tool',
      tool_call_id: 'call_1',
      name: 'getPackDetails',
      content: '{"id":"p1","name":"Enchantments Overnighter","totalWeight":"7.53 lb"}',
    });
  });

  it('surfaces a native completion failure as a chat error instead of throwing', async () => {
    const { model, completion } = fakeModel([]);
    completion.mockRejectedValueOnce(new Error('Context is busy'));
    const transport = new CustomChatTransport({ model });

    const chunks = await send(transport, 'Hello');

    expect(chunks).toContainEqual({ type: 'error', errorText: 'Context is busy' });
  });
});
