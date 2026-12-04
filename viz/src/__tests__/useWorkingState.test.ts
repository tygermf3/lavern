import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ShemEvent } from '../types/events.js';
import { useWorkingState } from '../working/hooks/useWorkingState.js';

const socket = vi.hoisted(() => ({
  emit: undefined as undefined | ((event: ShemEvent) => void),
}));

vi.mock('../connection/ws-client.js', () => ({
  ShemWsClient: class {
    constructor(options: { onEvent: (event: ShemEvent) => void }) {
      socket.emit = options.onEvent;
    }

    connectToSession() {}
    connectToReplay() {}
    disconnect() {}
    pause() {}
    resume() {}
    setSpeed() {}
  },
}));

vi.mock('../working/hooks/useDemoSimulator.js', () => ({
  useDemoSimulator: () => {},
}));

const sessionId = 'regression-live-session';

function sessionData() {
  return {
    outcome: 'interrupted',
    workflow: {
      currentStep: 'final_gate',
      completedSteps: [
        'intake',
        'decomposition',
        'workstream_execution',
        'senior_review',
        'synthesis',
        'verification_pass',
      ],
      gateDecisions: {},
    },
    pendingGate: null as null | {
      gateType: string;
      summary: string;
      details: string;
      gateId: string;
    },
    assembledDocument: 'Unapproved draft. '.repeat(30),
  };
}

describe('useWorkingState delivery and approval regression checks', () => {
  let data: ReturnType<typeof sessionData>;

  beforeEach(() => {
    vi.useFakeTimers();
    socket.emit = undefined;
    data = sessionData();

    vi.mocked(globalThis.fetch).mockImplementation(async () => ({
      ok: true,
      json: async () => data,
    } as Response));
  });

  afterEach(() => {
    cleanup();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  async function attachLiveSession() {
    const onSessionEnd = vi.fn();
    const hook = renderHook(() => useWorkingState(onSessionEnd));

    await act(async () => {
      hook.result.current.connectToSession(sessionId);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    return { ...hook, onSessionEnd };
  }

  it('does not mark a live session delivered on session_end', async () => {
    const { result, onSessionEnd } = await attachLiveSession();

    expect(socket.emit).toBeTypeOf('function');

    await act(async () => {
      socket.emit!({
        type: 'session_end',
        sessionId,
        totalCost: 0,
        duration: 1000,
        timestamp: new Date().toISOString(),
      });
    });

    expect(result.current.state.currentStep).toBe('final_gate');
    expect(result.current.state.completedSteps).not.toContain('delivered');
    expect(result.current.state.isAssemblyReady).toBe(false);
    expect(onSessionEnd).not.toHaveBeenCalled();
  });

  it('does not navigate for an interrupted final-gate draft', async () => {
    const { result, onSessionEnd } = await attachLiveSession();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(result.current.state.currentStep).toBe('final_gate');
    expect(result.current.state.completedSteps).not.toContain('delivered');
    expect(result.current.state.isAssemblyReady).toBe(false);
    expect(onSessionEnd).not.toHaveBeenCalled();
  });

  it('recovers a later pending gate without a WebSocket event', async () => {
    const { result, onSessionEnd } = await attachLiveSession();

    expect(result.current.state.pendingGate).toBeNull();

    // Let the one-time 500 ms sync finish before introducing the gate.
    data.pendingGate = {
      gateType: 'final_delivery',
      summary: 'Approve final delivery',
      details: 'Review the draft before approving.',
      gateId: 'regression-gate',
    };

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(result.current.state.pendingGate).toEqual(data.pendingGate);
    expect(result.current.state.isAssemblyReady).toBe(false);
    expect(onSessionEnd).not.toHaveBeenCalled();

    data.pendingGate = null;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(result.current.state.pendingGate).toBeNull();
  });

  it('still signals completion for a delivered workflow with a document', async () => {
    data.workflow.currentStep = 'delivered';
    data.workflow.completedSteps.push('delivered');

    const { result, onSessionEnd } = await attachLiveSession();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });

    expect(result.current.state.currentStep).toBe('delivered');
    expect(result.current.state.isAssemblyReady).toBe(true);
    expect(onSessionEnd).toHaveBeenCalledTimes(1);
  });
});