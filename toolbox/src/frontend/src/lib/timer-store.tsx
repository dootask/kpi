import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { showToast } from '@/lib/dootask'
import { getAppLocale } from '@/lib/i18n'

export type TimerMode = 'pomodoro' | 'meeting'
export type PomodoroPhase = 'focus' | 'short_break' | 'long_break'

export interface TimerSessionLog {
  id: string
  mode: TimerMode
  phase: string
  label: string
  minutes: number
  finishedAt: number
}

interface TimerContextValue {
  mode: TimerMode
  phase: PomodoroPhase
  running: boolean
  remainingSec: number
  totalSec: number
  muted: boolean
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  meetingMinutes: number
  meetingTopic: string
  completedPomodoros: number
  logs: Array<TimerSessionLog>
  setMode: (m: TimerMode) => void
  setPhase: (p: PomodoroPhase) => void
  setMuted: (muted: boolean) => void
  setFocusMinutes: (m: number) => void
  setShortBreakMinutes: (m: number) => void
  setLongBreakMinutes: (m: number) => void
  setMeetingPreset: (minutes: number) => void
  setMeetingTopic: (topic: string) => void
  start: () => void
  pause: () => void
  reset: () => void
  clearLogs: () => void
  playChime: () => void
}

const LOG_STORAGE_KEY = 'toolbox_timer_logs_v1'

function loadLogs(): Array<TimerSessionLog> {
  try {
    const raw = localStorage.getItem(LOG_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.slice(0, 50) : []
  } catch {
    return []
  }
}

export function playSoftChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const notes = [523.25, 659.25, 783.99] // C5 -> E5 -> G5 soft triad
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const start = ctx.currentTime + idx * 0.14
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(start + 0.6)
    })
    window.setTimeout(() => {
      ctx.close().catch(() => {})
    }, 1500)
  } catch {
    // ignore audio block
  }
}

const TimerContext = createContext<TimerContextValue | null>(null)

export function TimerProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<TimerMode>('pomodoro')
  const [phase, setPhaseState] = useState<PomodoroPhase>('focus')
  const [focusMinutes, setFocusMinutesState] = useState(25)
  const [shortBreakMinutes, setShortBreakMinutesState] = useState(5)
  const [longBreakMinutes, setLongBreakMinutesState] = useState(15)
  const [meetingMinutes, setMeetingMinutesState] = useState(15)
  const [meetingTopic, setMeetingTopic] = useState('')
  const [muted, setMuted] = useState(false)
  const [running, setRunning] = useState(false)
  const [totalSec, setTotalSec] = useState(25 * 60)
  const [remainingSec, setRemainingSec] = useState(25 * 60)
  const [completedPomodoros, setCompletedPomodoros] = useState(0)
  const [logs, setLogs] = useState<Array<TimerSessionLog>>(() => loadLogs())

  const endAtRef = useRef<number>(0)
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  const saveLogs = useCallback((next: Array<TimerSessionLog>) => {
    const trimmed = next.slice(0, 50)
    setLogs(trimmed)
    try {
      localStorage.setItem(LOG_STORAGE_KEY, JSON.stringify(trimmed))
    } catch {
      // ignore
    }
  }, [])

  const durationFor = useCallback(
    (m: TimerMode, p: PomodoroPhase, fMin = focusMinutes, sMin = shortBreakMinutes, lMin = longBreakMinutes, mMin = meetingMinutes) => {
      if (m === 'meeting') return Math.max(1, mMin) * 60
      if (p === 'focus') return Math.max(1, fMin) * 60
      if (p === 'short_break') return Math.max(1, sMin) * 60
      return Math.max(1, lMin) * 60
    },
    [focusMinutes, shortBreakMinutes, longBreakMinutes, meetingMinutes],
  )

  const handleFinish = useCallback(() => {
    setRunning(false)
    if (!mutedRef.current) {
      playSoftChime()
    }
    const isZh = getAppLocale() === 'zh'
    if (mode === 'pomodoro') {
      const mins = Math.round(totalSec / 60)
      if (phase === 'focus') {
        const nextCount = completedPomodoros + 1
        setCompletedPomodoros(nextCount)
        const nextPhase: PomodoroPhase =
          nextCount % 4 === 0 ? 'long_break' : 'short_break'
        const nextSec = durationFor('pomodoro', nextPhase)
        setPhaseState(nextPhase)
        setTotalSec(nextSec)
        setRemainingSec(nextSec)
        saveLogs([
          {
            id: `${Date.now()}`,
            mode: 'pomodoro',
            phase: 'focus',
            label: isZh ? '番茄专注完成' : 'Pomodoro Focus Complete',
            minutes: mins,
            finishedAt: Date.now(),
          },
          ...logs,
        ])
        void showToast(
          'success',
          isZh
            ? `专注完成！已自动切换至${nextPhase === 'long_break' ? '长休息' : '短休息'}`
            : `Focus session complete! Switched to ${nextPhase === 'long_break' ? 'long break' : 'short break'}.`,
        )
      } else {
        const nextSec = durationFor('pomodoro', 'focus')
        setPhaseState('focus')
        setTotalSec(nextSec)
        setRemainingSec(nextSec)
        void showToast(
          'info',
          isZh ? '休息结束，准备开始下一轮专注' : 'Break over! Ready for next focus session.',
        )
      }
    } else {
      const mins = Math.round(totalSec / 60)
      saveLogs([
        {
          id: `${Date.now()}`,
          mode: 'meeting',
          phase: 'meeting',
          label:
            meetingTopic.trim() ||
            (isZh ? `会议倒计时 (${mins} 分钟)` : `Meeting Timer (${mins}m)`),
          minutes: mins,
          finishedAt: Date.now(),
        },
        ...logs,
      ])
      void showToast(
        'warning',
        isZh
          ? `会议倒计时结束${meetingTopic.trim() ? `：${meetingTopic.trim()}` : ''}`
          : `Meeting countdown finished${meetingTopic.trim() ? `: ${meetingTopic.trim()}` : ''}`,
      )
    }
  }, [
    mode,
    phase,
    totalSec,
    completedPomodoros,
    durationFor,
    saveLogs,
    logs,
    meetingTopic,
  ])

  useEffect(() => {
    if (!running) return
    endAtRef.current = Date.now() + remainingSec * 1000
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000))
      setRemainingSec(left)
      if (left <= 0) {
        window.clearInterval(id)
        handleFinish()
      }
    }, 250)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running])

  const setMode = (next: TimerMode) => {
    setRunning(false)
    setModeState(next)
    const sec = durationFor(next, phase)
    setTotalSec(sec)
    setRemainingSec(sec)
  }

  const setPhase = (next: PomodoroPhase) => {
    setRunning(false)
    setPhaseState(next)
    if (mode === 'pomodoro') {
      const sec = durationFor('pomodoro', next)
      setTotalSec(sec)
      setRemainingSec(sec)
    }
  }

  const setFocusMinutes = (m: number) => {
    const safe = Math.min(120, Math.max(1, Math.round(m) || 25))
    setFocusMinutesState(safe)
    if (!running && mode === 'pomodoro' && phase === 'focus') {
      setTotalSec(safe * 60)
      setRemainingSec(safe * 60)
    }
  }

  const setShortBreakMinutes = (m: number) => {
    const safe = Math.min(60, Math.max(1, Math.round(m) || 5))
    setShortBreakMinutesState(safe)
    if (!running && mode === 'pomodoro' && phase === 'short_break') {
      setTotalSec(safe * 60)
      setRemainingSec(safe * 60)
    }
  }

  const setLongBreakMinutes = (m: number) => {
    const safe = Math.min(60, Math.max(1, Math.round(m) || 15))
    setLongBreakMinutesState(safe)
    if (!running && mode === 'pomodoro' && phase === 'long_break') {
      setTotalSec(safe * 60)
      setRemainingSec(safe * 60)
    }
  }

  const setMeetingPreset = (m: number) => {
    const safe = Math.min(240, Math.max(1, Math.round(m) || 15))
    setRunning(false)
    setModeState('meeting')
    setMeetingMinutesState(safe)
    setTotalSec(safe * 60)
    setRemainingSec(safe * 60)
  }

  const start = () => {
    if (remainingSec <= 0) {
      const sec = durationFor(mode, phase)
      setTotalSec(sec)
      setRemainingSec(sec)
    }
    setRunning(true)
  }

  const pause = () => setRunning(false)

  const reset = () => {
    setRunning(false)
    const sec = durationFor(mode, phase)
    setTotalSec(sec)
    setRemainingSec(sec)
  }

  const clearLogs = () => saveLogs([])

  return (
    <TimerContext.Provider
      value={{
        mode,
        phase,
        running,
        remainingSec,
        totalSec,
        muted,
        focusMinutes,
        shortBreakMinutes,
        longBreakMinutes,
        meetingMinutes,
        meetingTopic,
        completedPomodoros,
        logs,
        setMode,
        setPhase,
        setMuted,
        setFocusMinutes,
        setShortBreakMinutes,
        setLongBreakMinutes,
        setMeetingPreset,
        setMeetingTopic,
        start,
        pause,
        reset,
        clearLogs,
        playChime: playSoftChime,
      }}
    >
      {children}
    </TimerContext.Provider>
  )
}

export function useTimer(): TimerContextValue {
  const ctx = useContext(TimerContext)
  if (!ctx) throw new Error('useTimer must be used within TimerProvider')
  return ctx
}

export function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec))
  const h = Math.floor(safe / 3600)
  const m = Math.floor((safe % 3600) / 60)
  const s = safe % 60
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
