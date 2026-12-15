import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PushSubscriptionRow, TodoSettings, TodoTask } from '../types/todo'
import {
  buildCandidates,
  isValidTodoTask,
  MAX_CUSTOM_CANDIDATES_PER_USER,
  parseUserTodoData,
  processSubscriptions,
  sqlStr,
} from './send-todo-notifications'

const ALL_AUTO_OFF: TodoSettings = {
  autoDaily: false,
  autoWeekly: false,
  autoEvent: false,
}

const makeCustomTask = (overrides: Partial<TodoTask> = {}): TodoTask => ({
  id: 'custom-1',
  title: 'Custom Task',
  category: 'custom',
  deadline: '2026-07-11T12:00:00.000Z',
  completed: false,
  ...overrides,
})

const makeSubscription = (id: string, userId: string): PushSubscriptionRow => ({
  id,
  user_id: userId,
  endpoint: `https://push.example.test/${id}`,
  p256dh: 'p256dh-key',
  auth: 'auth-key',
  created_at: '2026-07-01T00:00:00.000Z',
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('isValidTodoTask', () => {
  it('accepts valid task objects across all categories', () => {
    expect(isValidTodoTask(makeCustomTask({ category: 'daily' }))).toBe(true)
    expect(isValidTodoTask(makeCustomTask({ category: 'weekly' }))).toBe(true)
    expect(isValidTodoTask(makeCustomTask({ category: 'event' }))).toBe(true)
    expect(
      isValidTodoTask(
        makeCustomTask({
          category: 'custom',
          completed: true,
          completedAt: '2026-07-11T10:00:00.000Z',
        }),
      ),
    ).toBe(true)
  })

  it('rejects null, primitives, arrays, and malformed fields', () => {
    expect(isValidTodoTask(null)).toBe(false)
    expect(isValidTodoTask(undefined)).toBe(false)
    expect(isValidTodoTask(123)).toBe(false)
    expect(isValidTodoTask('task')).toBe(false)
    expect(isValidTodoTask([])).toBe(false)
    expect(isValidTodoTask({ ...makeCustomTask(), id: '' })).toBe(false)
    expect(isValidTodoTask({ ...makeCustomTask(), id: '   ' })).toBe(false)
    expect(isValidTodoTask({ ...makeCustomTask(), id: 42 })).toBe(false)
    expect(isValidTodoTask({ ...makeCustomTask(), title: 99 })).toBe(false)
    expect(isValidTodoTask({ ...makeCustomTask(), category: 'unknown' })).toBe(
      false,
    )
    expect(isValidTodoTask({ ...makeCustomTask(), deadline: undefined })).toBe(
      false,
    )
    expect(isValidTodoTask({ ...makeCustomTask(), completed: 'false' })).toBe(
      false,
    )
    expect(isValidTodoTask({ ...makeCustomTask(), completedAt: 123 })).toBe(
      false,
    )
  })
})

describe('parseUserTodoData', () => {
  it('drops null and primitive entries from malformed state arrays and logs a warning', () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)

    const nullResult = parseUserTodoData(
      JSON.stringify({ storage: { todoState: '[null]' } }),
      'user-null',
    )
    expect(nullResult.tasks).toEqual([])
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('dropped 1 invalid'),
    )

    const numResult = parseUserTodoData(
      JSON.stringify({ storage: { todoState: '[123]' } }),
      'user-num',
    )
    expect(numResult.tasks).toEqual([])
  })

  it('keeps valid tasks when mixed with corrupted entries', () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)
    const validTask = makeCustomTask({ id: 'keep-me', title: 'Keep' })
    const raw = JSON.stringify({
      storage: {
        todoState: JSON.stringify([
          null,
          123,
          {
            id: 999,
            title: 'Numeric ID',
            category: 'custom',
            deadline: '2026-07-11T12:00:00.000Z',
            completed: false,
          },
          {
            id: 'missing-deadline',
            title: 'No Deadline',
            category: 'custom',
            completed: false,
          },
          validTask,
        ]),
      },
    })

    const result = parseUserTodoData(raw, 'user-mixed')
    expect(result.tasks).toEqual([validTask])
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('dropped 4 invalid'),
    )
  })

  it('falls back to DEFAULT_SETTINGS when settings is not a plain object', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const defaults = { autoDaily: true, autoWeekly: true, autoEvent: true }

    for (const badSettings of ['[]', '123', '"invalid"', 'null', 'true']) {
      const raw = JSON.stringify({ storage: { todoSettings: badSettings } })
      expect(parseUserTodoData(raw, 'user-bad-settings').settings).toEqual(
        defaults,
      )
    }
  })

  it('validates individual boolean flags in settings', () => {
    const raw = JSON.stringify({
      storage: {
        todoSettings: JSON.stringify({
          autoDaily: false,
          autoWeekly: 'no',
          autoEvent: 0,
        }),
      },
    })

    expect(parseUserTodoData(raw, 'user-partial-settings').settings).toEqual({
      autoDaily: false,
      autoWeekly: true,
      autoEvent: true,
    })
  })
})

describe('buildCandidates', () => {
  const nowMs = Date.parse('2026-07-11T06:00:00.000Z')
  const dueDeadline = '2026-07-11T12:00:00.000Z'

  it('ignores malformed task elements passed directly without throwing', () => {
    const validTask = makeCustomTask({
      id: 'valid-1',
      title: 'Valid',
      deadline: dueDeadline,
    })
    const malformedTasks = [
      null,
      123,
      {
        id: 456,
        title: 'Numeric id',
        category: 'custom',
        deadline: dueDeadline,
        completed: false,
      },
      {
        id: 'no-deadline',
        title: 'Missing deadline',
        category: 'custom',
        completed: false,
      },
      validTask,
    ] as unknown as TodoTask[]

    const candidates = buildCandidates({
      nowMs,
      settings: ALL_AUTO_OFF,
      tasks: malformedTasks,
      events: [],
    })

    expect(candidates).toEqual([
      {
        notificationKey: 'valid-1',
        title: 'Valid の期限が近づいています！',
      },
    ])
  })

  it('caps due custom candidates at MAX_CUSTOM_CANDIDATES_PER_USER', () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined)
    const tasks = Array.from(
      { length: MAX_CUSTOM_CANDIDATES_PER_USER + 25 },
      (_, i) =>
        makeCustomTask({
          id: `custom-${i}`,
          title: `Task ${i}`,
          deadline: dueDeadline,
          completed: false,
        }),
    )

    const candidates = buildCandidates({
      nowMs,
      settings: ALL_AUTO_OFF,
      tasks,
      events: [],
    })

    expect(candidates).toHaveLength(MAX_CUSTOM_CANDIDATES_PER_USER)
    expect(candidates[0]?.notificationKey).toBe('custom-0')
    expect(
      candidates[MAX_CUSTOM_CANDIDATES_PER_USER - 1]?.notificationKey,
    ).toBe(`custom-${MAX_CUSTOM_CANDIDATES_PER_USER - 1}`)
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('does not count completed or non-due custom tasks against the candidate cap', () => {
    const completedTasks = Array.from({ length: 60 }, (_, i) =>
      makeCustomTask({
        id: `done-${i}`,
        title: `Done ${i}`,
        deadline: dueDeadline,
        completed: true,
      }),
    )
    const dueTasks = Array.from({ length: 3 }, (_, i) =>
      makeCustomTask({
        id: `due-${i}`,
        title: `Due ${i}`,
        deadline: dueDeadline,
        completed: false,
      }),
    )

    const candidates = buildCandidates({
      nowMs,
      settings: ALL_AUTO_OFF,
      tasks: [...completedTasks, ...dueTasks],
      events: [],
    })

    expect(candidates.map((c) => c.notificationKey)).toEqual([
      'due-0',
      'due-1',
      'due-2',
    ])
  })
})

describe('sqlStr', () => {
  it('escapes single quotes and handles non-string values safely', () => {
    expect(sqlStr("a'b''c")).toBe("'a''b''''c'")
    expect(sqlStr(12345 as unknown as string)).toBe("'12345'")
    expect(sqlStr(null as unknown as string)).toBe("'null'")
  })
})

describe('processSubscriptions', () => {
  it('isolates per-subscription failures and continues processing subsequent subscribers', async () => {
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
    const processed: string[] = []
    const subs = [
      makeSubscription('sub-1', 'user-bad'),
      makeSubscription('sub-2', 'user-victim'),
    ]

    const totals = await processSubscriptions(subs, async (sub) => {
      processed.push(sub.id)
      if (sub.id === 'sub-1') {
        throw new Error('simulated D1 error')
      }
      return { sentCount: 1, expiredCleanedCount: 0, failedCount: 0 }
    })

    expect(processed).toEqual(['sub-1', 'sub-2'])
    expect(totals).toEqual({
      sentCount: 1,
      expiredCleanedCount: 0,
      failedCount: 1,
    })
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('sub=sub-1'),
      expect.any(Error),
    )
  })
})
