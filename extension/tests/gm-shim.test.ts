import { describe, expect, it, vi } from 'vitest';
import { createGmApi } from '../utils/gm-shim';

describe('createGmApi GM shim', () => {
  it('preloads storage, awaits async set/delete promises, and reconstructs Blob XHR responses', async () => {
    const store: Record<string, unknown> = {
      amaes_gemini_api_key: 'stored-key',
    };
    let setResolved = false;
    let removeResolved = false;

    const sendMessage = vi.fn(async (msg: { responseType?: string }) => {
      if (msg.responseType === 'blob') {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          responseText: '',
          responseBase64: btoa('PNGDATA'),
          contentType: 'image/png',
          responseHeaders: 'content-type: image/png',
          finalUrl: 'https://semestral.amaes.com/img.png',
        };
      }
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        responseText: '{"healthy":true}',
        responseHeaders: 'content-type: application/json',
        finalUrl: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev/health',
      };
    });

    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: async () => ({ ...store }),
          set: async (items: Record<string, unknown>) => {
            await new Promise((r) => setTimeout(r, 10));
            Object.assign(store, items);
            setResolved = true;
          },
          remove: async (keys: string[]) => {
            await new Promise((r) => setTimeout(r, 10));
            keys.forEach((k) => delete store[k]);
            removeResolved = true;
          },
        },
      },
      runtime: {
        sendMessage,
      },
    });

    const gm = await createGmApi();
    expect(gm.GM_getValue('amaes_gemini_api_key')).toBe('stored-key');
    expect(gm.GM_getValue('missing_key', 'fallback')).toBe('fallback');

    await gm.GM_setValue('amaes_theme', 'dark');
    expect(setResolved).toBe(true);
    expect(gm.GM_getValue('amaes_theme')).toBe('dark');
    expect(store.amaes_theme).toBe('dark');

    await gm.GM_deleteValue('amaes_theme');
    expect(removeResolved).toBe(true);
    expect(gm.GM_getValue('amaes_theme', null)).toBeNull();

    await new Promise<void>((resolve) => {
      gm.GM_xmlhttpRequest({
        url: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev/health',
        onload: (res) => {
          expect(res.status).toBe(200);
          expect(res.responseText).toBe('{"healthy":true}');
          resolve();
        },
      });
    });

    await new Promise<void>((resolve) => {
      gm.GM_xmlhttpRequest({
        url: 'https://semestral.amaes.com/img.png',
        responseType: 'blob',
        onload: async (res) => {
          expect(res.response).toBeInstanceOf(Blob);
          expect(await (res.response as Blob).text()).toBe('PNGDATA');
          resolve();
        },
      });
    });

    await new Promise<void>((resolve) => {
      gm.GM_xmlhttpRequest({
        url: 'https://amaes-community-relay.study-tool-amaes-relay.workers.dev/health',
        responseType: 'json',
        onload: (res) => {
          expect(res.status).toBe(200);
          expect(res.response).toEqual({ healthy: true });
          resolve();
        },
      });
    });

    expect(sendMessage).toHaveBeenCalledTimes(3);

    gm.GM_notification({
      title: 'AMAES Toolkit',
      message: 'Quiz scan completed',
      id: 'quest_done_summary',
      dedupeKey: 'quest_done::quiz-99',
    });
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'EXT_NOTIFY',
        title: 'AMAES Toolkit',
        text: 'Quiz scan completed',
        id: 'quest_done_summary',
        dedupeKey: 'quest_done::quiz-99',
      }),
    );
    vi.unstubAllGlobals();
  });

  it('returns an abort handle that sends GM_XHR_ABORT and suppresses late callbacks', async () => {
    const sentMessages: Array<Record<string, unknown>> = [];
    const resolvers: Array<{ resolve: (v: unknown) => void; reject: (err: unknown) => void }> = [];

    const sendMessage = vi.fn((msg: Record<string, unknown>) => {
      sentMessages.push(msg);
      if (msg.type === 'GM_XHR_ABORT') {
        return Promise.resolve({ ok: true });
      }
      return new Promise((resolve, reject) => {
        resolvers.push({ resolve, reject });
      });
    });

    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: async () => ({}),
          set: async () => {},
          remove: async () => {},
        },
      },
      runtime: {
        sendMessage,
      },
    });

    try {
      const gm = await createGmApi();

      const onload1 = vi.fn();
      const onerror1 = vi.fn();
      const ontimeout1 = vi.fn();
      const handle1 = gm.GM_xmlhttpRequest({
        url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        method: 'POST',
        data: '{}',
        onload: onload1,
        onerror: onerror1,
        ontimeout: ontimeout1,
      });

      const onload2 = vi.fn();
      const onerror2 = vi.fn();
      const ontimeout2 = vi.fn();
      const handle2 = gm.GM_xmlhttpRequest({
        url: 'https://api.openai.com/v1/chat/completions',
        method: 'POST',
        data: '{}',
        onload: onload2,
        onerror: onerror2,
        ontimeout: ontimeout2,
      });

      const onload3 = vi.fn();
      const onerror3 = vi.fn();
      const ontimeout3 = vi.fn();
      const handle3 = gm.GM_xmlhttpRequest({
        url: 'https://api.anthropic.com/v1/messages',
        method: 'POST',
        data: '{}',
        onload: onload3,
        onerror: onerror3,
        ontimeout: ontimeout3,
      });

      expect(typeof handle1.abort).toBe('function');
      const req1Msg = sentMessages[0];
      const req2Msg = sentMessages[1];
      const req3Msg = sentMessages[2];
      expect(typeof req1Msg.requestId).toBe('string');
      expect((req1Msg.requestId as string).length).toBeGreaterThan(0);
      expect(req1Msg.requestId).not.toBe(req2Msg.requestId);
      expect(req2Msg.requestId).not.toBe(req3Msg.requestId);

      // Abort all three requests (calling abort twice on handle1 should only send one GM_XHR_ABORT).
      handle1.abort();
      handle1.abort();
      handle2.abort();
      handle3.abort();

      const abortMessages = sentMessages.filter((m) => m.type === 'GM_XHR_ABORT');
      expect(abortMessages).toEqual([
        { type: 'GM_XHR_ABORT', requestId: req1Msg.requestId },
        { type: 'GM_XHR_ABORT', requestId: req2Msg.requestId },
        { type: 'GM_XHR_ABORT', requestId: req3Msg.requestId },
      ]);

      // Settle the underlying promises with late success, late timeout, and late rejection.
      resolvers[0].resolve({
        ok: true,
        status: 200,
        statusText: 'OK',
        responseText: '{"late":true}',
      });
      resolvers[1].resolve({
        ok: false,
        timedOut: true,
        status: 0,
        statusText: 'Aborted',
      });
      resolvers[2].reject(new Error('Late network rejection'));

      await new Promise((r) => setTimeout(r, 15));

      expect(onload1).not.toHaveBeenCalled();
      expect(onerror1).not.toHaveBeenCalled();
      expect(ontimeout1).not.toHaveBeenCalled();

      expect(onload2).not.toHaveBeenCalled();
      expect(onerror2).not.toHaveBeenCalled();
      expect(ontimeout2).not.toHaveBeenCalled();

      expect(onload3).not.toHaveBeenCalled();
      expect(onerror3).not.toHaveBeenCalled();
      expect(ontimeout3).not.toHaveBeenCalled();

      // Verify abort() swallows messaging rejections/errors without throwing.
      sendMessage.mockImplementationOnce(() => new Promise(() => {}));
      sendMessage.mockImplementationOnce(() => Promise.reject(new Error('Extension context invalidated')));
      const handle4 = gm.GM_xmlhttpRequest({ url: 'https://api.openai.com/v1/models' });
      expect(() => handle4.abort()).not.toThrow();

      sendMessage.mockImplementationOnce(() => new Promise(() => {}));
      sendMessage.mockImplementationOnce(() => {
        throw new Error('Synchronous runtime disconnect');
      });
      const handle5 = gm.GM_xmlhttpRequest({ url: 'https://api.openai.com/v1/models' });
      expect(() => handle5.abort()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
