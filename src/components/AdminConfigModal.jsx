import React, { useState, useEffect, useMemo } from 'react';
import { X, Plus, Trash2, Clock, Link2, Tag, User, Repeat, Calendar, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import {
  normalizeSessions,
  isSessionExpired,
  getSessionEffectiveStatus,
  WEEKDAY_OPTIONS,
  MONTH_NAMES,
  getDatesForWeekdaysInMonth
} from '../utils/sessionUtils';

export { normalizeSessions, isSessionExpired, getSessionEffectiveStatus };

const TIME_PRESETS = [
  '10:00 AM - 11:30 AM',
  '11:30 AM - 01:00 PM',
  '02:00 PM - 03:30 PM',
  '04:00 PM - 05:30 PM',
  '05:00 PM - 06:00 PM'
];

function time24To12h(t24) {
  if (!t24) return '';
  const parts = t24.split(':');
  if (parts.length < 2) return '';
  let h = parseInt(parts[0], 10);
  const m = parts[1];
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  const hStr = h < 10 ? '0' + h : '' + h;
  return `${hStr}:${m} ${ampm}`;
}

function time12hTo24(t12) {
  if (!t12) return '';
  const match = t12.trim().toUpperCase().match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/);
  if (!match) return '';
  let h = parseInt(match[1], 10);
  const m = match[2];
  const ampm = match[3];
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  const hStr = h < 10 ? '0' + h : '' + h;
  return `${hStr}:${m}`;
}

function extractStartEnd24h(timeRangeStr) {
  if (!timeRangeStr) return { start: '10:00', end: '11:30' };
  const parts = timeRangeStr.split(/-|to/i);
  const start12 = parts[0] ? parts[0].trim() : '';
  const end12 = parts[1] ? parts[1].trim() : '';
  return {
    start: time12hTo24(start12) || '10:00',
    end: time12hTo24(end12) || '11:30'
  };
}

function createBlankSession(defaultOrg = 'Surbhi Tyagi', defaultTime = '10:00 AM - 11:30 AM', defaultLink = '') {
  return {
    id: 's_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    organiserName: defaultOrg,
    sessionName: '',
    sessionTime: defaultTime,
    tutorialLink: defaultLink,
    slotStatus: 'SCHEDULE',
    teachersPresent: ''
  };
}

export default function AdminConfigModal({
  isOpen,
  mode = 'single',
  dateStr = null,
  initialYear,
  initialMonth,
  initialWeekday = null,
  currentAdminState,
  existingConfig = null,
  allSessionConfigs = {},
  onClose,
  onSave,
  onSaveBulk,
  onCancelSession
}) {
  const [targetState, setTargetState] = useState('CR');
  const [sessions, setSessions] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState({ current: 0, total: 0 });

  // Weekly Recurring Schedule State
  const [isRecurring, setIsRecurring] = useState(false);
  const [targetYear, setTargetYear] = useState(() => initialYear ?? new Date().getFullYear());
  const [targetMonth, setTargetMonth] = useState(() => initialMonth ?? new Date().getMonth());
  const [selectedWeekdays, setSelectedWeekdays] = useState([]);
  const [skipPastDates, setSkipPastDates] = useState(true);
  const [excludedDates, setExcludedDates] = useState([]);
  const [conflictMode, setConflictMode] = useState('append'); // 'append' | 'replace'

  // Custom End Session Popup state
  const [showEndPrompt, setShowEndPrompt] = useState(false);
  const [endSessionIndex, setEndSessionIndex] = useState(null);
  const [endTeachersInput, setEndTeachersInput] = useState('');

  // Custom Cancel Session Popup state
  const [showCancelPrompt, setShowCancelPrompt] = useState(false);
  const [cancelSessionIndex, setCancelSessionIndex] = useState(null);
  const [isCancelling, setIsCancelling] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const now = new Date();
    const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const defaultSt = currentAdminState !== 'ALL' ? currentAdminState : 'CR';
    const isWeeklyOpen = mode === 'weekly' || !dateStr;

    setTargetState((!isWeeklyOpen && existingConfig?.state) ? existingConfig.state : defaultSt);
    setIsRecurring(isWeeklyOpen);
    setExcludedDates([]);
    setConflictMode('append');
    setSaveProgress({ current: 0, total: 0 });
    setShowEndPrompt(false);
    setEndTeachersInput('');
    setEndSessionIndex(null);
    setShowCancelPrompt(false);
    setCancelSessionIndex(null);
    setIsCancelling(false);

    if (isWeeklyOpen) {
      const y = initialYear ?? now.getFullYear();
      const m = initialMonth ?? now.getMonth();
      setTargetYear(y);
      setTargetMonth(m);
      setSelectedWeekdays(
        initialWeekday !== null && initialWeekday !== undefined ? [initialWeekday] : []
      );
      const lastDayOfTargetMonth = new Date(y, m + 1, 0);
      setSkipPastDates(lastDayOfTargetMonth >= todayZero);
      setSessions([createBlankSession()]);
    } else {
      const parts = dateStr.split('-');
      const dObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      setTargetYear(dObj.getFullYear());
      setTargetMonth(dObj.getMonth());
      setSelectedWeekdays([dObj.getDay()]);
      setSkipPastDates(dObj >= todayZero);

      const norm = normalizeSessions(existingConfig);
      if (norm.length === 0) {
        setSessions([createBlankSession()]);
      } else {
        setSessions(norm);
      }
    }
    // Intentionally exclude existingConfig reference updates from background polling while modal stays open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, dateStr, initialYear, initialMonth, initialWeekday, currentAdminState]);

  const allMatchingDates = useMemo(() => {
    return getDatesForWeekdaysInMonth(targetYear, targetMonth, selectedWeekdays, { skipPast: false });
  }, [targetYear, targetMonth, selectedWeekdays]);

  const hasAnyPastInSelection = useMemo(() => {
    return allMatchingDates.some(d => d.isPast);
  }, [allMatchingDates]);

  const visibleDates = useMemo(() => {
    return skipPastDates ? allMatchingDates.filter(d => !d.isPast) : allMatchingDates;
  }, [allMatchingDates, skipPastDates]);

  const activeTargetDates = useMemo(() => {
    return visibleDates.filter(d => !excludedDates.includes(d.dateStr));
  }, [visibleDates, excludedDates]);

  const existingDatesCount = useMemo(() => {
    if (!isRecurring) return 0;
    return activeTargetDates.filter(d => {
      const cfg = allSessionConfigs?.[`${targetState}_${d.dateStr}`];
      return normalizeSessions(cfg).length > 0;
    }).length;
  }, [isRecurring, activeTargetDates, allSessionConfigs, targetState]);

  if (!isOpen) return null;

  let formattedDate = '';
  let singleDateWeekdayName = '';
  if (dateStr) {
    const parts = dateStr.split('-');
    const dateObj = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    formattedDate = dateObj.toLocaleDateString('en-US', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
    singleDateWeekdayName = WEEKDAY_OPTIONS[dateObj.getDay()].full;
  }

  const stateNames = {
    'CR': 'Chain/Retail (CR)',
    'UP': 'Uttar Pradesh (UP)',
    'GA': 'Goa (GA)',
    'DL': 'Delhi (DL)',
    'UT': 'Uttarakhand (UT)',
    'GJ': 'Gujarat (GJ)'
  };

  const selectedWeekdaySummary = selectedWeekdays
    .slice()
    .sort((a, b) => a - b)
    .map(w => WEEKDAY_OPTIONS[w].short)
    .join(', ');

  const handleToggleWeekday = (dayVal) => {
    setSelectedWeekdays(prev => {
      if (prev.includes(dayVal)) {
        return prev.filter(v => v !== dayVal);
      }
      return [...prev, dayVal].sort((a, b) => a - b);
    });
    setExcludedDates([]);
  };

  const handleToggleDateExclusion = (dStr) => {
    setExcludedDates(prev =>
      prev.includes(dStr) ? prev.filter(x => x !== dStr) : [...prev, dStr]
    );
  };

  const handleShiftTargetMonth = (delta) => {
    const nextDate = new Date(targetYear, targetMonth + delta, 1);
    const nextY = nextDate.getFullYear();
    const nextM = nextDate.getMonth();
    const now = new Date();
    const todayZero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const lastDayNext = new Date(nextY, nextM + 1, 0);

    setTargetYear(nextY);
    setTargetMonth(nextM);
    setExcludedDates([]);
    if (lastDayNext < todayZero) {
      setSkipPastDates(false);
    }
  };

  const handleAddSession = () => {
    setSessions(prev => [
      ...prev,
      createBlankSession(
        prev[0]?.organiserName || 'Surbhi Tyagi',
        prev.length === 1 ? '02:00 PM - 03:30 PM' : '04:00 PM - 05:30 PM',
        prev[0]?.tutorialLink || ''
      )
    ]);
  };

  const handleUpdateSessionField = (index, field, value) => {
    setSessions(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleRemoveSession = (index) => {
    if (sessions.length <= 1) return;
    setSessions(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();

    const validSessions = sessions.filter(
      s => (s.sessionName || '').trim().length > 0 || (s.organiserName || '').trim().length > 0
    );
    const finalSessions = validSessions.length > 0 ? validSessions : sessions;

    if (isRecurring) {
      if (activeTargetDates.length === 0) return;

      setIsSaving(true);
      setSaveProgress({ current: 0, total: activeTargetDates.length });

      await onSaveBulk(
        {
          targetDates: activeTargetDates.map(d => d.dateStr),
          state: targetState,
          sessions: finalSessions,
          conflictMode,
          year: targetYear,
          month: targetMonth,
          weekdays: selectedWeekdays
        },
        (current, total) => setSaveProgress({ current, total })
      );

      setIsSaving(false);
      onClose();
      return;
    }

    setIsSaving(true);
    await onSave({
      dateStr,
      state: targetState,
      sessions: finalSessions,
      organiserName: finalSessions[0]?.organiserName?.trim() || 'Surbhi Tyagi',
      sessionName: finalSessions[0]?.sessionName?.trim() || '',
      sessionTime: finalSessions[0]?.sessionTime?.trim() || '',
      tutorialLink: finalSessions[0]?.tutorialLink?.trim() || '',
      slotStatus: finalSessions[0]?.slotStatus || 'SCHEDULE',
      teachersPresent: finalSessions[0]?.teachersPresent || ''
    });
    setIsSaving(false);
    onClose();
  };

  const handleOpenEndSessionPrompt = (sIndex = null) => {
    setEndSessionIndex(sIndex);
    const initialTeachers = sIndex !== null
      ? (sessions[sIndex]?.teachersPresent || '0')
      : (sessions[0]?.teachersPresent || '0');
    setEndTeachersInput(initialTeachers);
    setShowEndPrompt(true);
  };

  const handleOpenCancelSessionPrompt = (sIndex) => {
    setCancelSessionIndex(sIndex);
    setShowCancelPrompt(true);
  };

  const handleConfirmCancelSession = async () => {
    if (cancelSessionIndex === null || !sessions[cancelSessionIndex]) return;
    const targetSess = sessions[cancelSessionIndex];
    const remainingSessions = sessions.filter((_, i) => i !== cancelSessionIndex);
    const cancelledName = (targetSess.sessionName || '').trim() || 'CPD Session';

    setIsCancelling(true);
    try {
      if (onCancelSession) {
        await onCancelSession({
          dateStr,
          state: targetState,
          remainingSessions,
          cancelledSessionName: cancelledName
        });
      }
      setShowCancelPrompt(false);
      setCancelSessionIndex(null);
      if (remainingSessions.length === 0) {
        onClose();
      } else {
        setSessions(remainingSessions);
      }
    } finally {
      setIsCancelling(false);
    }
  };

  const handleConfirmEndSession = async (e) => {
    if (e) e.preventDefault();
    const tPresent = endTeachersInput.trim() || '0';
    setIsSaving(true);

    let updatedSessions = [...sessions];
    if (endSessionIndex !== null && updatedSessions[endSessionIndex]) {
      updatedSessions[endSessionIndex] = {
        ...updatedSessions[endSessionIndex],
        slotStatus: 'SESSION_COMPLETED',
        teachersPresent: tPresent
      };
    } else {
      updatedSessions = updatedSessions.map(s => ({
        ...s,
        slotStatus: 'SESSION_COMPLETED',
        teachersPresent: tPresent
      }));
    }

    await onSave({
      dateStr,
      state: targetState,
      sessions: updatedSessions,
      organiserName: updatedSessions[0]?.organiserName?.trim() || 'Surbhi Tyagi',
      sessionName: updatedSessions[0]?.sessionName?.trim() || 'CPD Session',
      sessionTime: updatedSessions[0]?.sessionTime?.trim() || '',
      tutorialLink: updatedSessions[0]?.tutorialLink?.trim() || '',
      slotStatus: 'SESSION_COMPLETED',
      teachersPresent: tPresent
    });

    setIsSaving(false);
    setShowEndPrompt(false);
    onClose();
  };

  const submitLabel = (() => {
    if (isSaving) {
      if (isRecurring && saveProgress.total > 0) {
        return `Scheduling ${saveProgress.current} of ${saveProgress.total} dates...`;
      }
      return 'Saving...';
    }
    if (isRecurring) {
      if (activeTargetDates.length === 0) {
        return 'Select Weekday(s) to Schedule';
      }
      const dateNoun = activeTargetDates.length === 1 ? 'Date' : 'Dates';
      return `Schedule Across ${activeTargetDates.length} ${dateNoun}${selectedWeekdaySummary ? ` (Every ${selectedWeekdaySummary})` : ''}`;
    }
    return `Save ${sessions.length > 1 ? `${sessions.length} Sessions` : 'Session Configuration'}`;
  })();

  return (
    <>
      <div className="modal-overlay active" style={{ display: 'flex', opacity: 1, pointerEvents: 'auto', zIndex: 1000 }}>
        <div className="modal-card" style={{ maxWidth: '660px', width: '92%' }}>
          <div className="modal-header" style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
            <div>
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1.15rem' }}>
                {isRecurring ? <Repeat size={20} color="#E52E06" /> : <Plus size={20} color="#E52E06" />}
                {isRecurring ? (
                  <>
                    Schedule Weekly CPD —{' '}
                    <span style={{ color: '#E52E06' }}>{MONTH_NAMES[targetMonth]} {targetYear}</span>
                  </>
                ) : (
                  <>
                    Configure Sessions for <span style={{ color: '#E52E06' }}>{formattedDate}</span>
                  </>
                )}
              </h3>
              <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: '0.15rem' }}>
                {isRecurring
                  ? 'Select weekday(s) below to automatically schedule this CPD session across every matching day of the month.'
                  : 'Add single or multiple sessions with specific time slots for teachers.'}
              </div>
            </div>
            <button
              type="button"
              className="btn-close-modal"
              onClick={() => !isSaving && onClose()}
              disabled={isSaving}
            >
              <X size={20} />
            </button>
          </div>

          <div className="modal-body" style={{ maxHeight: '76vh', overflowY: 'auto' }}>
            <form onSubmit={handleSubmit}>
              {/* Target State Banner */}
              <div className="form-group" style={{ marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#E52E06', textTransform: 'uppercase', marginBottom: '0.35rem' }}>
                  Target State (Auto-Selected)
                </div>
                <div style={{
                  background: '#FFF1F0', border: '1px solid #FFC4BC', color: '#E52E06',
                  padding: '0.65rem 0.9rem', borderRadius: '8px', fontWeight: 800, fontSize: '0.92rem',
                  display: 'flex', alignItems: 'center', gap: '0.5rem'
                }}>
                  📍 {stateNames[targetState] || targetState}
                </div>
              </div>

              {/* Weekly Recurring Schedule Card */}
              <div style={{
                background: isRecurring ? '#FFF8F7' : '#F8FAFC',
                border: isRecurring ? '1.5px solid #FFC4BC' : '1px solid #CBD5E1',
                borderRadius: '12px',
                padding: '0.95rem 1.1rem',
                marginBottom: '1.25rem',
                transition: 'all 0.2s ease'
              }}>
                {/* Header Toggle Row (only toggleable if opened from a specific date) */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Repeat size={16} color="#E52E06" />
                    <div>
                      <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0F172A' }}>
                        {dateStr ? 'Repeat Weekly for Every Weekday of the Month' : 'Select Weekly Day(s) & Month'}
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#64748B' }}>
                        {isRecurring
                          ? 'Schedule once and apply automatically to every selected weekday in the month.'
                          : `Turn on to schedule every ${singleDateWeekdayName} (or any weekday) in ${MONTH_NAMES[targetMonth]} ${targetYear}.`}
                      </div>
                    </div>
                  </div>

                  {dateStr && (
                    <label style={{
                      display: 'inline-flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer',
                      background: isRecurring ? '#E52E06' : '#FFFFFF',
                      color: isRecurring ? '#FFFFFF' : '#334155',
                      border: `1.5px solid ${isRecurring ? '#E52E06' : '#CBD5E1'}`,
                      padding: '0.35rem 0.8rem', borderRadius: '50px', fontSize: '0.78rem', fontWeight: 800,
                      transition: 'all 0.18s ease', userSelect: 'none'
                    }}>
                      <input
                        type="checkbox"
                        checked={isRecurring}
                        onChange={(e) => setIsRecurring(e.target.checked)}
                        style={{ display: 'none' }}
                      />
                      <span>{isRecurring ? '✓ Weekly ON' : 'Enable Weekly'}</span>
                    </label>
                  )}
                </div>

                {/* Expanded Weekly Controls */}
                {isRecurring && (
                  <div style={{ marginTop: '1rem', paddingTop: '0.95rem', borderTop: '1px solid #FECACA' }}>
                    {/* Target Month Picker */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.85rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
                        <Calendar size={14} color="#E52E06" /> Target Month:
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: '#FFFFFF', border: '1px solid #CBD5E1', borderRadius: '50px', padding: '0.2rem 0.4rem' }}>
                        <button
                          type="button"
                          onClick={() => handleShiftTargetMonth(-1)}
                          title="Previous Month"
                          style={{ background: '#F1F5F9', border: 'none', width: '26px', height: '26px', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#0F172A' }}
                        >
                          <ChevronLeft size={15} />
                        </button>
                        <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0F172A', minWidth: '125px', textAlign: 'center' }}>
                          {MONTH_NAMES[targetMonth]} {targetYear}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleShiftTargetMonth(1)}
                          title="Next Month"
                          style={{ background: '#F1F5F9', border: 'none', width: '26px', height: '26px', borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#0F172A' }}
                        >
                          <ChevronRight size={15} />
                        </button>
                      </div>
                    </div>

                    {/* Weekday Pills */}
                    <div style={{ marginBottom: '0.85rem' }}>
                      <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#334155', marginBottom: '0.45rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>Select Weekday(s) <span style={{ color: '#E52E06' }}>*</span></span>
                        <span style={{ fontSize: '0.71rem', fontWeight: 600, color: '#64748B' }}>Click to select one or more days</span>
                      </div>
                      <div className="weekday-pill-grid">
                        {WEEKDAY_OPTIONS.map(wd => {
                          const isSelected = selectedWeekdays.includes(wd.value);
                          return (
                            <button
                              key={wd.value}
                              type="button"
                              className={`weekday-pill-btn ${isSelected ? 'active' : ''}`}
                              onClick={() => handleToggleWeekday(wd.value)}
                              title={`Every ${wd.full} in ${MONTH_NAMES[targetMonth]} ${targetYear}`}
                            >
                              {wd.short}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Skip Past Dates option when relevant */}
                    {hasAnyPastInSelection && (
                      <div style={{ marginBottom: '0.85rem' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', fontWeight: 700, color: '#475569', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={skipPastDates}
                            onChange={(e) => {
                              setSkipPastDates(e.target.checked);
                              setExcludedDates([]);
                            }}
                            style={{ accentColor: '#E52E06', width: '15px', height: '15px', cursor: 'pointer' }}
                          />
                          Skip dates that have already passed
                        </label>
                      </div>
                    )}

                    {/* Preview of Exact Target Dates */}
                    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: '10px', padding: '0.75rem 0.9rem' }}>
                      {selectedWeekdays.length === 0 ? (
                        <div style={{ fontSize: '0.79rem', color: '#64748B', fontWeight: 600, textAlign: 'center', padding: '0.35rem 0' }}>
                          👆 Select a weekday above to preview all matching dates in {MONTH_NAMES[targetMonth]} {targetYear}.
                        </div>
                      ) : visibleDates.length === 0 ? (
                        <div style={{ fontSize: '0.79rem', color: '#B45309', fontWeight: 700, textAlign: 'center', padding: '0.35rem 0', display: 'flex', flexDirection: 'column', gap: '0.45rem', alignItems: 'center' }}>
                          <span>All matching {selectedWeekdaySummary} dates in {MONTH_NAMES[targetMonth]} {targetYear} have already passed.</span>
                          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() => handleShiftTargetMonth(1)}
                              style={{ background: '#FFF1F0', border: '1px solid #FFC4BC', color: '#E52E06', padding: '0.28rem 0.7rem', borderRadius: '50px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer' }}
                            >
                              Switch to {MONTH_NAMES[(targetMonth + 1) % 12]} →
                            </button>
                            <button
                              type="button"
                              onClick={() => setSkipPastDates(false)}
                              style={{ background: '#F1F5F9', border: '1px solid #CBD5E1', color: '#334155', padding: '0.28rem 0.7rem', borderRadius: '50px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Include past dates
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem', flexWrap: 'wrap', gap: '0.3rem' }}>
                            <span style={{ fontSize: '0.76rem', fontWeight: 800, color: '#0F172A' }}>
                              Will schedule on <span style={{ color: '#E52E06' }}>{activeTargetDates.length}</span> of {visibleDates.length} matching date{visibleDates.length === 1 ? '' : 's'}:
                            </span>
                            <span style={{ fontSize: '0.7rem', color: '#64748B', fontWeight: 600 }}>
                              Click any date to exclude/include (e.g. holidays)
                            </span>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                            {visibleDates.map(d => {
                              const isExcluded = excludedDates.includes(d.dateStr);
                              const existingCount = normalizeSessions(allSessionConfigs?.[`${targetState}_${d.dateStr}`]).length;
                              return (
                                <button
                                  key={d.dateStr}
                                  type="button"
                                  onClick={() => handleToggleDateExclusion(d.dateStr)}
                                  className={`recurring-date-chip ${isExcluded ? 'excluded' : existingCount > 0 ? 'has-existing' : ''}`}
                                  title={
                                    isExcluded
                                      ? `Click to re-include ${d.shortLabel}`
                                      : existingCount > 0
                                        ? `${d.shortLabel} already has ${existingCount} session(s) — click to exclude`
                                        : `Click to exclude ${d.shortLabel}`
                                  }
                                >
                                  {isExcluded ? '✕' : <Check size={12} strokeWidth={3} />}
                                  <span>{d.shortLabel}</span>
                                  {!isExcluded && existingCount > 0 && (
                                    <span style={{ fontSize: '0.66rem', background: '#FEF3C7', color: '#92400E', padding: '0.05rem 0.3rem', borderRadius: '4px', fontWeight: 800 }}>
                                      {existingCount} existing
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>

                    {/* Conflict Handling Mode — shown when any selected date already has sessions */}
                    {existingDatesCount > 0 && (
                      <div style={{ marginTop: '0.8rem', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '10px', padding: '0.7rem 0.85rem' }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#92400E', marginBottom: '0.45rem' }}>
                          ⚠️ {existingDatesCount} selected date{existingDatesCount === 1 ? '' : 's'} already have scheduled session(s):
                        </div>
                        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <label style={{
                            flex: 1, minWidth: '185px', display: 'flex', alignItems: 'flex-start', gap: '0.45rem',
                            background: conflictMode === 'append' ? '#FFFFFF' : 'transparent',
                            border: `1.5px solid ${conflictMode === 'append' ? '#E52E06' : '#FDE68A'}`,
                            borderRadius: '8px', padding: '0.5rem 0.65rem', cursor: 'pointer', fontSize: '0.75rem'
                          }}>
                            <input
                              type="radio"
                              name="conflictMode"
                              value="append"
                              checked={conflictMode === 'append'}
                              onChange={() => setConflictMode('append')}
                              style={{ marginTop: '0.15rem', accentColor: '#E52E06' }}
                            />
                            <div>
                              <div style={{ fontWeight: 800, color: '#0F172A' }}>Add alongside existing</div>
                              <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Keeps other sessions on those dates (updates matching duplicates)</div>
                            </div>
                          </label>

                          <label style={{
                            flex: 1, minWidth: '185px', display: 'flex', alignItems: 'flex-start', gap: '0.45rem',
                            background: conflictMode === 'replace' ? '#FFFFFF' : 'transparent',
                            border: `1.5px solid ${conflictMode === 'replace' ? '#E52E06' : '#FDE68A'}`,
                            borderRadius: '8px', padding: '0.5rem 0.65rem', cursor: 'pointer', fontSize: '0.75rem'
                          }}>
                            <input
                              type="radio"
                              name="conflictMode"
                              value="replace"
                              checked={conflictMode === 'replace'}
                              onChange={() => setConflictMode('replace')}
                              style={{ marginTop: '0.15rem', accentColor: '#E52E06' }}
                            />
                            <div>
                              <div style={{ fontWeight: 800, color: '#0F172A' }}>Replace existing sessions</div>
                              <div style={{ fontSize: '0.7rem', color: '#64748B' }}>Overwrites existing slots on the selected dates</div>
                            </div>
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sessions List */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {sessions.map((sess, idx) => (
                  <div key={sess.id || idx} style={{
                    background: '#FFFFFF',
                    border: '1.5px solid #CBD5E1',
                    borderRadius: '12px',
                    padding: '1.1rem 1.25rem',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.04)',
                    position: 'relative'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.9rem', borderBottom: '1px solid #F1F5F9', paddingBottom: '0.5rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0F172A', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{
                          background: sess.slotStatus === 'SESSION_COMPLETED' ? '#475569' : '#E52E06', color: '#FFFFFF', borderRadius: '50%', width: '22px', height: '22px',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 800
                        }}>{idx + 1}</span>
                        Session #{idx + 1} {sess.slotStatus === 'SESSION_COMPLETED' ? '(Completed ✅)' : 'Configuration'}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        {!isRecurring && dateStr && sess.slotStatus !== 'SESSION_COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => handleOpenEndSessionPrompt(idx)}
                            disabled={isSaving || isCancelling}
                            style={{
                              background: '#334155', border: '1px solid #1E293B', color: '#FFFFFF',
                              borderRadius: '6px', padding: '0.28rem 0.65rem', fontSize: '0.73rem', fontWeight: 700,
                              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem'
                            }}
                          >
                            🏁 End Session
                          </button>
                        )}
                        {!isRecurring && dateStr && (
                          <button
                            type="button"
                            onClick={() => handleOpenCancelSessionPrompt(idx)}
                            disabled={isSaving || isCancelling}
                            title="Cancel and permanently remove this session from the UI and Google Sheet"
                            style={{
                              background: '#FEF2F2', border: '1px solid #FCA5A5', color: '#DC2626',
                              borderRadius: '6px', padding: '0.28rem 0.65rem', fontSize: '0.73rem', fontWeight: 700,
                              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem'
                            }}
                          >
                            <Trash2 size={13} /> Cancel Session
                          </button>
                        )}
                        {isRecurring && sessions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSession(idx)}
                            style={{
                              background: '#FEF2F2', border: '1px solid #FECACA', color: '#EF4444',
                              borderRadius: '6px', padding: '0.25rem 0.6rem', fontSize: '0.76rem', fontWeight: 700,
                              cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem'
                            }}
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>
                    </div>

                    {!isRecurring && dateStr && isSessionExpired(dateStr, sess.sessionTime) && (
                      <div style={{ background: '#F1F5F9', border: '1px solid #CBD5E1', color: '#475569', padding: '0.4rem 0.65rem', borderRadius: '6px', fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Clock size={13} color="#64748B" /> Time Passed: This session has automatically ended.
                      </div>
                    )}

                    {/* Organiser Name */}
                    <div className="form-group" style={{ marginBottom: '1rem' }}>
                      <label htmlFor={`sess_org_${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.84rem' }}>
                        <User size={14} color="#E52E06" /> Organiser Name
                      </label>
                      <input
                        type="text"
                        id={`sess_org_${idx}`}
                        className="input-control"
                        placeholder="e.g. Surbhi Tyagi / AE Skills Team"
                        value={sess.organiserName || ''}
                        onChange={(e) => handleUpdateSessionField(idx, 'organiserName', e.target.value)}
                      />
                    </div>

                    {/* Session Name */}
                    <div className="form-group" style={{ marginBottom: '1rem' }}>
                      <label htmlFor={`sess_name_${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.84rem' }}>
                        <Tag size={14} color="#E52E06" /> Session Name / Title <span style={{ color: '#E52E06' }}>*</span>
                      </label>
                      <input
                        type="text"
                        id={`sess_name_${idx}`}
                        className="input-control"
                        placeholder="e.g. Socio emotional Learning (Session 1)"
                        value={sess.sessionName}
                        onChange={(e) => handleUpdateSessionField(idx, 'sessionName', e.target.value)}
                        required
                      />
                    </div>

                    {/* Session Time Field with Clock Pickers & Presets */}
                    <div className="form-group" style={{ marginBottom: '1rem' }}>
                      <label htmlFor={`sess_time_${idx}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          <Clock size={14} color="#E52E06" /> Session Time Range <span style={{ color: '#E52E06' }}>*</span>
                        </span>
                        <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 600 }}>Pick clock time or use preset</span>
                      </label>

                      {(() => {
                        const times24 = extractStartEnd24h(sess.sessionTime);

                        const handleClockChange = (newVal, type) => {
                          let s24 = times24.start;
                          let e24 = times24.end;
                          if (type === 'start') s24 = newVal;
                          if (type === 'end') e24 = newVal;
                          const formatted12h = `${time24To12h(s24)} - ${time24To12h(e24)}`;
                          handleUpdateSessionField(idx, 'sessionTime', formatted12h);
                        };

                        return (
                          <div style={{ background: '#F8FAFC', border: '1px solid #CBD5E1', padding: '0.65rem 0.85rem', borderRadius: '10px', marginBottom: '0.6rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                              <div style={{ flex: 1, minWidth: '130px' }}>
                                <label style={{ fontSize: '0.73rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '0.25rem' }}>
                                  🕒 Start Time (Clock)
                                </label>
                                <input
                                  type="time"
                                  className="input-control"
                                  value={times24.start}
                                  onChange={(e) => handleClockChange(e.target.value, 'start')}
                                  style={{ fontWeight: 800, padding: '0.45rem 0.65rem', fontSize: '0.88rem', background: '#FFFFFF', border: '1.5px solid #CBD5E1', borderRadius: '8px', width: '100%', cursor: 'pointer' }}
                                />
                              </div>

                              <div style={{ fontWeight: 800, color: '#E52E06', marginTop: '0.85rem', fontSize: '1rem' }}>➔</div>

                              <div style={{ flex: 1, minWidth: '130px' }}>
                                <label style={{ fontSize: '0.73rem', fontWeight: 800, color: '#475569', display: 'block', marginBottom: '0.25rem' }}>
                                  🕓 End Time (Clock)
                                </label>
                                <input
                                  type="time"
                                  className="input-control"
                                  value={times24.end}
                                  onChange={(e) => handleClockChange(e.target.value, 'end')}
                                  style={{ fontWeight: 800, padding: '0.45rem 0.65rem', fontSize: '0.88rem', background: '#FFFFFF', border: '1.5px solid #CBD5E1', borderRadius: '8px', width: '100%', cursor: 'pointer' }}
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      <input
                        type="text"
                        id={`sess_time_${idx}`}
                        className="input-control"
                        placeholder="e.g. 10:00 AM - 11:30 AM"
                        value={sess.sessionTime}
                        onChange={(e) => handleUpdateSessionField(idx, 'sessionTime', e.target.value)}
                        required
                      />

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.45rem', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.72rem', color: '#64748B', fontWeight: 700, marginRight: '0.2rem' }}>Quick Presets:</span>
                        {TIME_PRESETS.map((pTime) => (
                          <button
                            key={pTime}
                            type="button"
                            onClick={() => handleUpdateSessionField(idx, 'sessionTime', pTime)}
                            style={{
                              background: sess.sessionTime === pTime ? '#FFF1F0' : '#F1F5F9',
                              border: `1px solid ${sess.sessionTime === pTime ? '#FFC4BC' : '#CBD5E1'}`,
                              color: sess.sessionTime === pTime ? '#E52E06' : '#334155',
                              padding: '0.18rem 0.5rem', borderRadius: '50px', fontSize: '0.73rem', fontWeight: 700,
                              cursor: 'pointer', transition: 'all 0.15s ease'
                            }}
                          >
                            {pTime}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Tutorial Link */}
                    <div className="form-group" style={{ marginBottom: '1rem' }}>
                      <label htmlFor={`sess_link_${idx}`} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.84rem' }}>
                        <Link2 size={14} color="#E52E06" /> Teams / Tutorial Meeting Link
                      </label>
                      <input
                        type="url"
                        id={`sess_link_${idx}`}
                        className="input-control"
                        placeholder="https://teams.microsoft.com/l/meetup-join/..."
                        value={sess.tutorialLink}
                        onChange={(e) => handleUpdateSessionField(idx, 'tutorialLink', e.target.value)}
                      />
                    </div>

                    {/* Slot Status */}
                    <div className="form-group" style={{ marginBottom: '0.25rem' }}>
                      <label htmlFor={`sess_status_${idx}`} style={{ fontWeight: 700, color: '#0F172A', display: 'block', marginBottom: '0.35rem', fontSize: '0.84rem' }}>
                        Session Slot Availability
                      </label>
                      <select
                        id={`sess_status_${idx}`}
                        className="input-control"
                        style={{ background: '#FAFAFC', color: '#0F172A', fontWeight: 700, padding: '0.65rem', borderRadius: '8px', width: '100%', fontSize: '0.88rem', cursor: 'pointer' }}
                        value={sess.slotStatus}
                        onChange={(e) => handleUpdateSessionField(idx, 'slotStatus', e.target.value)}
                      >
                        <option value="SCHEDULE" style={{ color: '#00897B', fontWeight: 700 }}>🟢 SCHEDULE — Open for Booking</option>
                        <option value="FILLING_FAST" style={{ color: '#D97706', fontWeight: 700 }}>🟠 FILLING FAST — Slot will be full shortly</option>
                        <option value="SLOT_FULL" style={{ color: '#DC2626', fontWeight: 700 }}>🔴 SLOT IS FULL — Blocked (No new bookings allowed)</option>
                        <option value="SESSION_COMPLETED" style={{ color: '#475569', fontWeight: 700 }}>⚫ SESSION COMPLETED — Ended & blocked</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add Session Button */}
              <button
                type="button"
                onClick={handleAddSession}
                style={{
                  width: '100%', marginTop: '1.25rem', padding: '0.75rem',
                  background: '#F8FAFC', border: '2px dashed #CBD5E1', borderRadius: '12px',
                  color: '#E52E06', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                  transition: 'all 0.2s ease'
                }}
                onMouseOver={(e) => { e.currentTarget.style.borderColor = '#E52E06'; e.currentTarget.style.background = '#FFF1F0'; }}
                onMouseOut={(e) => { e.currentTarget.style.borderColor = '#CBD5E1'; e.currentTarget.style.background = '#F8FAFC'; }}
              >
                <Plus size={18} /> {isRecurring ? 'Add Another Session Slot for These Weekdays' : 'Add Another Session Slot to Date'}
              </button>

              <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem' }}>
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={isSaving || isCancelling || (isRecurring && activeTargetDates.length === 0)}
                  style={{ flex: 1 }}
                >
                  <span>{submitLabel}</span>
                  {isSaving && <div className="spinner"></div>}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* End Session Confirmation Popup */}
      {showEndPrompt && (
        <div className="modal-overlay active" style={{ display: 'flex', opacity: 1, pointerEvents: 'auto', zIndex: 1100, background: 'rgba(15, 23, 42, 0.65)' }}>
          <div className="modal-card" style={{ maxWidth: '460px', width: '90%' }}>
            <div className="modal-header" style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '0.75rem' }}>
              <h3 style={{ color: '#0F172A', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                🏁 End Session Confirmation
              </h3>
              <button type="button" className="btn-close-modal" onClick={() => setShowEndPrompt(false)}><X size={20} /></button>
            </div>

            <div className="modal-body" style={{ paddingTop: '1.2rem' }}>
              <div style={{ fontSize: '0.86rem', color: '#475569', marginBottom: '1.2rem', lineHeight: 1.5 }}>
                Ending CPD Session for <strong style={{ color: '#E52E06' }}>{stateNames[targetState] || targetState}</strong> on <strong style={{ color: '#0F172A' }}>{formattedDate}</strong>.
              </div>

              <form onSubmit={handleConfirmEndSession}>
                <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                  <label htmlFor="inputEndTeachersPresent" style={{ fontWeight: 700, color: '#0F172A', display: 'block', marginBottom: '0.4rem', fontSize: '0.88rem' }}>
                    Total Number of Teachers Attended
                  </label>
                  <input
                    type="number"
                    id="inputEndTeachersPresent"
                    className="input-control"
                    placeholder="e.g. 25"
                    min="0"
                    value={endTeachersInput}
                    onChange={(e) => setEndTeachersInput(e.target.value)}
                    required
                    style={{ fontSize: '1rem', fontWeight: 700, padding: '0.75rem', borderRadius: '8px' }}
                    autoFocus
                  />
                  <div style={{ fontSize: '0.76rem', color: '#64748B', marginTop: '0.35rem' }}>
                    Enter the total count of teachers present in this session before ending.
                  </div>
                </div>

                <div style={{ background: '#FFF1F0', border: '1px solid #FFC4BC', borderRadius: '10px', padding: '0.9rem 1rem', marginBottom: '1.5rem' }}>
                  <div style={{ fontWeight: 800, color: '#DC2626', fontSize: '0.88rem', marginBottom: '0.25rem' }}>
                    ⚠️ Confirm Session Completion
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#991B1B', lineHeight: 1.4 }}>
                    Do you want to end this session now? The slot will be marked as completed on the user portal.
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.75rem' }}>
                  <button
                    type="submit"
                    className="btn-submit"
                    disabled={isSaving}
                    style={{ flex: 1, background: '#334155', color: '#FFFFFF', fontWeight: 800, borderRadius: '8px', padding: '0.75rem', border: 'none', cursor: 'pointer' }}
                  >
                    {isSaving ? 'Ending Session...' : '✓ Yes, End Session'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEndPrompt(false)}
                    disabled={isSaving}
                    style={{ flex: 1, background: '#F1F5F9', color: '#475569', border: '1px solid #CBD5E1', fontWeight: 700, borderRadius: '8px', cursor: 'pointer', padding: '0.75rem' }}
                  >
                    ✕ No, Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* Cancel Session Confirmation Popup */}
      {showCancelPrompt && cancelSessionIndex !== null && sessions[cancelSessionIndex] && (
        <div className="modal-overlay active" style={{ display: 'flex', opacity: 1, pointerEvents: 'auto', zIndex: 1100, background: 'rgba(15, 23, 42, 0.65)' }}>
          <div className="modal-card" style={{ maxWidth: '460px', width: '90%' }}>
            <div className="modal-header" style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '0.75rem' }}>
              <h3 style={{ color: '#DC2626', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                🚫 Cancel Session Confirmation
              </h3>
              <button
                type="button"
                className="btn-close-modal"
                onClick={() => !isCancelling && setShowCancelPrompt(false)}
                disabled={isCancelling}
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ paddingTop: '1.2rem' }}>
              <div style={{ fontSize: '0.88rem', color: '#475569', marginBottom: '1.15rem', lineHeight: 1.55 }}>
                You are about to cancel{' '}
                <strong style={{ color: '#0F172A' }}>
                  {sessions[cancelSessionIndex].sessionName?.trim() || 'CPD Session'}
                </strong>
                {sessions[cancelSessionIndex].sessionTime ? ` (${sessions[cancelSessionIndex].sessionTime})` : ''}{' '}
                for <strong style={{ color: '#E52E06' }}>{stateNames[targetState] || targetState}</strong> on{' '}
                <strong style={{ color: '#0F172A' }}>{formattedDate}</strong>.
              </div>

              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '10px', padding: '0.9rem 1rem', marginBottom: '1.5rem' }}>
                <div style={{ fontWeight: 800, color: '#DC2626', fontSize: '0.86rem', marginBottom: '0.25rem' }}>
                  ⚠️ Permanent Removal
                </div>
                <div style={{ fontSize: '0.8rem', color: '#991B1B', lineHeight: 1.45 }}>
                  This session will be permanently removed from the Admin Dashboard, hidden from the Public Teacher Scheduler, and deleted from the Google Sheet.
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={handleConfirmCancelSession}
                  disabled={isCancelling}
                  className="btn-submit"
                  style={{ flex: 1, background: '#DC2626', color: '#FFFFFF', fontWeight: 800, borderRadius: '8px', padding: '0.75rem', border: 'none', cursor: 'pointer', boxShadow: '0 4px 12px rgba(220, 38, 38, 0.3)' }}
                >
                  <span>{isCancelling ? 'Cancelling...' : '✓ Yes, Cancel Session'}</span>
                  {isCancelling && <div className="spinner"></div>}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCancelPrompt(false)}
                  disabled={isCancelling}
                  style={{ flex: 1, background: '#F1F5F9', color: '#475569', border: '1px solid #CBD5E1', fontWeight: 700, borderRadius: '8px', cursor: 'pointer', padding: '0.75rem' }}
                >
                  ✕ No, Keep Session
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
