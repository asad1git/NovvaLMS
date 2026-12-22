/**
 * Shared streaming plumbing for the three OpenAI-compatible providers
 * (groqProvider.js, openaiProvider.js, nvidiaProvider.js). All three speak
 * the same `/chat/completions` + `stream: true` Server-Sent Events dialect,
 * so the wire parsing lives here once instead of being copy-pasted three
 * times. Each provider still owns its own request body (model, system
 * prompt, provider-specific knobs like Groq's reasoning_effort or NVIDIA's
 * chat_template_kwargs) — only the transport/parsing is shared.
 *
 * Contract matches geminiProvider's runChatStream and what
 * services/ai/index.js#streamWithFailover expects: an async generator of
 * plain text deltas. Only `choices[0].delta.content` is ever yielded —
 * reasoning models (gpt-oss on Groq, Nemotron) emit chain-of-thought in
 * separate `reasoning` / `reasoning_content` fields, which must never reach
 * a student's or parent's chat window.
 */

/**
 * parseOpenAISse(body) — async generator over a fetch Response body (a Web
 * ReadableStream). Parses `data: {...}` lines, stops at `data: [DONE]`,
 * skips comments/blank keep-alive lines and malformed frames.
 */
async function* parseOpenAISse(body) {
  // Raw reader rather than `for await` on the stream itself — same
  // portability reasoning as geminiProvider.runChatStream.
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handleLine = (line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return { skip: true };
    const data = trimmed.slice(5).trim();
    if (!data) return { skip: true };
    if (data === "[DONE]") return { done: true };

    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      return { skip: true }; // malformed frame — skip rather than crash the stream
    }
    if (payload?.error) {
      const msg = payload.error.message || JSON.stringify(payload.error);
      return { error: new Error(`stream error: ${msg}`) };
    }
    const delta = payload?.choices?.[0]?.delta?.content;
    return delta ? { delta } : { skip: true };
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split("\n");
      buffer = lines.pop(); // possibly-incomplete last line, finished on the next read

      for (const line of lines) {
        const r = handleLine(line);
        if (r.error) throw r.error;
        if (r.done) return;
        if (r.delta) yield r.delta;
      }
    }

    // A final line with no trailing newline.
    buffer += decoder.decode();
    if (buffer) {
      const r = handleLine(buffer);
      if (r.error) throw r.error;
      if (r.delta) yield r.delta;
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released */
    }
  }
}

/**
 * streamChatCompletion({ endpoint, apiKey, body, label }) — POSTs a
 * `stream: true` chat completion and yields its text deltas. Throws (before
 * yielding anything) on a non-2xx response, so streamWithFailover can still
 * move on to the next provider.
 */
async function* streamChatCompletion({ endpoint, apiKey, body, label }) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ ...body, stream: true }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`${label} API error (${response.status}): ${detail.slice(0, 300)}`);
  }
  if (!response.body) {
    throw new Error(`${label} returned no stream body`);
  }

  yield* parseOpenAISse(response.body);
}

module.exports = { parseOpenAISse, streamChatCompletion };
