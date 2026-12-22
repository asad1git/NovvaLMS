import api from "./axios";

export function getMessages(courseId) {
  return api.get(`/courses/${courseId}/chat/messages`).then((r) => r.data.data);
}

/** "New chat" — deletes the student's own messages for this course. */
export function clearMessages(courseId) {
  return api.delete(`/courses/${courseId}/chat/messages`).then((r) => r.data.data);
}

/**
 * Streams the assistant's reply instead of waiting for the whole thing —
 * reads the response body incrementally and invokes onStart/onDelta/onDone/
 * onError as NDJSON lines arrive from chatController.sendMessage. Uses raw
 * `fetch`, not the shared axios instance, since axios doesn't expose an
 * incremental ReadableStream reader for browser requests the way fetch does.
 */
export async function sendMessageStream(courseId, content, { onStart, onDelta, onDone, onError } = {}) {
  const token = localStorage.getItem("novva_token");
  const baseURL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

  const response = await fetch(`${baseURL}/courses/${courseId}/chat/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ content }),
  });

  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => ({}));
    const message =
      body.message ||
      (response.status === 429
        ? "Too many requests. Please wait a moment and try again."
        : `Request failed (${response.status})`);
    // Surface failures (including a 429 from the AI rate limiter) through
    // the same onError path a mid-stream error uses. A 429 is never treated
    // as a session problem, so there's no logout here.
    if (onError) {
      onError(message);
      return;
    }
    throw new Error(message);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split("\n");
    buffer = lines.pop();

    for (const line of lines) {
      if (!line.trim()) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue; // an incomplete/malformed NDJSON line — skip rather than crash the reader
      }
      if (event.type === "start") onStart?.(event.userMessage);
      else if (event.type === "delta") onDelta?.(event.text);
      else if (event.type === "done") onDone?.(event.assistantMessage);
      else if (event.type === "error") onError?.(event.message);
    }
  }
}
